import { describe, expect, it } from 'vitest';
import { findHandChangeCandidates } from '../temporal-hand-tracking';

describe('findHandChangeCandidates', () => {
  it('creates a review cue for a notable change between adjacent frames', () => {
    const candidates = findHandChangeCandidates([
      { fileName: 'frame-1.jpg', timestampMs: 0, feature: [0, 0, 0] },
      { fileName: 'frame-2.jpg', timestampMs: 10_000, feature: [0.5, 0.5, 0.5] }
    ]);

    expect(candidates).toHaveLength(1);
    expect(candidates[0]).toMatchObject({
      beforeFileName: 'frame-1.jpg',
      afterFileName: 'frame-2.jpg',
      fromTimestampMs: 0,
      toTimestampMs: 10_000,
      changeScore: 0.5
    });
  });

  it('does not create a cue when the visual change is below threshold', () => {
    expect(findHandChangeCandidates([
      { fileName: 'a.jpg', timestampMs: 0, feature: [0.1, 0.1] },
      { fileName: 'b.jpg', timestampMs: 10_000, feature: [0.12, 0.12] }
    ])).toEqual([]);
  });

  it('ignores gaps larger than the configured maximum', () => {
    expect(findHandChangeCandidates([
      { fileName: 'a.jpg', timestampMs: 0, feature: [0, 0] },
      { fileName: 'b.jpg', timestampMs: 20_000, feature: [1, 1] }
    ])).toEqual([]);
  });

  it('sorts frames by time before comparing only consecutive frames', () => {
    const candidates = findHandChangeCandidates([
      { fileName: 'c.jpg', timestampMs: 20_000, feature: [1, 1] },
      { fileName: 'a.jpg', timestampMs: 0, feature: [0, 0] },
      { fileName: 'b.jpg', timestampMs: 10_000, feature: [0, 0] }
    ]);

    expect(candidates).toHaveLength(1);
    expect(candidates[0].beforeFileName).toBe('b.jpg');
    expect(candidates[0].afterFileName).toBe('c.jpg');
  });

  it('ignores invalid frames and incompatible feature sizes', () => {
    expect(findHandChangeCandidates([
      { fileName: 'a.jpg', timestampMs: 0, feature: [0, 0] },
      { fileName: 'bad.jpg', timestampMs: Number.NaN, feature: [0, 0] },
      { fileName: 'b.jpg', timestampMs: 10_000, feature: [0, 0, 0] }
    ])).toEqual([]);
  });

  it('does not treat a visual change as a verified replay event', () => {
    const candidates = findHandChangeCandidates([
      { fileName: 'a.jpg', timestampMs: 0, feature: [0, 0] },
      { fileName: 'b.jpg', timestampMs: 10_000, feature: [1, 1] }
    ]);
    expect(candidates[0]).not.toHaveProperty('event');
    expect(candidates[0]).not.toHaveProperty('cardKey');
  });
});
