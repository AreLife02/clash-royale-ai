import type { DatasetImageRecord } from './dataset-schema';
import { validateDatasetRecord } from './dataset-schema';
import { normalizeClassifierOutput, type CardClassifier, type NormalizedPrediction } from './classifier';
import {
  extractCanonicalFeature,
  JpegDecodeError,
  JpegDecoderUnavailableError,
  type JpegDecoder
} from './feature-canonical';
import {
  findReferenceOverlaps,
  validateFeatureRecords,
  validateReferenceVideoHashes,
  verifyDatasetImageIntegrity,
  type FeatureValidationIssue
} from './feature-validation';

export const DEFAULT_CLASSIFIER_TIMEOUT_MS = 10_000;
export const MAX_CONSECUTIVE_CLASSIFIER_TIMEOUTS = 5;

/** schemaVersion 2 is the PR-D evaluation input contract; this does not assert PR-B/C acceptance. */
export type EvaluationImageSample = {
  record: DatasetImageRecord;
  imageBytes: Uint8Array;
};

export type EvaluationExclusionReason =
  | 'invalid-record'
  | 'image-integrity-failed'
  | 'feature-extraction-failed'
  | 'evaluation-stopped-after-timeouts';

export type EvaluationExclusion = {
  recordId: string;
  reason: EvaluationExclusionReason;
  subtype?: string;
  detail?: string;
};

export type DuplicateImageGroup = { imageSha256: string; recordIds: string[] };

export type ClassMetrics = {
  cardKey: string;
  support: number;
  predicted: number;
  truePositive: number;
  falsePositive: number;
  falseNegative: number;
  precision: number;
  recall: number;
  f1: number;
};

export type ClassifierEvaluationMetrics = {
  total: number;
  evaluated: number;
  excluded: number;
  accepted: number;
  abstained: number;
  invalidPredictions: number;
  accuracy: number | null;
  macroPrecision: number;
  macroRecall: number;
  macroF1: number;
  classes: ClassMetrics[];
  confusionMatrix: Array<{ actual: string; predicted: string; count: number }>;
};

export type ClassifierEvaluationReport =
  | {
      status: 'blocked';
      metrics: ClassifierEvaluationMetrics;
      exclusions: EvaluationExclusion[];
      blockers: FeatureValidationIssue[];
      duplicateImageGroups: DuplicateImageGroup[];
      consecutiveTimeouts: 0;
    }
  | {
      status: 'evaluated' | 'stopped-after-timeouts';
      metrics: ClassifierEvaluationMetrics;
      exclusions: EvaluationExclusion[];
      blockers: [];
      duplicateImageGroups: DuplicateImageGroup[];
      consecutiveTimeouts: number;
      timeoutLimit: number;
    };

export type EvaluateClassifierOptions = {
  classifier: CardClassifier;
  samples: readonly EvaluationImageSample[];
  referenceSamples: readonly EvaluationImageSample[];
  referenceVideoHashes: unknown;
  decoder?: JpegDecoder | null;
  timeoutMs?: number;
};

type PreparedSample = { record: DatasetImageRecord; feature: number[] };

function emptyMetrics(total: number, excluded: number): ClassifierEvaluationMetrics {
  return {
    total,
    evaluated: 0,
    excluded,
    accepted: 0,
    abstained: 0,
    invalidPredictions: 0,
    accuracy: null,
    macroPrecision: 0,
    macroRecall: 0,
    macroF1: 0,
    classes: [],
    confusionMatrix: []
  };
}

function duplicateImageGroups(samples: readonly EvaluationImageSample[]): DuplicateImageGroup[] {
  const groups = new Map<string, string[]>();
  for (const sample of samples) {
    const ids = groups.get(sample.record.imageSha256) ?? [];
    ids.push(sample.record.id);
    groups.set(sample.record.imageSha256, ids);
  }
  return [...groups.entries()]
    .filter(([, ids]) => ids.length > 1)
    .map(([imageSha256, recordIds]) => ({ imageSha256, recordIds: [...new Set(recordIds)].sort() }))
    .sort((a, b) => a.imageSha256.localeCompare(b.imageSha256));
}

