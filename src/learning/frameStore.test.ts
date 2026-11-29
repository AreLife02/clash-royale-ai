import { describe, expect, it } from 'vitest';
import { imageDataUrlToBlob } from './frameStore';

describe('imageDataUrlToBlob', () => {
  it('converts a base64 image data URL into a typed Blob', () => {
    const blob = imageDataUrlToBlob('data:image/png;base64,aGVsbG8=');
    expect(blob).toBeInstanceOf(Blob);
    expect(blob.type).toBe('image/png');
    expect(blob.size).toBe(5);
  });

  it('rejects non-image and non-base64 data URLs', () => {
    expect(() => imageDataUrlToBlob('data:text/plain;base64,aGVsbG8=')).toThrow('Geçersiz görüntü verisi.');
    expect(() => imageDataUrlToBlob('https://example.com/frame.jpg')).toThrow('Geçersiz görüntü verisi.');
  });
});
