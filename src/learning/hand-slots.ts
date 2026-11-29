import { visualFeatureDistance, type CropRegion } from './vision';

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

/** Splits the configured hand crop into four equal, left-to-right card slots. */
export function splitHandRegionIntoSlots(region: CropRegion): Array<{ slotIndex: HandSlotIndex; region: CropRegion }> {
  return Array.from({ length: HAND_SLOT_COUNT }, (_, index) => ({
    slotIndex: index as HandSlotIndex,
    region: {
      x: region.x + (region.width * index) / HAND_SLOT_COUNT,
      y: region.y,
      width: region.width / HAND_SLOT_COUNT,
      height: region.height
    }
  }));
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
