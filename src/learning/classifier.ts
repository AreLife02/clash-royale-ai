import { visualFeatureDistance } from './vision';

/** What a classifier is allowed to see: only the feature. It never receives the true label or provenance. */
export type ClassifierInput = { feature: number[] };

/** Promise-based classifier. Untrusted outputs are normalized before evaluation. */
export type CardClassifier = {
  classify(input: ClassifierInput): Promise<unknown> | unknown;
};

export type NormalizedPrediction =
  | { outcome: 'accepted'; cardKey: string; confidence: number | null }
  | { outcome: 'abstained'; reason: string }
  | { outcome: 'invalid'; reason: string };

export function normalizeClassifierOutput(raw: unknown, knownLabels?: ReadonlySet<string>): NormalizedPrediction {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return { outcome: 'invalid', reason: 'not-an-object' };
  const output = raw as Record<string, unknown>;
  const abstains = output.abstain === true || output.status === 'abstained' || output.status === 'abstain';
  const hasCardKey = output.cardKey !== undefined && output.cardKey !== null;
  if (abstains && hasCardKey) return { outcome: 'invalid', reason: 'abstain-with-card-key' };
  if (abstains) {
    const reason = typeof output.reason === 'string' && output.reason.trim() ? output.reason.trim() : 'abstained';
    return { outcome: 'abstained', reason };
  }
  if (typeof output.cardKey !== 'string') return { outcome: 'invalid', reason: 'missing-card-key' };
  const cardKey = output.cardKey.trim();
  if (!cardKey) return { outcome: 'invalid', reason: 'blank-card-key' };
  if (knownLabels && !knownLabels.has(cardKey)) return { outcome: 'invalid', reason: 'unknown-card-key' };
  let confidence: number | null = null;
  if (output.confidence !== undefined) {
    if (typeof output.confidence !== 'number' || !Number.isFinite(output.confidence) || output.confidence < 0 || output.confidence > 1) {
      return { outcome: 'invalid', reason: 'invalid-confidence' };
    }
    confidence = output.confidence;
  }
  return { outcome: 'accepted', cardKey, confidence };
}

/** A throwing or rejecting classifier becomes an invalid prediction, never an abstention. */
export async function classifyNormalized(
  classifier: CardClassifier,
  input: ClassifierInput,
  knownLabels?: ReadonlySet<string>
): Promise<NormalizedPrediction> {
  try {
    if (!classifier || typeof classifier.classify !== 'function') return { outcome: 'invalid', reason: 'classifier-not-callable' };
    return normalizeClassifierOutput(await classifier.classify(input), knownLabels);
  } catch {
    return { outcome: 'invalid', reason: 'classifier-threw' };
  }
}

export type NearestNeighborThresholds = { maxDistance: number; minMargin: number };
export const DEFAULT_NEAREST_NEIGHBOR_THRESHOLDS: NearestNeighborThresholds = { maxDistance: 0.12, minMargin: 0.02 };
export type ReferenceSample = { cardKey: string; feature: number[] };

export function validateNearestNeighborThresholds(thresholds: NearestNeighborThresholds): string[] {
  const errors: string[] = [];
  for (const [name, value] of Object.entries(thresholds)) {
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 1) errors.push(`${name} 0 ile 1 arasında olmalı.`);
  }
  return errors;
}

/** Baseline nearest-neighbour classifier. It abstains on weak or single-class evidence. */
export function createNearestNeighborClassifier(
  references: ReadonlyArray<ReferenceSample>,
  thresholds: NearestNeighborThresholds = DEFAULT_NEAREST_NEIGHBOR_THRESHOLDS
): CardClassifier {
  const errors = validateNearestNeighborThresholds(thresholds);
  if (errors.length) throw new Error(errors.join(' '));
  const usable = references.filter(item =>
    typeof item.cardKey === 'string' && item.cardKey.trim() && Array.isArray(item.feature) && item.feature.length > 0 &&
    item.feature.every(value => typeof value === 'number' && Number.isFinite(value)));

  return {
    async classify({ feature }: ClassifierInput) {
      if (!Array.isArray(feature) || !feature.length || !feature.every(value => Number.isFinite(value))) {
        return { abstain: true, reason: 'invalid-feature' };
      }
      const bestByCard = new Map<string, number>();
      for (const item of usable) {
        if (item.feature.length !== feature.length) continue;
        const distance = visualFeatureDistance(feature, item.feature);
        const previous = bestByCard.get(item.cardKey);
        if (previous === undefined || distance < previous) bestByCard.set(item.cardKey, distance);
      }
      const ranked = [...bestByCard.entries()].sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0]));
      const best = ranked[0];
      if (!best) return { abstain: true, reason: 'no-reference-samples' };
      const runnerUp = ranked[1];
      if (!runnerUp) return { abstain: true, reason: 'single-reference-class' };
      if (best[1] > thresholds.maxDistance) return { abstain: true, reason: 'too-far' };
      if (runnerUp[1] - best[1] < thresholds.minMargin) return { abstain: true, reason: 'ambiguous' };
      return { cardKey: best[0], confidence: Math.max(0, 1 - best[1]) };
    }
  };
}
