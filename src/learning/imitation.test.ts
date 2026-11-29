import { describe, expect, it } from 'vitest';
import { predictFromExamples } from './imitation';
import type { ReplayExample, ReplayObservation } from './types';

const state: ReplayObservation = {
  ownElixir: 6, opponentElixir: 4, phase: 'single',
  opponentCards: ['hog-rider', 'fireball'], ownHand: ['cannon', 'knight', 'log', 'musketeer']
};

function example(id: string, cardKey: string, x = 50, y = 50): ReplayExample {
  return {
    id, sourcePlayer: 'Mohammed Light', videoName: 'match.mp4', timestampSeconds: 30,
    observation: state, action: { cardKey, x, y }, notes: '', createdAt: new Date(0).toISOString()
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
});
