import * as jpeg from 'jpeg-js';

export const CANONICAL_FEATURE_SIDE = 8;
export const CANONICAL_FEATURE_LENGTH = CANONICAL_FEATURE_SIDE * CANONICAL_FEATURE_SIDE * 3;

export type DecodedJpeg = { width: number; height: number; data: Uint8Array };
export type JpegDecoder = (bytes: Uint8Array) => DecodedJpeg;

export class JpegDecoderUnavailableError extends Error {
  readonly code = 'jpeg-decoder-unavailable';
  constructor() {
    super('JPEG decoder is unavailable.');
    this.name = 'JpegDecoderUnavailableError';
  }
}

export class JpegDecodeError extends Error {
  readonly code = 'jpeg-decode-failed';
  constructor(message = 'JPEG decoding failed.') {
    super(message);
    this.name = 'JpegDecodeError';
  }
}

export const decodeJpeg: JpegDecoder = bytes => {
  try {
    const decoded = jpeg.decode(bytes, { useTArray: true, formatAsRGBA: true });
    return { width: decoded.width, height: decoded.height, data: decoded.data };
  } catch (error) {
    throw new JpegDecodeError(error instanceof Error ? error.message : 'JPEG decoding failed.');
  }
};

function validateDecodedImage(image: DecodedJpeg): void {
  if (!image || !Number.isSafeInteger(image.width) || !Number.isSafeInteger(image.height) ||
      image.width <= 0 || image.height <= 0 || image.width > 100000 || image.height > 100000 ||
      !(image.data instanceof Uint8Array) || image.data.length !== image.width * image.height * 4) {
    throw new JpegDecodeError('JPEG decoder returned invalid pixel data.');
  }
}

/** Converts decoded RGBA pixels into a fixed 8x8 mean-RGB feature vector in [0, 1]. */
export function canonicalFeatureFromDecoded(image: DecodedJpeg): number[] {
  validateDecodedImage(image);
  const feature: number[] = [];
  const side = CANONICAL_FEATURE_SIDE;
  for (let targetY = 0; targetY < side; targetY += 1) {
    const y0 = Math.floor(targetY * image.height / side);
    const y1 = Math.max(y0 + 1, Math.floor((targetY + 1) * image.height / side));
    for (let targetX = 0; targetX < side; targetX += 1) {
      const x0 = Math.floor(targetX * image.width / side);
      const x1 = Math.max(x0 + 1, Math.floor((targetX + 1) * image.width / side));
      let red = 0, green = 0, blue = 0, count = 0;
      for (let y = y0; y < Math.min(y1, image.height); y += 1) {
        for (let x = x0; x < Math.min(x1, image.width); x += 1) {
          const offset = (y * image.width + x) * 4;
          const alpha = image.data[offset + 3] / 255;
          red += image.data[offset] * alpha;
          green += image.data[offset + 1] * alpha;
          blue += image.data[offset + 2] * alpha;
          count += 1;
        }
      }
      const divisor = Math.max(1, count) * 255;
      feature.push(red / divisor, green / divisor, blue / divisor);
    }
  }
  return feature;
}

/** Decode and canonicalize one JPEG. A missing injected decoder is a typed fatal error. */
export function extractCanonicalFeature(
  bytes: Uint8Array,
  decoder: JpegDecoder | null | undefined = decodeJpeg
): number[] {
  if (typeof decoder !== 'function') throw new JpegDecoderUnavailableError();
  if (!(bytes instanceof Uint8Array) || bytes.length < 4) throw new JpegDecodeError('JPEG bytes are empty or invalid.');
  try {
    return canonicalFeatureFromDecoded(decoder(bytes));
  } catch (error) {
    if (error instanceof JpegDecoderUnavailableError || error instanceof JpegDecodeError) throw error;
    throw new JpegDecodeError(error instanceof Error ? error.message : 'JPEG decoding failed.');
  }
}