function metricsFromPredictions(
  total: number,
  excluded: number,
  predictions: Array<{ actual: string; prediction: NormalizedPrediction }>
): ClassifierEvaluationMetrics {
  const accepted = predictions.filter(item => item.prediction.outcome === 'accepted');
  const abstained = predictions.filter(item => item.prediction.outcome === 'abstained').length;
  const invalidPredictions = predictions.filter(item => item.prediction.outcome === 'invalid').length;
  const correct = accepted.filter(item => item.prediction.outcome === 'accepted' && item.prediction.cardKey === item.actual).length;
  const labels = new Set<string>();
  for (const item of predictions) {
    labels.add(item.actual);
    if (item.prediction.outcome === 'accepted') labels.add(item.prediction.cardKey);
  }

  const classes: ClassMetrics[] = [...labels].sort().map(cardKey => {
    const support = predictions.filter(item => item.actual === cardKey).length;
    const predicted = accepted.filter(item => item.prediction.outcome === 'accepted' && item.prediction.cardKey === cardKey).length;
    const truePositive = accepted.filter(item => item.actual === cardKey && item.prediction.outcome === 'accepted' && item.prediction.cardKey === cardKey).length;
    const falsePositive = predicted - truePositive;
    // Abstentions and invalid predictions remain false negatives for the actual class.
    const falseNegative = support - truePositive;
    const precision = predicted ? truePositive / predicted : 0;
    const recall = support ? truePositive / support : 0;
    const f1 = precision + recall ? 2 * precision * recall / (precision + recall) : 0;
    return { cardKey, support, predicted, truePositive, falsePositive, falseNegative, precision, recall, f1 };
  });

  const confusion = new Map<string, number>();
  for (const item of accepted) {
    if (item.prediction.outcome !== 'accepted') continue;
    const key = JSON.stringify([item.actual, item.prediction.cardKey]);
    confusion.set(key, (confusion.get(key) ?? 0) + 1);
  }
  const confusionMatrix = [...confusion.entries()].map(([key, count]) => {
    const [actual, predicted] = JSON.parse(key) as [string, string];
    return { actual, predicted, count };
  }).sort((a, b) => a.actual.localeCompare(b.actual) || a.predicted.localeCompare(b.predicted));

  const macroPrecision = classes.length ? classes.reduce((sum, item) => sum + item.precision, 0) / classes.length : 0;
  const macroRecall = classes.length ? classes.reduce((sum, item) => sum + item.recall, 0) / classes.length : 0;
  const macroF1 = classes.length ? classes.reduce((sum, item) => sum + item.f1, 0) / classes.length : 0;
  return {
    total,
    evaluated: predictions.length,
    excluded,
    accepted: accepted.length,
    abstained,
    invalidPredictions,
    accuracy: predictions.length ? correct / predictions.length : null,
    macroPrecision,
    macroRecall,
    macroF1,
    classes,
    confusionMatrix
  };
}

function validateOptions(options: EvaluateClassifierOptions): FeatureValidationIssue[] {
  const blockers: FeatureValidationIssue[] = [];
  if (!options.classifier || typeof options.classifier.classify !== 'function') {
    blockers.push({ code: 'invalid-record', message: 'Classifier is missing or not callable.', recordIds: [], blocking: true });
  }
  const hashes = validateReferenceVideoHashes(options.referenceVideoHashes);
  if (!hashes.valid) blockers.push(hashes.issue);
  const validEvaluationRecords = options.samples
    .filter(item => item?.record && validateDatasetRecord(item.record).length === 0)
    .map(item => item.record);
  const validReferenceRecords = options.referenceSamples
    .filter(item => item?.record && validateDatasetRecord(item.record).length === 0)
    .map(item => item.record);
  for (const item of options.referenceSamples) {
    const errors = item?.record ? validateDatasetRecord(item.record) : ['Reference record is missing.'];
    if (errors.length) blockers.push({
      code: 'invalid-record',
      message: errors.join(' '),
      recordIds: [item?.record && typeof item.record.id === 'string' ? item.record.id : 'unknown'],
      blocking: true
    });
  }
  blockers.push(...validateFeatureRecords(validEvaluationRecords));
  blockers.push(...validateFeatureRecords(validReferenceRecords));
  if (hashes.valid) {
    const missingReferenceHashes = validReferenceRecords
      .filter(record => !hashes.hashes.has(record.videoHash))
      .map(record => record.id);
    if (missingReferenceHashes.length) blockers.push({
      code: 'invalid-reference-video-hashes',
      message: 'Referans video hash listesi referans kayıtlarının tamamını kapsamıyor.',
      recordIds: missingReferenceHashes.sort(),
      blocking: true
    });
    blockers.push(...findReferenceOverlaps(
      validEvaluationRecords,
      validReferenceRecords,
      options.referenceVideoHashes
    ));
  }
  return blockers;
}

async function prepareSample(
  sample: EvaluationImageSample,
  decoder: JpegDecoder | null | undefined
): Promise<{ prepared?: PreparedSample; exclusion?: EvaluationExclusion }> {
  const errors = validateDatasetRecord(sample.record);
  if (errors.length) return { exclusion: { recordId: sample.record.id, reason: 'invalid-record', detail: errors.join(' ') } };

  const integrity = await verifyDatasetImageIntegrity(sample.record, sample.imageBytes);
  if (!integrity.valid) {
    return { exclusion: { recordId: sample.record.id, reason: 'image-integrity-failed', subtype: integrity.reason } };
  }
  try {
    const feature = extractCanonicalFeature(sample.imageBytes, decoder);
    return { prepared: { record: sample.record, feature } };
  } catch (error) {
    if (error instanceof JpegDecoderUnavailableError) throw error;
    if (error instanceof JpegDecodeError) {
      return { exclusion: { recordId: sample.record.id, reason: 'feature-extraction-failed', subtype: error.code, detail: error.message } };
    }
    return {
      exclusion: {
        recordId: sample.record.id,
        reason: 'feature-extraction-failed',
        subtype: 'unexpected-feature-error',
        detail: error instanceof Error ? error.message : 'Unknown feature extraction error.'
      }
    };
  }
}

