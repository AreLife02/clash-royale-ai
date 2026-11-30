import { describe, expect, it } from 'vitest';
import { DEFAULT_FRAME_INTERVAL_SECONDS, FRAME_INTERVAL_OPTIONS, MAX_EXTRACTED_FRAMES, VFR_OUTPUT_SYNC_ARGS, extractionTimeoutMs, parseSelectedFrameTimestamps, resolveFrameIntervalSeconds } from '../../../electron/frame-sampling';

describe('replay frame sampling', () => {
  it('offers supported intervals and defaults to a balanced five seconds', () => {
    expect(FRAME_INTERVAL_OPTIONS).toEqual([2, 5, 10]);
    expect(DEFAULT_FRAME_INTERVAL_SECONDS).toBe(5);
    expect(resolveFrameIntervalSeconds(undefined)).toBe(5);
    expect(resolveFrameIntervalSeconds(7)).toBe(5);
  });

  it('accepts only supported intervals', () => {
    expect(resolveFrameIntervalSeconds(2)).toBe(2);
    expect(resolveFrameIntervalSeconds(5)).toBe(5);
    expect(resolveFrameIntervalSeconds(10)).toBe(10);
    expect(resolveFrameIntervalSeconds('2')).toBe(5);
  });

  it('uses original selected-frame PTS values rather than nominal output intervals', () => {
    const stderr = '[Parsed_showinfo_1] n: 0 pts: 74 pts_time:2.466667\\n[Parsed_showinfo_1] n: 1 pts: 224 pts_time:7.466667';
    expect(parseSelectedFrameTimestamps(stderr)).toEqual([2467, 7467]);
    expect(parseSelectedFrameTimestamps('pts_time:1.11111e-05 pts_time:1.25e+1')).toEqual([0, 12500]);
  });

  it('ignores invalid and negative timestamps in FFmpeg output', () => {
    expect(parseSelectedFrameTimestamps('pts_time:N/A pts_time:-1 pts_time:3.25')).toEqual([3250]);
  });

  it('scales the FFmpeg timeout to long source videos while keeping a safe bound', () => {
    expect(extractionTimeoutMs(60)).toBe(180_000);
    expect(extractionTimeoutMs(5_554)).toBe(1_508_500);
    expect(extractionTimeoutMs(Number.NaN)).toBe(1_800_000);
    expect(extractionTimeoutMs(1_000_000)).toBe(3_600_000);
  });

  it('uses a VFR passthrough flag compatible with FFmpeg 4.4 and newer', () => {
    expect(VFR_OUTPUT_SYNC_ARGS).toEqual(['-vsync', '0']);
  });

  it('keeps a bounded extraction size', () => {
    expect(MAX_EXTRACTED_FRAMES).toBe(900);
  });
});
