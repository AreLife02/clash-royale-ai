import { describe, expect, it } from 'vitest';
import { appendCardVisualSample } from '../sample-storage';
import type { CardVisualSample } from '../vision';

const sample = (id: string): CardVisualSample => ({
  id, cardKey: 'knight', feature: Array(192).fill(0),
  region: { x: 0.35, y: 0.7, width: 0.1, height: 0.2 },
  regionType: 'hand', slotIndex: 0, sourceFrame: 'frame-000001.jpg',
  timestampMs: 0, createdAt: '2026-11-30T00:00:00.000Z'
});

describe('append card visual samples', () => {
  it('preserves earlier completed saves when another async save finishes later', () => {
    const afterFirstSave = appendCardVisualSample([], sample('knight'));
    const afterSecondSave = appendCardVisualSample(afterFirstSave, sample('archers'));
    expect(afterSecondSave.map(item => item.id)).toEqual(['knight', 'archers']);
  });

  it('does not add the same sample identity twice', () => {
    const existing = [sample('knight')];
    expect(appendCardVisualSample(existing, sample('knight'))).toBe(existing);
  });

  it('does not delete older samples when the historical bound is reached', () => {
    const result = appendCardVisualSample([sample('a'), sample('b')], sample('c'), 2);
    expect(result.map(item => item.id)).toEqual(['a', 'b', 'c']);
  });

  it('preserves all 300 existing samples and the new sample', () => {
    const existing = Array.from({ length: 300 }, (_, index) => sample(`sample-${index}`));
    const result = appendCardVisualSample(existing, sample('sample-300'), 300);
    expect(result).toHaveLength(301);
    expect(result[0].id).toBe('sample-0');
    expect(result[300].id).toBe('sample-300');
  });

  it('keeps the old sample when a legacy producer reuses its id with a new crop', () => {
    const oldSample = { ...sample('same'), region: { x: 0.4, y: 0.7, width: 0.07, height: 0.2 } };
    const newSample = { ...oldSample, region: { x: 0.5, y: 0.7, width: 0.07, height: 0.2 } };
    const result = appendCardVisualSample([oldSample], newSample, 10);
    expect(result).toHaveLength(2);
    expect(result[0].id).toBe('same');
    expect(result[1].id).not.toBe('same');
    expect(result[1].region.x).toBe(0.5);
  });
});
