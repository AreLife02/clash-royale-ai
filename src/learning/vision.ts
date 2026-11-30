export type CropRegion = { x: number; y: number; width: number; height: number };
export type VisionRegionType = 'hand' | 'arena' | 'towers';
export const VISION_REGION_LABELS: Record<VisionRegionType, string> = { hand: 'Kart eli', arena: 'Arena', towers: 'Kuleler' };
export const DEFAULT_VISION_REGIONS: Record<VisionRegionType, CropRegion> = {
  hand: { x: 0.35, y: 0.72, width: 0.3, height: 0.22 },
  arena: { x: 0.12, y: 0.12, width: 0.76, height: 0.58 },
  towers: { x: 0.04, y: 0.12, width: 0.92, height: 0.58 }
};
export type CardVisualSample = {
  regionType?: VisionRegionType;
  /** Slot provenance for new hand samples; omitted on legacy whole-hand and non-hand samples. */
  slotIndex?: 0 | 1 | 2 | 3;
  /** Real training provenance; absent on legacy samples that only stored a file name. */
  sessionId?: string;
  videoHash?: string;
  sourceId?: string;
  matchId?: string;
  player?: 'blue' | 'red';
  /** Explicit provenance for new training samples; omitted only on legacy samples. */
  verification?: 'human-verified-hand-presence' | 'machine-proposed';
  id: string;
  cardKey: string;
  feature: number[];
  region: CropRegion;
  sourceFrame: string;
  timestampMs: number;
  createdAt: string;
};
export type CardMatch = { cardKey: string; similarity: number; distance: number };

export const DEFAULT_CARD_CROP: CropRegion = DEFAULT_VISION_REGIONS.hand;
export const FEATURE_SIDE = 8;

/** Loads a frame and converts the same normalized crop into a compact RGB feature vector. */
export async function extractCardFeature(dataUrl: string, region: CropRegion): Promise<number[]> {
  const image = new Image();
  image.src = dataUrl;
  await new Promise<void>((resolve, reject) => {
    image.onload = () => resolve();
    image.onerror = () => reject(new Error('Görüntü açılamadı.'));
  });
  const x = Math.max(0, Math.min(0.99, region.x));
  const y = Math.max(0, Math.min(0.99, region.y));
  const width = Math.max(0.01, Math.min(1 - x, region.width));
  const height = Math.max(0.01, Math.min(1 - y, region.height));
  const canvas = document.createElement('canvas');
  canvas.width = FEATURE_SIDE;
  canvas.height = FEATURE_SIDE;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('Görüntü işleme başlatılamadı.');
  context.drawImage(
    image,
    Math.round(x * image.naturalWidth),
    Math.round(y * image.naturalHeight),
    Math.max(1, Math.round(width * image.naturalWidth)),
    Math.max(1, Math.round(height * image.naturalHeight)),
    0, 0, FEATURE_SIDE, FEATURE_SIDE
  );
  const pixels = context.getImageData(0, 0, FEATURE_SIDE, FEATURE_SIDE).data;
  const feature: number[] = [];
  for (let index = 0; index < pixels.length; index += 4) {
    feature.push(pixels[index] / 255, pixels[index + 1] / 255, pixels[index + 2] / 255);
  }
  return feature;
}

/** Mean RGB distance; 0 means identical sampled pixels, 1 is the theoretical maximum. */
export function visualFeatureDistance(left: number[], right: number[]): number {
  if (!left.length || left.length !== right.length) return 1;
  let total = 0;
  for (let index = 0; index < left.length; index += 1) {
    total += Math.abs(left[index] - right[index]);
  }
  return total / left.length;
}

/** Nearest labelled example per card. Similarity is a visual score, not a calibrated probability. */
export function rankCardMatches(feature: number[], samples: CardVisualSample[], limit = 3): CardMatch[] {
  const bestByCard = new Map<string, number>();
  for (const sample of samples) {
    if (sample.feature.length !== feature.length) continue;
    const distance = visualFeatureDistance(feature, sample.feature);
    const previous = bestByCard.get(sample.cardKey);
    if (previous === undefined || distance < previous) bestByCard.set(sample.cardKey, distance);
  }
  return [...bestByCard.entries()]
    .map(([cardKey, distance]) => ({
      cardKey,
      distance,
      similarity: Math.round(Math.max(0, 1 - distance) * 100)
    }))
    .sort((a, b) => a.distance - b.distance)
    .slice(0, Math.max(1, limit));
}
