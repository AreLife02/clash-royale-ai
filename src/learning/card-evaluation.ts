import {
  classifyCard,
  DEFAULT_CLASSIFIER_THRESHOLDS,
  validateClassifierThresholds,
  type CardClassifierThresholds
} from './card-classifier';
import type { CardVisualSample } from './vision';

/** A labelled sample plus the group (source video / match) it came from. */
export type GroupedCardSample = { groupId: string; sample: CardVisualSample };

export type CardEvaluationMetrics = {
  /** Samples with a valid feature vector that were classified. */
  total: number;
  confident: number;
  uncertain: number;
  unknown: number;
  /** Samples whose card never appears in any other group; they can never be matched correctly. */
  unseenCardSamples: number;
  /** Seen-card samples answered "confident" with the right card. */
  confidentCorrect: number;
  /** Confident answers (any sample) that were wrong, including unseen cards. */
  confidentWrong: number;
  /** confidentCorrect / confident answers, or null when nothing was confident. */
  confidentAccuracy: number | null;
  /** confident / total. */
  coverage: number;
  /** Best guess (confident or uncertain) was right, over seen-card samples that received a guess. */
  bestGuessAccuracy: number | null;
  /** Most frequent confident mistakes, as "actual -> predicted" counts. */
  confusions: Array<{ actual: string; predicted: string; count: number }>;
};

export type CardEvaluationReport =
  | { status: 'insufficient-data'; reason: string; groupCount: number; warnings: string[] }
  | {
      status: 'evaluated';
      thresholds: CardClassifierThresholds;
      groupCount: number;
      invalidSamples: number;
      metrics: CardEvaluationMetrics;
      /** Held-out evidence limits; a report with warnings must not be presented as a success claim. */
      warnings: string[];
    };

function hasValidFeature(sample: CardVisualSample): boolean {
  return Array.isArray(sample.feature) && sample.feature.length > 0 &&
    sample.feature.every(value => typeof value === 'number' && Number.isFinite(value));
}

/**
 * Leave-one-group-out evaluation: each sample is classified using only samples from OTHER groups,
 * so near-identical frames from the same video never leak between reference and test data.
 * Requires at least two groups; otherwise nothing is evaluated and no accuracy is reported.
 */
export function evaluateCardClassifier(
  samples: GroupedCardSample[],
  thresholds: CardClassifierThresholds = DEFAULT_CLASSIFIER_THRESHOLDS
): CardEvaluationReport {
  const thresholdErrors = validateClassifierThresholds(thresholds);
  if (thresholdErrors.length) throw new Error(thresholdErrors.join(' '));

  const usable = samples
    .filter(item => typeof item.groupId === 'string' && item.groupId.trim() && item.sample && hasValidFeature(item.sample))
    .map(item => ({ ...item, groupId: item.groupId.trim() }));
  const invalidSamples = samples.length - usable.length;
  const groups = [...new Set(usable.map(item => item.groupId))].sort();
  const warnings: string[] = [];
  if (invalidSamples) warnings.push(`${invalidSamples} örnek geçersiz özellik veya grup nedeniyle dışarıda bırakıldı.`);

  if (groups.length < 2) {
    return {
      status: 'insufficient-data',
      reason: 'Değerlendirme için en az iki farklı video/maç grubundan etiketli örnek gerekir.',
      groupCount: groups.length,
      warnings
    };
  }
  if (groups.length < 3) warnings.push('Yalnızca iki grup var; sonuçlar çok kırılgan.');

  const groupsPerCard = new Map<string, Set<string>>();
  for (const item of usable) {
    const set = groupsPerCard.get(item.sample.cardKey) ?? new Set<string>();
    set.add(item.groupId);
    groupsPerCard.set(item.sample.cardKey, set);
  }
  const singleGroupCards = [...groupsPerCard.entries()].filter(([, set]) => set.size < 2).map(([card]) => card);
  if (singleGroupCards.length) {
    warnings.push(`Yalnızca tek grupta görülen kartlar: ${singleGroupCards.sort().join(', ')}.`);
  }

  let confident = 0, uncertain = 0, unknown = 0, unseen = 0;
  let confidentCorrect = 0, confidentWrong = 0;
  let guessed = 0, guessedCorrect = 0;
  const confusion = new Map<string, number>();

  for (const group of groups) {
    const reference = usable.filter(item => item.groupId !== group).map(item => item.sample);
    const referenceCards = new Set(reference.map(sample => sample.cardKey));
    for (const item of usable.filter(candidate => candidate.groupId === group)) {
      const actual = item.sample.cardKey;
      const seen = referenceCards.has(actual);
      if (!seen) unseen += 1;
      const result = classifyCard(item.sample.feature, reference, thresholds);

      if (result.status === 'confident') {
        confident += 1;
        if (seen && result.cardKey === actual) confidentCorrect += 1;
        else {
          confidentWrong += 1;
          const key = `${actual}\u0000${result.cardKey}`;
          confusion.set(key, (confusion.get(key) ?? 0) + 1);
        }
      } else if (result.status === 'uncertain') uncertain += 1;
      else unknown += 1;

      if (seen && result.cardKey !== undefined) {
        guessed += 1;
        if (result.cardKey === actual) guessedCorrect += 1;
      }
    }
  }

  const total = confident + uncertain + unknown;
  if (unseen) warnings.push(`${unseen} örneğin kartı diğer gruplarda hiç yok; bunlar doğru eşleşemez.`);
  const confusions = [...confusion.entries()]
    .map(([key, count]) => {
      const [actual, predicted] = key.split('\u0000');
      return { actual, predicted, count };
    })
    .sort((a, b) => b.count - a.count || a.actual.localeCompare(b.actual) || a.predicted.localeCompare(b.predicted));

  return {
    status: 'evaluated',
    thresholds,
    groupCount: groups.length,
    invalidSamples,
    warnings,
    metrics: {
      total, confident, uncertain, unknown,
      unseenCardSamples: unseen,
      confidentCorrect, confidentWrong,
      confidentAccuracy: confident ? confidentCorrect / confident : null,
      coverage: total ? confident / total : 0,
      bestGuessAccuracy: guessed ? guessedCorrect / guessed : null,
      confusions
    }
  };
}

