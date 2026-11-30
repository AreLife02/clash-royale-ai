import { visualFeatureDistance, type CardVisualSample, type CropRegion } from './vision';

export const HAND_SLOT_COUNT = 4;
export type HandSlotIndex = 0 | 1 | 2 | 3;

export type HandSlotFeature = {
  slotIndex: HandSlotIndex;
  fileName: string;
  timestampMs: number;
  feature: number[];
};

export type HandSlotChangeCandidate = {
  slotIndex: HandSlotIndex;
  beforeFileName: string;
  afterFileName: string;
  fromTimestampMs: number;
  toTimestampMs: number;
  /** Normalized RGB difference, not a probability or proof of a card play. */
  changeScore: number;
  /** Slot changes remain uncertain until a human verifies the actual card and action. */
  status: 'uncertain';
  afterFeature: number[];
};

export type HandSlotTrackingOptions = {
  minChangeScore?: number;
  maxGapMs?: number;
};

/** Clips the configured hand crop to visible image bounds before splitting. */
export function normalizeHandRegion(region: CropRegion): CropRegion | null {
  if (![region.x, region.y, region.width, region.height].every(Number.isFinite) ||
      region.width <= 0 || region.height <= 0) return null;
  const x = Math.max(0, Math.min(1, region.x));
  const y = Math.max(0, Math.min(1, region.y));
  const right = Math.max(x, Math.min(1, region.x + region.width));
  const bottom = Math.max(y, Math.min(1, region.y + region.height));
  const xIsVisible = region.x >= 0 && region.x + region.width <= 1 + 1e-9;
  const yIsVisible = region.y >= 0 && region.y + region.height <= 1 + 1e-9;
  const normalized = {
    x, y,
    width: xIsVisible ? region.width : right - x,
    height: yIsVisible ? region.height : bottom - y
  };
  // Four slots need at least 1% width each; tolerate floating-point subtraction noise.
  return normalized.width + 1e-9 >= 0.04 && normalized.height + 1e-9 >= 0.01 ? normalized : null;
}

/** Splits the visible portion of the configured hand crop into four distinct slots. */
export function splitHandRegionIntoSlots(region: CropRegion): Array<{ slotIndex: HandSlotIndex; region: CropRegion }> {
  const visible = normalizeHandRegion(region);
  if (!visible) return [];
  return Array.from({ length: HAND_SLOT_COUNT }, (_, index) => ({
    slotIndex: index as HandSlotIndex,
    region: {
      x: visible.x + (visible.width * index) / HAND_SLOT_COUNT,
      y: visible.y,
      width: visible.width / HAND_SLOT_COUNT,
      height: visible.height
    }
  }));
}

function sameVisibleCrop(left: CropRegion, right: CropRegion): boolean {
  return sameCropRegion(normalizeHandRegion(left) ?? left, normalizeHandRegion(right) ?? right);
}

/** Picks the strongest slot leader; legacy whole-hand matches are only a fallback. */
export function bestSlotMatch<T extends { distance: number }>(
  slotMatches: Array<{ slotIndex: HandSlotIndex; matches: T[] }>,
  legacyMatches: T[] = []
): T | undefined {
  let best: T | undefined;
  for (const slot of slotMatches) {
    const leader = slot.matches[0];
    if (leader && (!best || leader.distance < best.distance)) best = leader;
  }
  return best ?? legacyMatches[0];
}

/** Unmarked records are legacy whole-hand samples; slot samples require explicit provenance. */
export function matchesWholeHandSample(sample: Pick<CardVisualSample, 'region' | 'slotIndex'>, region: CropRegion): boolean {
  return sample.slotIndex === undefined && sameVisibleCrop(sample.region, region);
}

/** A slot sample can only be reused for the same slot and the same visible crop geometry. */
export function matchesHandSlotSample(sample: Pick<CardVisualSample, 'region' | 'slotIndex'>, slotIndex: HandSlotIndex, region: CropRegion): boolean {
  return sample.slotIndex === slotIndex && sameVisibleCrop(sample.region, region);
}

/** Exact normalized crop comparison prevents legacy whole-hand samples matching slot crops. */
export function sameCropRegion(left: CropRegion, right: CropRegion): boolean {
  const epsilon = 0.000001;
  return (['x', 'y', 'width', 'height'] as const).every(key =>
    Number.isFinite(left[key]) && Number.isFinite(right[key]) &&
    Math.abs(left[key] - right[key]) <= epsilon
  );
}

/**
 * Compares each slot only with the same slot in the next timestamped frame.
 * Results are review cues only; they never create replay events or learning labels.
 */
export function findHandSlotChangeCandidates(
  frames: HandSlotFeature[],
  options: HandSlotTrackingOptions = {}
): HandSlotChangeCandidate[] {
  const minChangeScore = options.minChangeScore ?? 0.08;
  const maxGapMs = options.maxGapMs ?? 12_000;
  if (!Number.isFinite(minChangeScore) || minChangeScore < 0 || minChangeScore > 1) return [];
  if (!Number.isFinite(maxGapMs) || maxGapMs <= 0) return [];

  const candidates: HandSlotChangeCandidate[] = [];
  for (let slot = 0; slot < HAND_SLOT_COUNT; slot += 1) {
    const ordered = frames
      .filter(frame =>
        frame.slotIndex === slot &&
        typeof frame.fileName === 'string' &&
        Number.isInteger(frame.timestampMs) && frame.timestampMs >= 0 &&
        Array.isArray(frame.feature) && frame.feature.length > 0 &&
        frame.feature.every(value => Number.isFinite(value))
      )
      .slice()
      .sort((a, b) => a.timestampMs - b.timestampMs);

    for (let index = 1; index < ordered.length; index += 1) {
      const before = ordered[index - 1];
      const after = ordered[index];
      const gap = after.timestampMs - before.timestampMs;
      if (gap <= 0 || gap > maxGapMs || before.feature.length !== after.feature.length) continue;

      const changeScore = visualFeatureDistance(before.feature, after.feature);
      if (changeScore < minChangeScore) continue;
      candidates.push({
        slotIndex: slot as HandSlotIndex,
        beforeFileName: before.fileName,
        afterFileName: after.fileName,
        fromTimestampMs: before.timestampMs,
        toTimestampMs: after.timestampMs,
        changeScore: Math.round(changeScore * 1000) / 1000,
        status: 'uncertain',
        afterFeature: after.feature.slice()
      });
    }
  }
  return candidates.sort((a, b) => a.toTimestampMs - b.toTimestampMs || a.slotIndex - b.slotIndex);
}
