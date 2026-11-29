/**
 * Browser frame capture is available, but no trained Clash Royale detector is
 * bundled yet. This module defines and validates the detector boundary so a
 * real model can be connected without trusting malformed model output.
 */
export type VisionObjectKind = 'card' | 'unit' | 'tower' | 'elixir';

export type NormalizedBox = {
  x: number;
  y: number;
  width: number;
  height: number;
};

export type VisionDetection = {
  kind: VisionObjectKind;
  label: string;
  confidence: number;
  box: NormalizedBox;
};

export type VisionFrameResult = {
  sourceWidth: number;
  sourceHeight: number;
  detections: VisionDetection[];
};

export type ArenaPosition = { x: number; y: number };

export type VisionCapability = {
  frameExtraction: 'available';
  detectionValidation: 'available';
  duplicateSuppression: 'available';
  cardRecognition: 'not-configured';
  unitRecognition: 'not-configured';
  towerRecognition: 'not-configured';
  elixirRecognition: 'not-configured';
};

const OBJECT_KINDS = new Set<VisionObjectKind>(['card', 'unit', 'tower', 'elixir']);

export const visionCapability: VisionCapability = {
  frameExtraction: 'available',
  detectionValidation: 'available',
  duplicateSuppression: 'available',
  cardRecognition: 'not-configured',
  unitRecognition: 'not-configured',
  towerRecognition: 'not-configured',
  elixirRecognition: 'not-configured'
};

function finite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

export function isNormalizedBox(value: unknown): value is NormalizedBox {
  if (!value || typeof value !== 'object') return false;
  const box = value as Partial<NormalizedBox>;
  return finite(box.x) && finite(box.y) && finite(box.width) && finite(box.height)
    && box.x >= 0 && box.y >= 0 && box.width > 0 && box.height > 0
    && box.x + box.width <= 1 && box.y + box.height <= 1;
}

export function isVisionDetection(value: unknown): value is VisionDetection {
  if (!value || typeof value !== 'object') return false;
  const detection = value as Partial<VisionDetection>;
  return typeof detection.kind === 'string'
    && OBJECT_KINDS.has(detection.kind as VisionObjectKind)
    && typeof detection.label === 'string' && detection.label.trim().length > 0
    && finite(detection.confidence) && detection.confidence >= 0 && detection.confidence <= 1
    && isNormalizedBox(detection.box);
}

export function parseVisionFrameResult(value: unknown): VisionFrameResult {
  if (!value || typeof value !== 'object') throw new Error('Görüntü modeli geçerli bir sonuç döndürmedi.');
  const result = value as Partial<VisionFrameResult>;
  if (!finite(result.sourceWidth) || result.sourceWidth <= 0
    || !finite(result.sourceHeight) || result.sourceHeight <= 0
    || !Array.isArray(result.detections)) {
    throw new Error('Görüntü modeli kare boyutlarını veya tespit listesini hatalı döndürdü.');
  }
  if (result.detections.length > 500) {
    throw new Error('Tek karede en fazla 500 tespit işlenebilir.');
  }
  const invalidIndex = result.detections.findIndex(item => !isVisionDetection(item));
  if (invalidIndex !== -1) throw new Error(`${invalidIndex + 1}. görüntü tespiti geçersiz.`);
  return result as VisionFrameResult;
}

export function intersectionOverUnion(a: NormalizedBox, b: NormalizedBox): number {
  const left = Math.max(a.x, b.x);
  const top = Math.max(a.y, b.y);
  const right = Math.min(a.x + a.width, b.x + b.width);
  const bottom = Math.min(a.y + a.height, b.y + b.height);
  const intersection = Math.max(0, right - left) * Math.max(0, bottom - top);
  const union = a.width * a.height + b.width * b.height - intersection;
  return union > 0 ? intersection / union : 0;
}

/** Removes lower-confidence duplicate boxes for the same object class and label. */
export function suppressOverlappingDetections(
  detections: readonly VisionDetection[],
  iouThreshold = 0.45
): VisionDetection[] {
  if (!finite(iouThreshold) || iouThreshold < 0 || iouThreshold > 1) {
    throw new Error('IoU eşiği 0 ile 1 arasında olmalı.');
  }
  const ranked = [...detections].sort((a, b) => b.confidence - a.confidence);
  const kept: VisionDetection[] = [];
  for (const candidate of ranked) {
    const duplicate = kept.some(existing =>
      existing.kind === candidate.kind
      && existing.label === candidate.label
      && intersectionOverUnion(existing.box, candidate.box) > iouThreshold
    );
    if (!duplicate) kept.push(candidate);
  }
  return kept;
}

/**
 * Converts a detected object's center into 0..100 arena coordinates.
 * The arena rectangle is normalized against the full video frame.
 */
export function toArenaPosition(box: NormalizedBox, arena: NormalizedBox): ArenaPosition | null {
  if (!isNormalizedBox(box) || !isNormalizedBox(arena)) return null;
  const centerX = box.x + box.width / 2;
  const centerY = box.y + box.height / 2;
  if (centerX < arena.x || centerX > arena.x + arena.width
    || centerY < arena.y || centerY > arena.y + arena.height) return null;
  return {
    x: Math.round(((centerX - arena.x) / arena.width) * 100),
    y: Math.round(((centerY - arena.y) / arena.height) * 100)
  };
}
