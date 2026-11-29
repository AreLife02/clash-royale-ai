import { describe, expect, it } from 'vitest';
import { analyzeMatchSnapshot } from './matchStrategy';
import { buildMatchSnapshot } from './matchState';
import type { MatchObservation } from './matchStateTypes';

const observation: MatchObservation = {
  id: 'frame-1', observedAt: '2026-11-30T00:00:00.000Z', timestampSeconds: 30,
  source: 'manual', confidence: 1, ownElixir: 7, opponentElixir: 4,
  ownHand: ['musketeer', 'fireball', 'knight', 'giant'],
  opponentPlayedCards: ['hog-rider', 'fireball', 'ice-spirit', 'cannon', 'log', 'hog-rider'],
  opponentKnownCards: ['hog-rider', 'fireball', 'ice-spirit', 'cannon'],
  units: [{ id: 'enemy-hog', cardKey: 'hog-rider', side: 'opponent', x: 40, y: 60, observedAtSeconds: 30, confidence: 0.95 }]
};

describe('snapshot strategy integration', () => {
  it('uses snapshot hand, elixir, opponent cycle and active threats', () => {
    const result = analyzeMatchSnapshot(buildMatchSnapshot([observation]));
    expect(result.ready).toBe(true);
    expect(result.elixirAdvantage).toBe(3);
    expect(result.opponentCycle.totalPlays).toBe(6);
    expect(result.opponentCycle.queue).toEqual(['ice-spirit', 'cannon', 'log', 'hog-rider']);
    expect(result.activeThreats).toEqual(['hog-rider']);
    expect(result.possibleOpponentHand).toEqual(['fireball']);
    expect(result.recommendations.length).toBeGreaterThan(0);
  });
  it('does not fabricate opponent elixir', () => {
    const result = analyzeMatchSnapshot(buildMatchSnapshot([{ ...observation, opponentElixir: null }]));
    expect(result.elixirAdvantage).toBeNull();
    expect(result.recommendations[0].reasoning.join(' ')).toContain('rakip iksiri bilinmiyor');
  });
  it('refuses recommendations from stale own elixir or hand', () => {
    const result = analyzeMatchSnapshot(buildMatchSnapshot([observation], 60));
    expect(result.ready).toBe(false);
    expect(result.recommendations[0].title).toBe('Maç verisi bekleniyor');
  });
  it('does not infer an opponent queue before four confirmed plays', () => {
    const result = analyzeMatchSnapshot(buildMatchSnapshot([{ ...observation, opponentPlayedCards: ['hog-rider', 'fireball'] }]));
    expect(result.opponentCycle.queue).toBeNull();
    expect(result.warnings.some(item => item.includes('en az 4'))).toBe(true);
  });
  it('does not use stale opponent elixir in advantage calculation', () => {
    const result = analyzeMatchSnapshot(buildMatchSnapshot([observation], 50));
    expect(result.elixirAdvantage).toBeNull();
  });
});
