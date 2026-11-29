import { describe, expect, it } from 'vitest';
import { bestSlotMatch, findHandSlotChangeCandidates, matchesHandSlotSample, matchesWholeHandSample, normalizeHandRegion, sameCropRegion, splitHandRegionIntoSlots, type HandSlotFeature } from '../hand-slots';

const frame = (slotIndex: 0 | 1 | 2 | 3, fileName: string, timestampMs: number, feature: number[]): HandSlotFeature => ({
  slotIndex, fileName, timestampMs, feature
});

describe('four-slot hand tracking', () => {
  it('splits the configured hand crop into four equal left-to-right slots', () => {
    const slots = splitHandRegionIntoSlots({ x: 0.2, y: 0.7, width: 0.8, height: 0.2 });
    expect(slots).toHaveLength(4);
    expect(slots.map(slot => slot.region.x)).toEqual([0.2, 0.4, 0.6000000000000001, 0.8]);
    expect(slots.every(slot => Math.abs(slot.region.width - 0.2) < 1e-9 && Math.abs(slot.region.height - 0.2) < 1e-9 && slot.region.y === 0.7)).toBe(true);
  });

  it('compares each slot only against the same slot in the next frame', () => {
    const candidates = findHandSlotChangeCandidates([
      frame(0, 'a.jpg', 0, [0, 0]),
      frame(0, 'b.jpg', 10_000, [1, 1]),
      frame(1, 'a.jpg', 0, [0, 0]),
      frame(1, 'b.jpg', 10_000, [0, 0]),
      frame(2, 'a.jpg', 0, [0, 0]),
      frame(2, 'b.jpg', 10_000, [0.5, 0.5])
    ]);
    expect(candidates.map(candidate => candidate.slotIndex)).toEqual([0, 2]);
    expect(candidates[0]).toMatchObject({
      beforeFileName: 'a.jpg', afterFileName: 'b.jpg',
      fromTimestampMs: 0, toTimestampMs: 10_000, changeScore: 1, status: 'uncertain'
    });
  });

  it('sorts frames by time independently for every slot', () => {
    const candidates = findHandSlotChangeCandidates([
      frame(3, 'later.jpg', 10_000, [1, 1]),
      frame(3, 'earlier.jpg', 0, [0, 0])
    ]);
    expect(candidates).toHaveLength(1);
    expect(candidates[0].beforeFileName).toBe('earlier.jpg');
    expect(candidates[0].afterFileName).toBe('later.jpg');
    expect(candidates[0].slotIndex).toBe(3);
  });

  it('ignores invalid features, duplicate timestamps, incompatible sizes and long gaps', () => {
    expect(findHandSlotChangeCandidates([
      frame(0, 'a.jpg', 0, [0, 0]),
      frame(0, 'duplicate.jpg', 0, [1, 1]),
      frame(0, 'long-gap.jpg', 20_000, [1, 1]),
      frame(1, 'bad-time.jpg', Number.NaN, [0, 0]),
      frame(1, 'bad-feature.jpg', 0, [Number.NaN]),
      frame(1, 'different-size.jpg', 10_000, [0, 0, 0])
    ])).toEqual([]);
  });

  it('keeps old whole-hand sample regions distinct from new slot regions', () => {
    const whole = { x: 0.35, y: 0.72, width: 0.3, height: 0.22 };
    const [firstSlot] = splitHandRegionIntoSlots(whole);
    expect(sameCropRegion(whole, whole)).toBe(true);
    expect(sameCropRegion(whole, firstSlot.region)).toBe(false);
  });

  it('clips an off-screen hand crop before splitting so all four slots remain distinct', () => {
    const slots = splitHandRegionIntoSlots({ x: 0.7, y: 0.72, width: 0.6, height: 0.22 });
    expect(slots).toHaveLength(4);
    const positions = slots.map(slot => slot.region.x);
    expect(positions[0]).toBeCloseTo(0.7, 10);
    expect(positions[1]).toBeCloseTo(0.775, 10);
    expect(positions[2]).toBeCloseTo(0.85, 10);
    expect(positions[3]).toBeCloseTo(0.925, 10);
    expect(slots.every(slot => slot.region.x >= 0 && slot.region.x + slot.region.width <= 1)).toBe(true);
    expect(new Set(slots.map(slot => JSON.stringify(slot.region))).size).toBe(4);
  });

  it('rejects hand crops too narrow to create four distinct minimum-width slots', () => {
    expect(normalizeHandRegion({ x: 0.98, y: 0.7, width: 0.02, height: 0.2 })).toBeNull();
    expect(splitHandRegionIntoSlots({ x: 0.98, y: 0.7, width: 0.02, height: 0.2 })).toEqual([]);
  });

  it('keeps legacy whole-hand labels separate from slot labels even when rectangles coincide', () => {
    const whole = { x: 0.35, y: 0.72, width: 0.3, height: 0.22 };
    const firstSlot = splitHandRegionIntoSlots(whole)[0].region;
    const legacySample = { region: firstSlot, slotIndex: undefined };
    const slotSample = { region: firstSlot, slotIndex: 0 as const };
    expect(matchesWholeHandSample(legacySample, firstSlot)).toBe(true);
    expect(matchesHandSlotSample(legacySample, 0, firstSlot)).toBe(false);
    expect(matchesWholeHandSample(slotSample, firstSlot)).toBe(false);
    expect(matchesHandSlotSample(slotSample, 0, firstSlot)).toBe(true);
    expect(matchesHandSlotSample({ ...slotSample, slotIndex: 1 }, 0, firstSlot)).toBe(false);
    const legacyOffscreen = { region: { x: 0.7, y: 0.72, width: 0.6, height: 0.22 }, slotIndex: undefined };
    expect(matchesWholeHandSample(legacyOffscreen, { x: 0.7, y: 0.72, width: 0.3, height: 0.22 })).toBe(true);
  });

  it('accepts exact minimum width and height despite floating-point representation', () => {
    const slots = splitHandRegionIntoSlots({ x: 0.35, y: 0.72, width: 0.04, height: 0.01 });
    expect(slots).toHaveLength(4);
    expect(slots.every(slot => slot.region.width).every(Boolean)).toBe(true);
    expect(slots[0].region.width).toBeCloseTo(0.01, 10);
    expect(normalizeHandRegion({ x: 0.35, y: 0.72, width: 0.039, height: 0.01 })).toBeNull();
    expect(normalizeHandRegion({ x: 0.35, y: 0.72, width: 0.04, height: 0.009 })).toBeNull();
  });

  it('invalidates crop-independent match ordering by choosing the strongest slot leader', () => {
    const selected = bestSlotMatch([
      { slotIndex: 0, matches: [{ cardKey: 'knight', distance: 0.45 }] },
      { slotIndex: 2, matches: [{ cardKey: 'archers', distance: 0.02 }] }
    ]);
    expect(selected?.cardKey).toBe('archers');
    expect(bestSlotMatch([], [{ cardKey: 'legacy', distance: 0.3 }])?.cardKey).toBe('legacy');
  });

  it('marks every visual change as uncertain rather than a verified play', () => {
    const [candidate] = findHandSlotChangeCandidates([
      frame(2, 'before.jpg', 0, [0, 0]),
      frame(2, 'after.jpg', 10_000, [1, 1])
    ]);
    expect(candidate.status).toBe('uncertain');
    expect(candidate).not.toHaveProperty('eventId');
    expect(candidate).not.toHaveProperty('cardKey');
  });
});
