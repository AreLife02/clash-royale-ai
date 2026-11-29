import { describe, expect, it } from 'vitest';
import { predictFromExamples } from './imitation';
import type { ReplayExample, ReplayObservation } from './types';

const state: ReplayObservation = {
  ownElixir: 6, opponentElixir: 4, phase: 'single',
  opponentCards: ['hog-rider', 'fireball'], ownHand: ['cannon', 'knight', 'log', 'musketeer']
};

function example(id: string, cardKey: string, x = 50, y = 50, observation = state): ReplayExample {
  return {
    id, sourcePlayer: 'Mohammed Light', videoName: 'match.mp4', timestampSeconds: 30,
    observation, action: { cardKey, x, y }, notes: '', createdAt: new Date(0).toISOString()
  };
}

describe('predictFromExamples', () => {
  it('returns null when no labelled examples exist', () => {
    expect(predictFromExamples(state, [])).toBeNull();
  });

  it('prefers the action repeated in similar states', () => {
    const result = predictFromExamples(state, [
      example('1', 'cannon'), example('2', 'cannon'), example('3', 'knight')
    ]);
    expect(result?.cardKey).toBe('cannon');
    expect(result?.confidence).toBeGreaterThan(0.5);
  });

  it('averages placement coordinates for the selected action', () => {
    const result = predictFromExamples(state, [
      example('1', 'cannon', 40, 30), example('2', 'cannon', 60, 50)
    ]);
    expect(result?.x).toBe(50);
    expect(result?.y).toBe(40);
  });

  it('rejects examples from a substantially different match state', () => {
    const unrelated: ReplayObservation = {
      ownElixir: 0, opponentElixir: 10, phase: 'overtime',
      opponentCards: ['golem', 'lightning'], ownHand: ['lava-hound', 'balloon']
    };
    expect(predictFromExamples(state, [example('far', 'cannon', 50, 50, unrelated)])).toBeNull();
  });

  it('does not penalize a replay just because opponent elixir is unknown', () => {
    const unknownOpponentElixir = { ...state, opponentElixir: null };
    const result = predictFromExamples(unknownOpponentElixir, [example('unknown-elixir', 'cannon')]);
    expect(result?.cardKey).toBe('cannon');
  });

  it('uses the recent opponent card sequence when comparing replay states', () => {
    const withHistory = { ...state, opponentPlayedCards: ['hog-rider', 'fireball', 'ice-spirit', 'cannon'] };
    const matching = predictFromExamples(withHistory, [example('match', 'cannon', 50, 50, withHistory)]);
    const different = predictFromExamples(withHistory, [example('different', 'cannon', 50, 50, {
      ...withHistory, opponentPlayedCards: ['golem', 'lightning', 'baby-dragon', 'tornado']
    })]);
    expect(matching?.confidence).toBeGreaterThan(different?.confidence ?? 0);
  });

  it('does not report perfect confidence from a single example', () => {
    const result = predictFromExamples(state, [example('only', 'cannon')]);
    expect(result?.confidence).toBeLessThan(1);
  });
});
