import { describe, expect, it } from 'vitest';
import {
  intersectionOverUnion,
  isNormalizedBox,
  isVisionDetection,
  parseVisionFrameResult,
  suppressOverlappingDetections,
  toArenaPosition,
  type VisionDetection
} from './vision';

const card: VisionDetection = {
  kind: 'card',
  label: 'hog-rider',
  confidence: 0.92,
  box: { x: 0.2, y: 0.7, width: 0.1, height: 0.1 }
};

describe('vision detection pipeline', () => {
  it('accepts normalized boxes inside the frame', () => {
    expect(isNormalizedBox({ x: 0.1, y: 0.2, width: 0.3, height: 0.4 })).toBe(true);
    expect(isNormalizedBox({ x: 0.9, y: 0.2, width: 0.3, height: 0.4 })).toBe(false);
  });

  it('validates model detections and frame dimensions', () => {
    expect(isVisionDetection(card)).toBe(true);
    expect(parseVisionFrameResult({ sourceWidth: 1920, sourceHeight: 1080, detections: [card] }).detections).toHaveLength(1);
    expect(() => parseVisionFrameResult({ sourceWidth: 0, sourceHeight: 1080, detections: [] })).toThrow();
    expect(() => parseVisionFrameResult({
      sourceWidth: 1920, sourceHeight: 1080,
      detections: [{ ...card, confidence: 1.5 }]
    })).toThrow('1. görüntü tespiti geçersiz.');
  });

  it('calculates intersection over union', () => {
    expect(intersectionOverUnion(
      { x: 0, y: 0, width: 1, height: 1 },
      { x: 0.5, y: 0.5, width: 0.5, height: 0.5 }
    )).toBeCloseTo(0.25);
  });

  it('suppresses overlapping duplicate detections but keeps different labels', () => {
    const duplicate = { ...card, confidence: 0.6, box: { x: 0.21, y: 0.71, width: 0.1, height: 0.1 } };
    const otherCard = { ...card, label: 'knight', confidence: 0.7 };
    const result = suppressOverlappingDetections([duplicate, otherCard, card]);
    expect(result).toHaveLength(2);
    expect(result[0].confidence).toBe(0.92);
    expect(result.map(item => item.label)).toContain('knight');
  });

  it('maps detections into normalized arena coordinates', () => {
    expect(toArenaPosition(
      { x: 0.45, y: 0.45, width: 0.1, height: 0.1 },
      { x: 0.2, y: 0.2, width: 0.6, height: 0.6 }
    )).toEqual({ x: 50, y: 50 });
    expect(toArenaPosition(
      { x: 0.01, y: 0.01, width: 0.05, height: 0.05 },
      { x: 0.2, y: 0.2, width: 0.6, height: 0.6 }
    )).toBeNull();
  });

  it('rejects invalid overlap thresholds', () => {
    expect(() => suppressOverlappingDetections([card], 2)).toThrow('IoU eşiği 0 ile 1 arasında olmalı.');
  });
});
