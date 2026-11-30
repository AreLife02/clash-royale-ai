import { describe, expect, it } from 'vitest';
import { DEFAULT_FRAME_INTERVAL_SECONDS, FRAME_INTERVAL_OPTIONS, MAX_EXTRACTED_FRAMES, VFR_OUTPUT_SYNC_ARGS, alignFrameTimestamps, describeExtractionFailure, extractionTimeoutMs, parseSelectedFrameTimestamps, resolveFrameIntervalSeconds } from '../../../electron/frame-sampling';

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
    const stderr = [
      '[Parsed_showinfo_1 @ 000001aabbcc] n:   0 pts: 74 pts_time:2.466667',
      '[Parsed_showinfo_1 @ 000001aabbcc] n:   1 pts: 224 pts_time:7.466667'
    ].join('\n');
    expect(parseSelectedFrameTimestamps(stderr)).toEqual([2467, 7467]);
    expect(parseSelectedFrameTimestamps([
      '[Parsed_showinfo_1 @ 000001aabbcc] n: 0 pts: 0 pts_time:1.11111e-05',
      '[Parsed_showinfo_1 @ 000001aabbcc] n: 1 pts: 1 pts_time:1.25e+1'
    ].join('\n'))).toEqual([0, 12500]);
  });

  it('ignores metadata pts_time values and parses only actual showinfo frame records', () => {
    const stderr = [
      '  Duration: 00:01:00.00, start: 0.000000, bitrate: 5000 kb/s',
      '    Metadata: comment: pts_time:0',
      '[matroska,webm @ 000001aabbcc] pts_time:0',
      '[Parsed_showinfo_1 @ 000001aabbcc] n:   0 pts: 120 pts_time:4.000000',
      '[Parsed_showinfo_1 @ 000001aabbcc] n:   1 pts: 180 pts_time:6.000000'
    ].join('\n');
    expect(parseSelectedFrameTimestamps(stderr)).toEqual([4000, 6000]);
    expect(parseSelectedFrameTimestamps('pts_time:0 pts_time:3.25')).toEqual([]);
  });

  it('ignores invalid and negative timestamps in FFmpeg frame records', () => {
    const stderr = [
      '[Parsed_showinfo_1 @ 000001aabbcc] n: 0 pts: N/A pts_time:N/A',
      '[Parsed_showinfo_1 @ 000001aabbcc] n: 1 pts: -1 pts_time:-1',
      '[Parsed_showinfo_1 @ 000001aabbcc] n: 2 pts: 3 pts_time:3.25'
    ].join('\n');
    expect(parseSelectedFrameTimestamps(stderr)).toEqual([3250]);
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

  it('pairs frames with timestamps only when counts agree', () => {
    expect(alignFrameTimestamps(3, [0, 5000, 10000])).toEqual([0, 5000, 10000]);
    expect(alignFrameTimestamps(3, [0, 5000])).toBeNull();
    expect(alignFrameTimestamps(2, [0, 5000, 10000])).toBeNull();
    expect(alignFrameTimestamps(0, [])).toBeNull();
  });

  it('tolerates one extra logged frame only when the frame cap was reached', () => {
    const times = Array.from({ length: 4 }, (_, index) => index * 5000);
    expect(alignFrameTimestamps(3, times, 3)).toEqual([0, 5000, 10000]);
    expect(alignFrameTimestamps(3, times, 900)).toBeNull();
  });

  it('rejects timestamps that go backwards', () => {
    expect(alignFrameTimestamps(3, [0, 10000, 5000])).toBeNull();
  });

  it('reports a missing FFmpeg only for ENOENT, not for any message containing "not found"', () => {
    expect(describeExtractionFailure({ code: 'ENOENT' }).kind).toBe('ffmpeg-missing');
    const streamError = describeExtractionFailure({ code: 1, stderr: 'Stream map 0:v:1 matches no streams.\nOutput file #0 not found', message: 'Command failed' });
    expect(streamError.kind).toBe('failed');
    expect(streamError.message).toContain('not found');
  });

  it('describes timeouts and oversized output specifically', () => {
    expect(describeExtractionFailure({ killed: true, signal: 'SIGTERM' }).kind).toBe('timeout');
    expect(describeExtractionFailure({ code: 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER' }).kind).toBe('output-too-large');
  });

  it('keeps the final FFmpeg diagnostic when multiline metadata is long', () => {
    const metadata = 'Input metadata '.repeat(40);
    const failure = describeExtractionFailure({
      stderr: `${metadata}\nDuration: 00:01:00.00\nOutput file #0 does not contain any stream`,
      message: 'Command failed'
    });
    expect(failure.message).toContain('Output file #0 does not contain any stream');
    expect(failure.message).not.toContain('Input metadata');
  });

  it('uses the stderr tail and never the full command line', () => {
    const failure = describeExtractionFailure({ stderr: 'line one\nline two\nInvalid data found when processing input', message: 'Command failed: ffmpeg -i C:\\secret\\video.mp4' });
    expect(failure.message).toContain('Invalid data found');
    expect(failure.message).not.toContain('secret');
    expect(describeExtractionFailure(undefined).kind).toBe('failed');
  });
});
