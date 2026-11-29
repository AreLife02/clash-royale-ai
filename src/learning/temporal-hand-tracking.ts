import { visualFeatureDistance } from './vision';

export type HandFrameFeature = {
  fileName: string;
  timestampMs: number;
  feature: number[];
};

export type HandChangeCandidate = {
  beforeFileName: string;
  afterFileName: string;
  fromTimestampMs: number;
  toTimestampMs: number;
  /** Normalized mean RGB difference (0–1), not a probability or play confidence. */
  changeScore: number;
};

export type HandChangeOptions = {
  minChangeScore?: number;
  maxGapMs?: number;
};

/**
 * Finds notable visual changes between consecutive hand-region crops.
 * A change is only a review cue: this cannot determine whether a card was played.
 */
export function findHandChangeCandidates(
  frames: HandFrameFeature[],
  options: HandChangeOptions = {}
): HandChangeCandidate[] {
  const minChangeScore = options.minChangeScore ?? 0.08;
  const maxGapMs = options.maxGapMs ?? 12_000;
  if (!Number.isFinite(minChangeScore) || minChangeScore < 0 || minChangeScore > 1) return [];
  if (!Number.isFinite(maxGapMs) || maxGapMs <= 0) return [];

  const ordered = frames
    .filter(frame =>
      typeof frame.fileName === 'string' &&
      Number.isInteger(frame.timestampMs) && frame.timestampMs >= 0 &&
      Array.isArray(frame.feature) && frame.feature.length > 0 &&
      frame.feature.every(value => Number.isFinite(value))
    )
    .slice()
    .sort((a, b) => a.timestampMs - b.timestampMs);

  const candidates: HandChangeCandidate[] = [];
  for (let index = 1; index < ordered.length; index += 1) {
    const before = ordered[index - 1];
    const after = ordered[index];
    const gap = after.timestampMs - before.timestampMs;
    if (gap <= 0 || gap > maxGapMs || before.feature.length !== after.feature.length) continue;

    const changeScore = visualFeatureDistance(before.feature, after.feature);
    if (changeScore < minChangeScore) continue;
    candidates.push({
      beforeFileName: before.fileName,
      afterFileName: after.fileName,
      fromTimestampMs: before.timestampMs,
      toTimestampMs: after.timestampMs,
      changeScore: Math.round(changeScore * 1000) / 1000
    });
  }
  return candidates;
}
