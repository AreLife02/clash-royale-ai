export type RgbCardPrototype = { cardKey: string; values: number[] };
export type CardRecognitionResult = {
  cardKey: string | null;
  distance: number | null;
  status: 'match' | 'uncertain' | 'no-prototypes';
  method: 'rgb-prototype-nearest-neighbour';
};

/** Expects a normalized 8x8 RGB vector (192 values); this is a baseline, not a trained vision model. */
export function recognizeCardRgb(
  pixels: number[],
  prototypes: RgbCardPrototype[],
  maxDistance = 28
): CardRecognitionResult {
  const empty = (status: CardRecognitionResult['status']): CardRecognitionResult => ({
    cardKey: null, distance: null, status, method: 'rgb-prototype-nearest-neighbour'
  });

  // Validate the input independently of model availability. Invalid input must never
  // be silently accepted just because no prototypes have been configured yet.
  if (pixels.length !== 192 || pixels.some(value => !Number.isFinite(value) || value < 0 || value > 255)) {
    throw new Error('Görüntü özeti 192 adet 0-255 RGB değeri içermeli.');
  }
  if (!Number.isFinite(maxDistance) || maxDistance < 0) {
    throw new Error('Maksimum eşleşme uzaklığı sıfır veya pozitif bir sayı olmalı.');
  }
  if (!prototypes.length) return empty('no-prototypes');

  let best: { cardKey: string; distance: number } | undefined;
  for (const prototype of prototypes) {
    if (!prototype.cardKey.trim() || prototype.values.length !== 192 ||
        prototype.values.some(value => !Number.isFinite(value) || value < 0 || value > 255)) continue;
    let sum = 0;
    for (let i = 0; i < 192; i++) sum += Math.abs(pixels[i] - prototype.values[i]);
    const distance = sum / 192;
    if (!best || distance < best.distance) best = { cardKey: prototype.cardKey, distance };
  }
  if (!best) return empty('no-prototypes');
  return {
    cardKey: best.distance <= maxDistance ? best.cardKey : null,
    distance: Number(best.distance.toFixed(3)),
    status: best.distance <= maxDistance ? 'match' : 'uncertain',
    method: 'rgb-prototype-nearest-neighbour'
  };
}
