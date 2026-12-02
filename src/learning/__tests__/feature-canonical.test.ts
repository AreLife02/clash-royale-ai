import { describe, expect, it } from 'vitest';
import {
  CANONICAL_FEATURE_LENGTH,
  JpegDecodeError,
  JpegDecoderUnavailableError,
  extractCanonicalFeature
} from '../feature-canonical';
import { makeJpeg } from './pr-d-fixtures';

describe('canonical JPEG feature extraction', () => {
  it('creates a deterministic fixed-length normalized feature', () => {
    const bytes = makeJpeg(120, 60, 30);
    const first = extractCanonicalFeature(bytes);
    const second = extractCanonicalFeature(bytes);
    expect(first).toHaveLength(CANONICAL_FEATURE_LENGTH);
    expect(first).toEqual(second);
    expect(first.every(value => value >= 0 && value <= 1)).toBe(true);
  });

  it('reports corrupt JPEG data as a decode failure', () => {
    expect(() => extractCanonicalFeature(new Uint8Array([1, 2, 3, 4]))).toThrow(JpegDecodeError);
  });

  it('reports a missing decoder as a typed fatal error', () => {
    expect(() => extractCanonicalFeature(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]), null)).toThrow(JpegDecoderUnavailableError);
  });

  it('rejects invalid decoded pixel dimensions', () => {
    expect(() => extractCanonicalFeature(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]), () => ({
      width: 2, height: 2, data: new Uint8Array(3)
    }))).toThrow(JpegDecodeError);
  });
});
