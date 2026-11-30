import { describe, expect, it } from 'vitest';
import { createUnknownLiveGameState, isNormalizedPoint, resolveKnownHand, validateLiveGameState } from '../live-state';
import type { Card } from '../types';

const card = (key: string): Card => ({
  key, id: 1, nameEn: key, name: key, elixir: 3, type: 'troop', rarity: 'common',
  arena: 0, hasEvolution: false, special: false, role: 'defense', tags: []
});

describe('live game state', () => {
  it('starts honestly with unknown observations instead of guessed values', () => {
    const state = createUnknownLiveGameState('match-1', 1200);
    expect(state.schemaVersion).toBe(1);
    expect(state.matchId).toBe('match-1');
    expect(state.phase).toBe('unknown');
    expect(state.self.hand).toHaveLength(4);
    expect(state.self.hand.every(slot => slot.cardKey === null && slot.confidence.status === 'unknown')).toBe(true);
    expect(state.self.elixir.value).toBeNull();
    expect(state.self.tower.kingHp).toBeNull();
    expect(validateLiveGameState(state)).toEqual([]);
    expect(state.unknowns.length).toBeGreaterThan(0);
  });

  it('rejects invalid timestamps, coordinates and resource ranges', () => {
    expect(() => createUnknownLiveGameState(null, -1)).toThrow();
    expect(isNormalizedPoint({ x: 0, y: 1 })).toBe(true);
    expect(isNormalizedPoint({ x: 1.1, y: 0.5 })).toBe(false);
    const state = createUnknownLiveGameState();
    state.self.elixir.value = 11;
    state.units = [{
      id: 'unit-1', player: 'opponent', cardKey: null, position: { x: -0.1, y: 0.5 },
      hpRatio: 2, targetId: null, lane: 'unknown', confidence: state.self.elixir, observedAtMs: 0
    }];
    expect(validateLiveGameState(state)).toEqual([
      'İksir değeri 0 ile 10 arasında olmalı.',
      'Birlik konumu geçersiz: unit-1',
      'Birlik can oranı geçersiz: unit-1'
    ]);
  });

  it('resolves only observed hand cards from the catalog', () => {
    const state = createUnknownLiveGameState();
    state.self.hand[0].cardKey = 'knight';
    state.self.hand[1].cardKey = 'missing-card';
    expect(resolveKnownHand(state.self.hand, [card('knight')]).map(item => item.key)).toEqual(['knight']);
  });
});
