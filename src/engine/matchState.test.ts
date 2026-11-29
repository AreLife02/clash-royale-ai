import { describe, expect, it } from 'vitest';
import { buildMatchSnapshot } from './matchState';
import type { MatchObservation } from './matchStateTypes';

const base: MatchObservation = {
  id: 'a', observedAt: '2026-11-30T00:00:00.000Z', timestampSeconds: 30,
  source: 'manual', confidence: 1, ownElixir: 7, ownHand: ['knight', 'log'],
  opponentPlayedCards: ['hog-rider'],
  opponentKnownCards: ['hog-rider', 'fireball'],
  ownPlayedCards: ['knight'],
  towers: [{ side: 'own', hp: 2400, maxHp: 3000, observedAtSeconds: 30, confidence: 1 }],
  units: [{ id: 'unit-1', cardKey: 'hog-rider', side: 'opponent', x: 42, y: 61, observedAtSeconds: 30, confidence: 0.9 }]
};

describe('match state aggregation', () => {
  it('keeps opponent elixir unknown when it was not observed', () => {
    const state = buildMatchSnapshot([base]);
    expect(state.opponentElixir.value).toBeNull();
    expect(state.opponentElixir.freshness).toBe('unknown');
  });
  it('merges observations and uses the latest explicit values', () => {
    const next = { ...base, id: 'b', timestampSeconds: 34, observedAt: '2026-11-30T00:00:04.000Z', ownElixir: 4, ownHand: ['fireball'], opponentPlayedCards: ['log'], opponentKnownCards: ['log'], ownPlayedCards: ['archers'] };
    const state = buildMatchSnapshot([base, next]);
    expect(state.ownElixir.value).toBe(4);
    expect(state.ownHand.value).toEqual(['fireball']);
    expect(state.ownPlayedCards).toEqual(['knight', 'archers']);
    expect(state.opponentPlayedCards).toEqual(['hog-rider', 'log']);
    expect(state.opponentKnownCards).toEqual(['hog-rider', 'fireball', 'log']);
    expect(state.opponentUnseenDeckSlots).toBe(5);
  });
  it('marks old observations stale without deleting the value', () => {
    const state = buildMatchSnapshot([base], 50);
    expect(state.ownElixir.value).toBe(7);
    expect(state.ownElixir.freshness).toBe('stale');
  });
  it('tracks towers and unit positions from separate frames', () => {
    const next = { ...base, id: 'b', timestampSeconds: 32, units: [{ ...base.units![0], x: 55, observedAtSeconds: 32 }], towers: [{ side: 'opponent' as const, hp: 1900, maxHp: 3000, observedAtSeconds: 32, confidence: 0.8 }] };
    const state = buildMatchSnapshot([base, next]);
    expect(state.towers.own.value?.hp).toBe(2400);
    expect(state.towers.opponent.value?.hp).toBe(1900);
    expect(state.units[0].x).toBe(55);
  });
  it('rejects duplicate IDs and invalid tower readings', () => {
    const bad = { ...base, id: 'bad', towers: [{ side: 'own' as const, hp: 4000, maxHp: 3000, observedAtSeconds: 30, confidence: 1 }] };
    const state = buildMatchSnapshot([base, base, bad]);
    expect(state.observationCount).toBe(2);
    expect(state.warnings.some(x => x.includes('Yinelenen'))).toBe(true);
    expect(state.warnings.some(x => x.includes('Geçersiz kule'))).toBe(true);
  });
  it('derives phase from elapsed match time when phase is not annotated', () => {
    expect(buildMatchSnapshot([{ ...base, timestampSeconds: 130 }]).phase).toBe('double');
    expect(buildMatchSnapshot([{ ...base, timestampSeconds: 250 }]).phase).toBe('triple');
  });
});
