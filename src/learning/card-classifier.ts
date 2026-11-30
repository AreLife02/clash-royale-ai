import { rankCardMatches, type CardVisualSample } from './vision';

/**
 * - confident: the nearest labelled card is close enough and clearly ahead of the runner-up.
 * - uncertain: a best guess exists but must be reviewed by a human before use.
 * - unknown: nothing in the labelled reference set is close; no guess is offered.
 */
export type CardClassificationStatus = 'confident' | 'uncertain' | 'unknown';

export type CardClassificationReason =
  | 'ok'
  | 'no-reference-samples'
  | 'invalid-feature'
  | 'too-far'
  | 'far'
  | 'ambiguous'
  | 'single-reference-class';

export type CardClassifierThresholds = {
  /** Best distance above this is only an uncertain guess. */
  maxDistance: number;
  /** Runner-up distance minus best distance below this is ambiguous. */
  minMargin: number;
  /** Best distance above this yields no guess at all. */
  unknownDistance: number;
};

/**
 * Uncalibrated starting values for the 8x8 RGB baseline. They are NOT derived from data:
 * replace them with thresholds chosen by evaluateCardClassifier / sweepThresholds on held-out videos.
 */
export const DEFAULT_CLASSIFIER_THRESHOLDS: CardClassifierThresholds = {
  maxDistance: 0.12,
  minMargin: 0.02,
  unknownDistance: 0.3
};

export type CardClassification = {
  status: CardClassificationStatus;
  reason: CardClassificationReason;
  /** Best guess; absent when status is "unknown". */
  cardKey?: string;
  /** Nearest-neighbour distance (0–1). This is a visual distance, not a probability. */
  distance?: number;
  /** Runner-up distance minus best distance; null when only one card class exists. */
  margin: number | null;
  runnerUpCardKey?: string;
};

export function validateClassifierThresholds(thresholds: CardClassifierThresholds): string[] {
  const errors: string[] = [];
  const { maxDistance, minMargin, unknownDistance } = thresholds;
  for (const [name, value] of Object.entries({ maxDistance, minMargin, unknownDistance })) {
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 1) {
      errors.push(`${name} 0 ile 1 arasında olmalı.`);
    }
  }
  if (!errors.length && unknownDistance < maxDistance) {
    errors.push('unknownDistance, maxDistance değerinden küçük olamaz.');
  }
  return errors;
}

/**
 * Classifies a hand-region feature against labelled samples and abstains when evidence is weak.
 * Without labelled samples for at least two cards the matcher cannot separate classes, so a
 * single-class reference set never produces a "confident" answer.
 */
export function classifyCard(
  feature: number[],
  samples: CardVisualSample[],
  thresholds: CardClassifierThresholds = DEFAULT_CLASSIFIER_THRESHOLDS
): CardClassification {
  const errors = validateClassifierThresholds(thresholds);
  if (errors.length) throw new Error(errors.join(' '));
  if (!feature.length || !feature.every(value => Number.isFinite(value))) {
    return { status: 'unknown', reason: 'invalid-feature', margin: null };
  }

  const usableSamples = samples.filter(sample => sample && Array.isArray(sample.feature) && sample.feature.length === feature.length && sample.feature.length > 0 && sample.feature.every(value => typeof value === 'number' && Number.isFinite(value)) && typeof sample.cardKey === 'string' && sample.cardKey.trim());
  const ranked = rankCardMatches(feature, usableSamples, 2);
  const best = ranked[0];
  if (!best) return { status: 'unknown', reason: 'no-reference-samples', margin: null };

  const runnerUp = ranked[1];
  const margin = runnerUp ? runnerUp.distance - best.distance : null;
  const result = {
    cardKey: best.cardKey,
    distance: best.distance,
    margin,
    ...(runnerUp ? { runnerUpCardKey: runnerUp.cardKey } : {})
  };

  if (best.distance > thresholds.unknownDistance) {
    return { status: 'unknown', reason: 'too-far', distance: best.distance, margin };
  }
  if (best.distance > thresholds.maxDistance) {
    return { status: 'uncertain', reason: 'far', ...result };
  }
  if (margin === null) {
    return { status: 'uncertain', reason: 'single-reference-class', ...result };
  }
  if (margin < thresholds.minMargin) {
    return { status: 'uncertain', reason: 'ambiguous', ...result };
  }
  return { status: 'confident', reason: 'ok', ...result };
}
