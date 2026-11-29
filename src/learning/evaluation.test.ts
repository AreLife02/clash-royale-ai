import { describe, expect, it } from 'vitest';
import { evaluateReplayDataset } from './evaluation';
import type { ReplayExample } from './types';

function example(id: string, videoName: string, cardKey = 'cannon'): ReplayExample {
  return {
    id, sourcePlayer: 'test', videoName, timestampSeconds: 30,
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

describe('cross-video replay evaluation', () => {
  it('evaluates a decision using only examples from other videos', () => {
    const report = evaluateReplayDataset([
      example('a1', 'match-a'),
      example('b1', 'match-b'),
      example('c1', 'match-c')
    ]);
    expect(report.totalExamples).toBe(3);
    expect(report.evaluatedExamples).toBe(3);
    expect(report.skippedWithoutOtherVideo).toBe(0);
    expect(report.learnedCoverage).toBe(1);
    expect(report.learnedTop1Accuracy).toBe(1);
    expect(report.heuristicTop3Accuracy).not.toBeNull();
  });

  it('refuses to evaluate using adjacent examples from the same video', () => {
    const report = evaluateReplayDataset([
      example('a1', 'same-match'),
      example('a2', 'same-match')
    ]);
    expect(report.evaluatedExamples).toBe(0);
    expect(report.skippedWithoutOtherVideo).toBe(2);
    expect(report.learnedTop1Accuracy).toBeNull();
  });

  it('reports placement error when an independent training example exists', () => {
    const report = evaluateReplayDataset([
      example('a1', 'match-a'),
      example('b1', 'match-b')
    ]);
    expect(report.meanPlacementError).toBe(0);
  });

  it('does not count an action absent from the labelled hand as a valid evaluation', () => {
    const invalid = { ...example('a1', 'match-a'), action: { cardKey: 'hog-rider', x: 50, y: 50 } };
    const report = evaluateReplayDataset([invalid, example('b1', 'match-b')]);
    expect(report.evaluatedExamples).toBe(1);
    expect(report.skippedWithoutOtherVideo).toBe(1);
  });
});
