import { describe, expect, it } from 'vitest';
import type { CardClassification } from '../card-classifier';
import { splitHandRegionIntoSlots, type HandSlotIndex } from '../hand-slots';
import {
  classifySlotFeature, evaluateHandSlots, machineSuggestedCardKey, pickFrameGuess, preselectedCardKey, reviewSuggestionMatches,
  REASON_LABELS, STATUS_LABELS
} from '../frame-recognition';
import { DEFAULT_VISION_REGIONS, type CardVisualSample } from '../vision';
import type { CardClassifierThresholds } from '../card-classifier';

const handRegion = DEFAULT_VISION_REGIONS.hand;
const slots = splitHandRegionIntoSlots(handRegion);
const thresholds: CardClassifierThresholds = { maxDistance: 0.1, minMargin: 0.005, unknownDistance: 0.5 };

const slotSample = (slotIndex: HandSlotIndex, cardKey: string, value: number, groupId?: string): CardVisualSample => ({
  id: `${slotIndex}-${cardKey}-${value}-${groupId ?? 'none'}`, cardKey, feature: [value, value, value],
  region: slots[slotIndex].region, regionType: 'hand', slotIndex, ...(groupId ? { groupId } : {}),
  sourceFrame: 'frame-000001.jpg', timestampMs: 0, createdAt: '2026-01-01T00:00:00.000Z'
});

const result = (status: CardClassification['status'], cardKey?: string, distance?: number): CardClassification =>
  ({ status, reason: status === 'confident' ? 'ok' : 'far', margin: 0.5, ...(cardKey ? { cardKey } : {}), ...(distance !== undefined ? { distance } : {}) });

describe('frame guess selection', () => {
  it('prefers a confident slot over a nearer uncertain one', () => {
    const guess = pickFrameGuess([
      { slotIndex: 0, classification: result('uncertain', 'knight', 0.01) },
      { slotIndex: 2, classification: result('confident', 'archers', 0.08) }
    ]);
    expect(guess).toEqual({ cardKey: 'archers', status: 'confident', source: 2, distance: 0.08 });
  });

  it('never turns unknown results into a guess', () => {
    expect(pickFrameGuess([{ slotIndex: 1, classification: result('unknown') }])).toBeUndefined();
    expect(pickFrameGuess([], result('unknown', undefined, 0.9))).toBeUndefined();
  });

  it('falls back to a legacy whole-hand result', () => {
    expect(pickFrameGuess([], result('uncertain', 'knight', 0.2))?.source).toBe('whole-hand');
  });

  it('never saves a raw nearest match as machine provenance after abstention', () => {
    const rawMatches = [{ cardKey: 'knight', similarity: 0.35 }, { cardKey: 'archers', similarity: 0.4 }];
    const unknown = result('unknown');
    expect(pickFrameGuess([{ slotIndex: 0, classification: unknown }])).toBeUndefined();
    expect(machineSuggestedCardKey(undefined)).toBeUndefined();
    expect(reviewSuggestionMatches(rawMatches, unknown)).toEqual([]);
    expect(reviewSuggestionMatches(rawMatches, undefined)).toEqual([]);
  });

  it('keeps ranked alternatives as review hints only for confident or uncertain classifications', () => {
    const rawMatches = [{ cardKey: 'knight', similarity: 0.05 }];
    expect(reviewSuggestionMatches(rawMatches, result('confident', 'knight', 0.05))).toEqual(rawMatches);
    expect(reviewSuggestionMatches(rawMatches, result('uncertain', 'knight', 0.2))).toEqual(rawMatches);
  });

  it('pre-selects only confident guesses', () => {
    expect(preselectedCardKey(pickFrameGuess([{ slotIndex: 0, classification: result('confident', 'knight', 0.01) }]))).toBe('knight');
    expect(preselectedCardKey(pickFrameGuess([{ slotIndex: 0, classification: result('uncertain', 'knight', 0.2) }]))).toBeUndefined();
    expect(preselectedCardKey(undefined)).toBeUndefined();
  });

  it('has a user-facing label for every status', () => {
    expect(Object.keys(STATUS_LABELS).sort()).toEqual(['confident', 'uncertain', 'unknown']);
    expect(Object.values(REASON_LABELS).every(label => label.length > 0)).toBe(true);
  });
});

describe('slot-scoped classification', () => {
  it('only uses references from the same slot and crop', () => {
    const samples = [slotSample(1, 'knight', 0), slotSample(1, 'archers', 1)];
    const sameSlot = classifySlotFeature(1, [0.01, 0.01, 0.01], samples, slots[1].region, thresholds);
    expect(sameSlot.classification.status).toBe('confident');
    const otherSlot = classifySlotFeature(2, [0.01, 0.01, 0.01], samples, slots[2].region, thresholds);
    expect(otherSlot.classification).toMatchObject({ status: 'unknown', reason: 'no-reference-samples' });
  });
});

describe('per-slot held-out evaluation', () => {
  it('evaluates slots independently and excludes ungrouped or legacy samples', () => {
    const legacy: CardVisualSample = { ...slotSample(0, 'knight', 0, 'v1'), slotIndex: undefined };
    const samples = [
      slotSample(0, 'knight', 0, 'v1'), slotSample(0, 'archers', 1, 'v1'),
      slotSample(0, 'knight', 0.01, 'v2'), slotSample(0, 'archers', 0.99, 'v2'),
      slotSample(0, 'knight', 0.02),
      slotSample(3, 'knight', 0, 'v1'),
      legacy
    ];
    const evaluation = evaluateHandSlots(samples, handRegion, thresholds);
    expect(evaluation).toHaveLength(4);
    const slot0 = evaluation[0];
    expect(slot0.slotSampleCount).toBe(5);
    expect(slot0.ungroupedSamples).toBe(1);
    expect(slot0.report.status).toBe('evaluated');
    if (slot0.report.status === 'evaluated') {
      expect(slot0.report.metrics.total).toBe(4);
      expect(slot0.report.metrics.confidentCorrect).toBe(4);
      expect(slot0.report.metrics.confidentWrong).toBe(0);
    }
    expect(evaluation[3].report.status).toBe('insufficient-data');
    expect(evaluation[1].slotSampleCount).toBe(0);
  });
});
