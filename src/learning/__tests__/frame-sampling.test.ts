import { describe, expect, it } from 'vitest';
import { DEFAULT_FRAME_INTERVAL_SECONDS, FRAME_INTERVAL_OPTIONS, MAX_EXTRACTED_FRAMES, frameTimestampMs, resolveFrameIntervalSeconds } from '../../../electron/frame-sampling';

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

  it('maps zero-based frame indices to exact video timestamps', () => {
    expect(frameTimestampMs(0, 5)).toBe(0);
    expect(frameTimestampMs(3, 2)).toBe(6000);
    expect(frameTimestampMs(12, 10)).toBe(120000);
  });

  it('rejects invalid frame indices and keeps a bounded extraction size', () => {
    expect(() => frameTimestampMs(-1, 5)).toThrow(RangeError);
    expect(() => frameTimestampMs(1.5, 5)).toThrow(RangeError);
    expect(MAX_EXTRACTED_FRAMES).toBe(900);
  });
});