type ClassifierCallResult =
  | { kind: 'resolved'; raw: unknown }
  | { kind: 'rejected' }
  | { kind: 'timeout' };

/** Timeout races do not cancel the underlying classifier promise. */
async function callWithTimeout(classifier: CardClassifier, feature: number[], timeoutMs: number): Promise<ClassifierCallResult> {
  let timeout: ReturnType<typeof setTimeout> | undefined;
  const operation = Promise.resolve()
    .then(() => classifier.classify({ feature }))
    .then<ClassifierCallResult, ClassifierCallResult>(raw => ({ kind: 'resolved', raw }), () => ({ kind: 'rejected' }));
  const deadline = new Promise<ClassifierCallResult>(resolve => {
    timeout = setTimeout(() => resolve({ kind: 'timeout' }), timeoutMs);
  });
  const result = await Promise.race([operation, deadline]);
  if (timeout !== undefined) clearTimeout(timeout);
  return result;
}

/** Evaluates human-verified schema-v2 JPEG samples with strict leakage and accounting rules. */
export async function evaluateClassifier(options: EvaluateClassifierOptions): Promise<ClassifierEvaluationReport> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_CLASSIFIER_TIMEOUT_MS;
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs <= 0) throw new Error('timeoutMs must be a positive safe integer.');

  const total = options.samples.length;
  const duplicateGroups = duplicateImageGroups(options.samples);
  const blockers = validateOptions(options);
  for (const sample of options.referenceSamples) {
    if (!sample?.record || validateDatasetRecord(sample.record).length) continue;
    const integrity = await verifyDatasetImageIntegrity(sample.record, sample.imageBytes);
    if (!integrity.valid) blockers.push({
      code: 'image-integrity-failed',
      message: `Reference image integrity failed: ${integrity.reason}.`,
      recordIds: [sample.record.id],
      blocking: true
    });
  }
  if (blockers.length) {
    const exclusions: EvaluationExclusion[] = options.samples.map(sample => ({
      recordId: sample.record.id,
      reason: 'invalid-record',
      detail: 'Evaluation blocked by a global dataset validation issue.'
    }));
    return {
      status: 'blocked',
      metrics: emptyMetrics(total, exclusions.length),
      exclusions,
      blockers,
      duplicateImageGroups: duplicateGroups,
      consecutiveTimeouts: 0
    };
  }

  const exclusions: EvaluationExclusion[] = [];
  const prepared: PreparedSample[] = [];
  for (const sample of options.samples) {
    const result = await prepareSample(sample, options.decoder);
    if (result.exclusion) exclusions.push(result.exclusion);
    else if (result.prepared) prepared.push(result.prepared);
  }

  const knownLabels = new Set<string>([
    ...options.samples.map(item => item.record.cardKey),
    ...options.referenceSamples.map(item => item.record.cardKey)
  ]);
  const predictions: Array<{ actual: string; prediction: NormalizedPrediction }> = [];
  let consecutiveTimeouts = 0;
  let stopped = false;

  for (let index = 0; index < prepared.length; index += 1) {
    const sample = prepared[index];
    const result = await callWithTimeout(options.classifier, sample.feature, timeoutMs);
    if (result.kind === 'timeout') {
      consecutiveTimeouts += 1;
      predictions.push({ actual: sample.record.cardKey, prediction: { outcome: 'invalid', reason: 'classifier-timeout' } });
      if (consecutiveTimeouts >= MAX_CONSECUTIVE_CLASSIFIER_TIMEOUTS) {
        stopped = true;
        for (const pending of prepared.slice(index + 1)) exclusions.push({
          recordId: pending.record.id,
          reason: 'evaluation-stopped-after-timeouts',
          detail: 'Five consecutive classifier calls timed out.'
        });
        break;
      }
      continue;
    }
    if (result.kind === 'resolved') {
      consecutiveTimeouts = 0;
      predictions.push({
        actual: sample.record.cardKey,
        prediction: normalizeClassifierOutput(result.raw, knownLabels)
      });
    } else {
      predictions.push({ actual: sample.record.cardKey, prediction: { outcome: 'invalid', reason: 'classifier-threw' } });
    }
  }

  const metrics = metricsFromPredictions(total, exclusions.length, predictions);
  if (metrics.total !== metrics.evaluated + metrics.excluded ||
      metrics.evaluated !== metrics.accepted + metrics.abstained + metrics.invalidPredictions) {
    throw new Error('Classifier evaluation accounting invariant failed.');
  }

  return {
    status: stopped ? 'stopped-after-timeouts' : 'evaluated',
    metrics,
    exclusions,
    blockers: [],
    duplicateImageGroups: duplicateGroups,
    consecutiveTimeouts,
    timeoutLimit: MAX_CONSECUTIVE_CLASSIFIER_TIMEOUTS
  };
}

/** Backward-compatible descriptive alias for callers that use the longer name. */
export const evaluateCardClassifier = evaluateClassifier;
