import { describe, expect, it } from 'vitest';
import { replayExamplesToMatchObservations } from './replayMatchAdapter';
import type { ReplayExample } from './types';

const example = (id: string, timestampSeconds: number, videoName = 'match-a', opponentElixir: number | null = 4): ReplayExample => ({
  id,
  sourcePlayer: 'Mohammed Light',
  videoName,
  timestampSeconds,
  observation: {
    ownElixir: 5,
    opponentElixir,
    phase: 'single',
    opponentCards: ['hog-rider', 'fireball'],
    ownHand: ['knight', 'log']
  },
  action: { cardKey: 'knight', x: 42, y: 68 },
  notes: '',
  createdAt: '2026-11-30T00:00:00.000Z'
});

describe('replay match adapter', () => {
  it('converts replay decisions into chronological manual observations', () => {
    const result = replayExamplesToMatchObservations([
      example('later', 42),
      example('earlier', 12)
    ]);
    expect(result.map(item => item.timestampSeconds)).toEqual([12, 42]);
    expect(result[0].ownElixir).toBe(5);
    expect(result[0].opponentKnownCards).toEqual(['hog-rider', 'fireball']);
    expect(result[0].ownPlayedCards).toEqual(['knight']);
    expect(result[0].source).toBe('manual');
  });

  it('preserves unknown opponent elixir as null', () => {
    const [result] = replayExamplesToMatchObservations([example('unknown', 12, 'match-a', null)]);
    expect(result.opponentElixir).toBeNull();
  });

  it('adds only new opponent plays when each frame stores cumulative history', () => {
    const first = { ...example('first', 10), observation: { ...example('first', 10).observation, opponentPlayedCards: ['hog-rider', 'fireball'] } };
    const second = { ...example('second', 20), observation: { ...example('second', 20).observation, opponentPlayedCards: ['hog-rider', 'fireball', 'ice-spirit'] } };
    const third = { ...example('third', 30), observation: { ...example('third', 30).observation, opponentPlayedCards: ['hog-rider', 'fireball', 'ice-spirit'] } };
    const result = replayExamplesToMatchObservations([first, second, third]);
    expect(result.flatMap(item => item.opponentPlayedCards ?? [])).toEqual(['hog-rider', 'fireball', 'ice-spirit']);
  });

  it('does not infer opponent played cards or unit positions from deck knowledge', () => {
    const [result] = replayExamplesToMatchObservations([example('one', 12)]);
    expect(result.opponentPlayedCards).toBeUndefined();
    expect(result.units).toBeUndefined();
  });

  it('keeps video grouping to the caller so separate matches are not silently mixed', () => {
    const result = replayExamplesToMatchObservations([
      example('a', 30, 'match-a'),
      example('b', 10, 'match-b')
    ]);
    expect(result).toHaveLength(2);
    expect(result.map(item => item.timestampSeconds)).toEqual([10, 30]);
  });
});