export type ThresholdSweepEntry = {
  thresholds: CardClassifierThresholds;
  confident: number;
  coverage: number;
  confidentAccuracy: number | null;
};

/** Evaluates a grid of threshold candidates on the same held-out data. */
export function sweepClassifierThresholds(
  samples: GroupedCardSample[],
  candidates: CardClassifierThresholds[]
): ThresholdSweepEntry[] {
  const entries: ThresholdSweepEntry[] = [];
  for (const thresholds of candidates) {
    const report = evaluateCardClassifier(samples, thresholds);
    if (report.status !== 'evaluated') return [];
    entries.push({
      thresholds,
      confident: report.metrics.confident,
      coverage: report.metrics.coverage,
      confidentAccuracy: report.metrics.confidentAccuracy
    });
  }
  return entries;
}

export type ThresholdSelectionOptions = {
  /** Required accuracy of confident answers on held-out groups (default 0.95). */
  minConfidentAccuracy?: number;
  /** Minimum confident answers needed before a threshold is trusted (default 20). */
  minConfidentSamples?: number;
};

/**
 * Picks the sweep entry with the highest coverage whose held-out confident accuracy meets the target
 * with enough supporting answers. Returns null when no entry qualifies: callers must then keep
 * treating every prediction as a review cue.
 */
export function selectClassifierThresholds(
  sweep: ThresholdSweepEntry[],
  options: ThresholdSelectionOptions = {}
): ThresholdSweepEntry | null {
  const minAccuracy = options.minConfidentAccuracy ?? 0.95;
  const minSamples = options.minConfidentSamples ?? 20;
  if (!Number.isFinite(minAccuracy) || minAccuracy < 0 || minAccuracy > 1) {
    throw new Error('minConfidentAccuracy 0 ile 1 arasında olmalı.');
  }
  if (!Number.isInteger(minSamples) || minSamples < 1) {
    throw new Error('minConfidentSamples pozitif bir tam sayı olmalı.');
  }
  let best: ThresholdSweepEntry | null = null;
  for (const entry of sweep) {
    if (entry.confidentAccuracy === null || entry.confidentAccuracy < minAccuracy || entry.confident < minSamples) continue;
    if (!best || entry.coverage > best.coverage ||
        (entry.coverage === best.coverage && entry.confidentAccuracy > (best.confidentAccuracy ?? 0))) {
      best = entry;
    }
  }
  return best;
}
