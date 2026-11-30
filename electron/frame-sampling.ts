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

/** Parses only per-frame showinfo records, never arbitrary metadata containing a pts_time token. */
export function parseSelectedFrameTimestamps(stderr: string): number[] {
  const timestamps: number[] = [];
  const pattern = /^\\[Parsed_showinfo_\\d+(?:\\s+@\\s+[^\\]]+)?\\]\\s+n:\\s*\\d+\\b.*?\\bpts_time:([+-]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)(?:[eE][+-]?\\d+)?)(?=\\s|$)/gm;
  for (const match of stderr.matchAll(pattern)) {
    const seconds = Number(match[1]);
    if (Number.isFinite(seconds) && seconds >= 0) timestamps.push(Math.round(seconds * 1000));
  }
  return timestamps;
}

/** Allow a conservative 4x-real-time decode budget plus startup headroom, capped at one hour. */
export function extractionTimeoutMs(durationSeconds: number): number {
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) return 30 * 60_000;
  const estimated = Math.ceil((durationSeconds * 1000) / 4) + 120_000;
  return Math.min(60 * 60_000, Math.max(180_000, estimated));
}

/**
 * Pairs extracted JPEG files with showinfo timestamps. FFmpeg can log one more selected frame than it
 * writes when the -frames:v cap stops the encoder, so extra trailing timestamps are tolerated only
 * when the cap was reached. Any other mismatch, or non-monotonic times, means the pairing is unreliable.
 */
export function alignFrameTimestamps(frameCount: number, timestamps: number[], maxFrames = MAX_EXTRACTED_FRAMES): number[] | null {
  if (!Number.isInteger(frameCount) || frameCount <= 0) return null;
  let aligned: number[];
  if (timestamps.length === frameCount) aligned = timestamps;
  else if (frameCount >= maxFrames && timestamps.length > frameCount) aligned = timestamps.slice(0, frameCount);
  else return null;
  for (let index = 1; index < aligned.length; index += 1) {
    if (aligned[index] < aligned[index - 1]) return null;
  }
  return aligned;
}

export type ExtractionFailure = { kind: 'ffmpeg-missing' | 'timeout' | 'output-too-large' | 'failed'; message: string };

/** Turns a child-process error into a specific user message without leaking the full command line. */
export function describeExtractionFailure(error: unknown): ExtractionFailure {
  const info = (error && typeof error === 'object' ? error : {}) as {
    code?: unknown; killed?: unknown; signal?: unknown; stderr?: unknown; message?: unknown;
  };
  if (info.code === 'ENOENT') {
    return { kind: 'ffmpeg-missing', message: 'FFmpeg bulunamadı. Kare çıkarımı için FFmpeg 4.4 veya daha yenisini kurup PATH içine eklemelisin.' };
  }
  if (info.killed === true || info.signal === 'SIGTERM' || info.code === 'ETIMEDOUT') {
    return { kind: 'timeout', message: 'Kare çıkarımı zaman aşımına uğradı. Videoyu daha kısa bir parçaya bölmeyi veya daha uzun kare aralığı seçmeyi dene.' };
  }
  if (info.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') {
    return { kind: 'output-too-large', message: 'FFmpeg beklenenden fazla çıktı üretti; kare çıkarımı durduruldu.' };
  }
  const stderrLines = typeof info.stderr === 'string'
    ? info.stderr.split(/\\r?\\n/).map(line => line.trim()).filter(Boolean)
    : [];
  const detail = stderrLines.slice(-2).join(' ') ||
    (typeof info.message === 'string' ? info.message.split(/\\r?\\n/)[0] : 'bilinmeyen hata');
  return { kind: 'failed', message: `Video işlenemedi: ${detail.slice(0, 240)}` };
}
