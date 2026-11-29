export const FRAME_INTERVAL_OPTIONS = [2, 5, 10] as const;
export type FrameIntervalSeconds = typeof FRAME_INTERVAL_OPTIONS[number];
export const DEFAULT_FRAME_INTERVAL_SECONDS: FrameIntervalSeconds = 5;
export const MAX_EXTRACTED_FRAMES = 900;

/** Restricts renderer input to supported, predictable extraction intervals. */
export function resolveFrameIntervalSeconds(value: unknown): FrameIntervalSeconds {
  return FRAME_INTERVAL_OPTIONS.includes(value as FrameIntervalSeconds)
    ? value as FrameIntervalSeconds
    : DEFAULT_FRAME_INTERVAL_SECONDS;
}

/** Frame indices are zero-based and timestamps are measured from video start. */
export function frameTimestampMs(frameIndex: number, intervalSeconds: FrameIntervalSeconds): number {
  if (!Number.isInteger(frameIndex) || frameIndex < 0) {
    throw new RangeError('Frame index must be a non-negative integer.');
  }
  return frameIndex * intervalSeconds * 1000;
}
