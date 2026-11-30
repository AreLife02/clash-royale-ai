import { describe, expect, it } from 'vitest';
import { recognizeCardRgb } from '../card-recognition';

describe('RGB prototype baseline', () => {
  it('returns the closest prototype without calling distance a probability', () => {
    const pixels = Array(192).fill(20);
    const result = recognizeCardRgb(pixels, [
      { cardKey: 'knight', values: Array(192).fill(21) },
      { cardKey: 'archers', values: Array(192).fill(80) }
    ]);
    expect(result.cardKey).toBe('knight');
    expect(result.status).toBe('match');
    expect(result.distance).toBe(1);
  });
  it('abstains when the closest prototype is too far away', () => {
    const result = recognizeCardRgb(Array(192).fill(255), [
      { cardKey: 'knight', values: Array(192).fill(0) }
    ]);
    expect(result.cardKey).toBeNull();
    expect(result.status).toBe('uncertain');
  });
  it('rejects invalid feature vectors even when no prototypes are configured', () => {
    expect(() => recognizeCardRgb([1, 2], [])).toThrow();
  });
  it('reports unavailable prototypes for a valid feature vector', () => {
    const result = recognizeCardRgb(Array(192).fill(0), []);
    expect(result.status).toBe('no-prototypes');
    expect(result.cardKey).toBeNull();
  });
  it('rejects invalid confidence thresholds', () => {
    expect(() => recognizeCardRgb(Array(192).fill(0), [], -1)).toThrow();
  });
});
