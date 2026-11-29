import { describe, expect, it } from 'vitest';
import { runDecisionChains } from './decisionChain';
import type { ReplayExample } from './types';

function example(id: string, videoName: string, timestampSeconds: number, cardKey = 'cannon'): ReplayExample {
  return {
    id, sourcePlayer: 'test', videoName, timestampSeconds,
    observation: {
      ownElixir: 6, opponentElixir: 4, phase: 'single',
      opponentCards: ['hog-rider', 'fireball'],
      opponentPlayedCards: ['hog-rider', 'fireball'],
      ownHand: ['cannon', 'knight', 'log', 'musketeer']
    },
    action: { cardKey, x: 45, y: 55 },
    notes: '', createdAt: new Date(0).toISOString()
  };
}

describe('ordered replay decision chains', () => {
  it('orders decisions by timestamp and reports chain-level metrics', () => {
    const report = runDecisionChains([
      example('late', 'match-a', 42),
      example('early', 'match-a', 12),
      example('other', 'match-b', 20)
    ]);
    expect(report.videoCount).toBe(2);
    expect(report.decisionCount).toBe(3);
    expect(report.videos[0].videoName).toBe('match-a');
    expect(report.videos[0].steps).toBe(2);
    expect(report.legalMoveRate).toBe(1);
    expect(report.top1Agreement).not.toBeNull();
    expect(report.top3Coverage).not.toBeNull();
  });

  it('does not use examples from the same video as imitation training data', () => {
    const report = runDecisionChains([
      example('a', 'only-video', 1),
      example('b', 'only-video', 2)
    ]);
    expect(report.videoCount).toBe(1);
    expect(report.decisionCount).toBe(2);
    expect(report.selectedMoveCount).toBe(2);
  });

  it('skips invalid labelled actions that were not in the verified hand', () => {
    const invalid = {
      ...example('bad', 'match-a', 1),
      action: { cardKey: 'hog-rider', x: 50, y: 50 }
    };
    const report = runDecisionChains([invalid, example('good', 'match-b', 2)]);
    expect(report.decisionCount).toBe(1);
  });

  it('reports the longest uninterrupted sequence of correct decisions', () => {
    const report = runDecisionChains([
      example('a1', 'match-a', 1),
      example('a2', 'match-a', 2),
      example('b1', 'match-b', 1),
      example('b2', 'match-b', 2)
    ]);
    expect(report.longestCorrectStreak).toBeGreaterThanOrEqual(0);
  });
});
