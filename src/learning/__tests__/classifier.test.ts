import { describe, expect, it } from 'vitest';
import {
  createNearestNeighborClassifier,
  normalizeClassifierOutput,
  validateNearestNeighborThresholds
} from '../classifier';

describe('PR-D classifier contract', () => {
  it('accepts a known card and normalizes its confidence', () => {
    expect(normalizeClassifierOutput({ cardKey: ' knight ', confidence: 0.8 }, new Set(['knight']))).toEqual({
      outcome: 'accepted', cardKey: 'knight', confidence: 0.8
    });
  });

  it('requires explicit abstention and rejects malformed predictions', () => {
    expect(normalizeClassifierOutput({ abstain: true, reason: 'low-evidence' })).toEqual({
      outcome: 'abstained', reason: 'low-evidence'
    });
    expect(normalizeClassifierOutput(undefined).outcome).toBe('invalid');
    expect(normalizeClassifierOutput({ abstain: true, cardKey: 'knight' })).toMatchObject({ outcome: 'invalid', reason: 'abstain-with-card-key' });
    expect(normalizeClassifierOutput({ cardKey: 'unknown' }, new Set(['knight']))).toMatchObject({ outcome: 'invalid', reason: 'unknown-card-key' });
    expect(normalizeClassifierOutput({ cardKey: 'knight', confidence: 2 })).toMatchObject({ outcome: 'invalid', reason: 'invalid-confidence' });
  });

  it('converts thrown and rejected classifiers into invalid predictions', async () => {
    const throwing = { classify: () => { throw new Error('boom'); } };
    const rejecting = { classify: async () => { throw new Error('boom'); } };
    const { classifyNormalized } = await import('../classifier');
    expect(await classifyNormalized(throwing, { feature: [0] })).toEqual({ outcome: 'invalid', reason: 'classifier-threw' });
    expect(await classifyNormalized(rejecting, { feature: [0] })).toEqual({ outcome: 'invalid', reason: 'classifier-threw' });
  });

  it('abstains when only one reference class is available', async () => {
    const classifier = createNearestNeighborClassifier([{ cardKey: 'knight', feature: [0, 0] }]);
    expect(await classifier.classify({ feature: [0, 0] })).toEqual({ abstain: true, reason: 'single-reference-class' });
  });

  it('validates nearest-neighbour thresholds', () => {
    expect(validateNearestNeighborThresholds({ maxDistance: 0.1, minMargin: 0.02 })).toEqual([]);
    expect(validateNearestNeighborThresholds({ maxDistance: -1, minMargin: 2 })).toHaveLength(2);
  });
});
