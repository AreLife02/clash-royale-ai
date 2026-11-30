import { describe, expect, it } from 'vitest';
import { createUnknownLiveGameState, type CardPlayObservation, type UnitObservation } from '../live-state';
import { planFirstSafeAction } from '../action-planning';
import { simulateReplay } from '../replay-simulation';
import { approveAction, canExecute, createSafetyState, emergencyStop, requestAction } from '../input-safety';
import { evaluateDecisions } from '../evaluation';
import { applyCardPlayObservation } from '../live-update';
import type { Card } from '../types';

const card: Card = { key: 'knight', id: 1, nameEn: 'Knight', name: 'Knight', elixir: 3, type: 'troop', rarity: 'common', arena: 0, hasEvolution: false, special: false, role: 'defense', tags: [] };
const play: CardPlayObservation = { id: 'p1', player: 'opponent', cardKey: 'knight', timestampMs: 1000, position: null, lane: 'unknown', confidence: { score: 1, source: 'manual', status: 'observed' } };

describe('automation foundations', () => {
  it('does not produce an executable action from uncertain live state', () => {
    const state = createUnknownLiveGameState('m1', 0);
    const action = planFirstSafeAction(state, [card]);
    expect(action.kind).toBe('wait');
    expect(action.executable).toBe(false);
  });
  it('plans a coordinate-bearing simulation action only from known affordable hand data', () => {
    const state = createUnknownLiveGameState('m1', 0);
    state.self.hand[0].cardKey = 'knight';
    state.self.hand[0].confidence = { score: 1, source: 'manual', status: 'observed' };
    state.self.elixir = { value: 5, score: 1, source: 'manual', status: 'observed', observedAtMs: 0 };
    const action = planFirstSafeAction(state, [card]);
    expect(action).toMatchObject({ kind: 'play-card', cardKey: 'knight', position: { x: 0.5, y: 0.62 }, executable: false });
    expect(simulateReplay(state, [{ timestampMs: 0, state }], () => action).completed).toBe(true);
  });
  it('requires enabled mode, approval and no emergency stop before execution', () => {
    const action = planFirstSafeAction(createUnknownLiveGameState(), [card]);
    const pending = requestAction({ ...createSafetyState(), enabled: true }, { ...action, executable: true });
    expect(canExecute(pending)).toBe(false);
    const approved = approveAction(pending);
    expect(canExecute(approved)).toBe(true);
    expect(canExecute(emergencyStop(approved))).toBe(false);
  });
  it('updates cycle observations without claiming unknown resources', () => {
    const state = createUnknownLiveGameState('m1', 0);
    state.elapsedMs = 2_000;
    const next = applyCardPlayObservation(state, play);
    expect(next.opponent.cycle.knownCardKeys).toEqual(['knight']);
    expect(next.opponent.elixir.value).toBeNull();
    expect(next.lastAction?.id).toBe('p1');
  });
  it('reports action rate separately from accuracy and abstention', () => {
    expect(evaluateDecisions([
      { predictedCardKey: 'knight', humanCardKey: 'knight' },
      { predictedCardKey: 'archers', humanCardKey: 'knight' },
      { predictedCardKey: null, humanCardKey: 'knight' }
    ])).toEqual({ total: 3, correct: 1, abstained: 1, actionRate: 2 / 3, accuracyOnActions: 0.5 });
  });
});
