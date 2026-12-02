import { describe, expect, it } from 'vitest';
import { classifyCard, validateClassifierThresholds, type CardClassifierThresholds } from '../card-classifier';
import type { CardVisualSample } from '../vision';

const sample = (cardKey: string, value: number): CardVisualSample => ({
  id: `${cardKey}-${value}`, cardKey, feature: [value, value, value],
  region: { x: 0, y: 0, width: 1, height: 1 },
  sourceFrame: 'frame-000001.jpg', timestampMs: 0, createdAt: '2026-01-01T00:00:00.000Z'
});

const thresholds: CardClassifierThresholds = { maxDistance: 0.1, minMargin: 0.05, unknownDistance: 0.4 };

describe('abstaining card classifier', () => {
  it('abstains without any labelled reference samples', () => {
    expect(classifyCard([0, 0, 0], [], thresholds)).toEqual({
      status: 'unknown', reason: 'no-reference-samples', margin: null
    });
  });

  it('rejects invalid feature vectors instead of guessing', () => {
    expect(classifyCard([], [sample('knight', 0)], thresholds).reason).toBe('invalid-feature');
    expect(classifyCard([Number.NaN, 0, 0], [sample('knight', 0)], thresholds).status).toBe('unknown');
  });

  it('is confident only when close and clearly ahead of the runner-up', () => {
    const result = classifyCard([0.01, 0.01, 0.01], [sample('knight', 0), sample('archers', 1)], thresholds);
    expect(result.status).toBe('confident');
    expect(result.cardKey).toBe('knight');
    expect(result.runnerUpCardKey).toBe('archers');
    expect(result.margin).toBeGreaterThan(0.9);
  });

  it('marks a distant best guess as uncertain', () => {
    const result = classifyCard([0.2, 0.2, 0.2], [sample('knight', 0), sample('archers', 1)], thresholds);
    expect(result).toMatchObject({ status: 'uncertain', reason: 'far', cardKey: 'knight' });
  });

  it('marks near-tied candidates as ambiguous', () => {
    const result = classifyCard([0.05, 0.05, 0.05], [sample('knight', 0), sample('archers', 0.1)], thresholds);
    expect(result.status).toBe('uncertain');
    expect(result.reason).toBe('ambiguous');
  });

  it('offers no guess when nothing is close', () => {
    const result = classifyCard([0.9, 0.9, 0.9], [sample('knight', 0), sample('archers', 0.1)], thresholds);
    expect(result.status).toBe('unknown');
    expect(result.reason).toBe('too-far');
    expect(result.cardKey).toBeUndefined();
  });

  it('never calls a single-class reference set confident', () => {
    const result = classifyCard([0, 0, 0], [sample('knight', 0), sample('knight', 0.01)], thresholds);
    expect(result).toMatchObject({ status: 'uncertain', reason: 'single-reference-class', margin: null });
  });

  it('ignores malformed reference samples instead of letting NaN distances become guesses', () => {
    const malformed = { ...sample('knight', 0), feature: [Number.NaN, 0, 0] };
    const valid = sample('archers', 0.01);
    expect(classifyCard([0, 0, 0], [malformed], thresholds)).toMatchObject({
      status: 'unknown', reason: 'no-reference-samples'
    });
    expect(classifyCard([0, 0, 0], [malformed, valid], thresholds)).toMatchObject({
      status: 'uncertain', reason: 'single-reference-class', cardKey: 'archers'
    });
  });

  it('validates thresholds', () => {
    expect(validateClassifierThresholds(thresholds)).toEqual([]);
    expect(validateClassifierThresholds({ maxDistance: 0.3, minMargin: 0, unknownDistance: 0.1 })).toHaveLength(1);
    expect(validateClassifierThresholds({ maxDistance: -1, minMargin: 0, unknownDistance: 1 })).toHaveLength(1);
    expect(() => classifyCard([0, 0, 0], [sample('knight', 0)], { maxDistance: 2, minMargin: 0, unknownDistance: 2 })).toThrow();
  });
});
