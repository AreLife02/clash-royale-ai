export const FRAME_INTERVAL_OPTIONS = [2, 5, 10] as const;
export type FrameIntervalSeconds = typeof FRAME_INTERVAL_OPTIONS[number];
export const DEFAULT_FRAME_INTERVAL_SECONDS: FrameIntervalSeconds = 5;
export const MAX_EXTRACTED_FRAMES = 900;
/** Passthrough output sync works on FFmpeg 4.4 and newer while preserving input PTS. */
export const VFR_OUTPUT_SYNC_ARGS = ['-vsync', '0'] as const;

/** Restricts renderer input to supported, predictable extraction intervals. */
export function resolveFrameIntervalSeconds(value: unknown): FrameIntervalSeconds {
  return FRAME_INTERVAL_OPTIONS.includes(value as FrameIntervalSeconds)
    ? value as FrameIntervalSeconds
    : DEFAULT_FRAME_INTERVAL_SECONDS;
}

/** Parses the original input PTS timestamps emitted by FFmpeg's showinfo filter. */
export function parseSelectedFrameTimestamps(stderr: string): number[] {
  const timestamps: number[] = [];
  const pattern = /pts_time:([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?)(?=\s|$)/g;
  for (const match of stderr.matchAll(pattern)) {
    const seconds = Number(match[1]);
    if (Number.isFinite(seconds) && seconds >= 0) timestamps.push(Math.round(seconds * 1000));
  }
  return timestamps;
}

/** Allow a conservative 4x-real-time decode budget plus startup headroom, capped at one hour. */
export function extractionTimeoutMs(durationSeconds: number): number {
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) return 10 * 60_000;
  const estimated = Math.ceil((durationSeconds * 1000) / 4) + 120_000;
  return Math.min(60 * 60_000, Math.max(180_000, estimated));
}
