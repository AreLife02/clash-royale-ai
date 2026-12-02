import { describe, expect, it } from 'vitest';
import { createUnknownLiveGameState, validateLiveGameState } from '../../engine/live-state';
import { applyManualArenaObservations, createManualUnitObservation } from '../arena-observations';

describe('manual arena observations', () => {
  it('adds a manually observed unit and tower values with full manual confidence', () => {
    const state = createUnknownLiveGameState('match-1', 5000);
    const next = applyManualArenaObservations(state, [{
      id: 'unit-1', player: 'opponent', cardKey: 'giant', position: { x: 0.72, y: 0.44 },
      lane: 'right', hpRatio: 0.8, targetId: 'tower-right'
    }], { leftHp: 2400, rightHp: 1800 });
    expect(next.units[0]).toMatchObject({ id: 'unit-1', cardKey: 'giant', position: { x: 0.72, y: 0.44 } });
    expect(next.units[0].confidence).toMatchObject({ score: 1, source: 'manual', status: 'observed' });
    expect(next.self.tower).toMatchObject({ leftHp: 2400, rightHp: 1800 });
    expect(next.self.tower.confidence.source).toBe('manual');
    expect(next.unknowns.some(item => item.includes('Arena birlikleri'))).toBe(false);
    expect(validateLiveGameState(next)).toEqual([]);
  });

  it('keeps missing labels explicitly unknown', () => {
    const state = createUnknownLiveGameState();
    const next = applyManualArenaObservations(state, []);
    expect(next.units).toEqual([]);
    expect(next.self.tower.kingHp).toBeNull();
    expect(next.unknowns).toContain('Arena birlikleri için insan etiketi bulunmuyor.');
    expect(next.unknowns).toContain('Kule canları için insan etiketi bulunmuyor.');
  });

  it('rejects invalid manual positions and health ratios', () => {
    expect(() => createManualUnitObservation({
      id: 'bad', player: 'self', cardKey: null, position: { x: 2, y: 0.5 }, lane: 'unknown', hpRatio: null
    }, 0)).toThrow();
    expect(() => createManualUnitObservation({
      id: 'bad', player: 'self', cardKey: null, position: { x: 0.5, y: 0.5 }, lane: 'unknown', hpRatio: 2
    }, 0)).toThrow();
  });
});
