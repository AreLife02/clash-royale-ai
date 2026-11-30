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

  it('keeps the newest samples within the configured bound', () => {
    const result = appendCardVisualSample([sample('a'), sample('b')], sample('c'), 2);
    expect(result.map(item => item.id)).toEqual(['b', 'c']);
  });
});
