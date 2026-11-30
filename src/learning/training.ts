import type { ReplayTrainingDataset, ReplayTrainingExample } from './dataset';

export type DatasetQualityReport = {
  exampleCount: number;
  matchCount: number;
  sourceCount: number;
  cardCounts: Record<string, number>;
  leastRepresentedCardCount: number;
  mostRepresentedCardCount: number;
  imbalanceRatio: number;
  warnings: string[];
};

/** Audits label coverage before training; source-only records are not counted as examples. */
export function auditTrainingDataset(
  dataset: ReplayTrainingDataset,
  minimumExamplesPerCard = 5
): DatasetQualityReport {
  const cardCounts: Record<string, number> = {};
  const eventIds = new Set<string>();
  const warnings: string[] = [];
  let duplicateEvents = 0;

  for (const example of dataset.examples) {
    cardCounts[example.cardKey] = (cardCounts[example.cardKey] ?? 0) + 1;
    if (eventIds.has(example.eventId)) duplicateEvents += 1;
    eventIds.add(example.eventId);
  }

  const counts = Object.values(cardCounts);
  const leastRepresentedCardCount = counts.length ? Math.min(...counts) : 0;
  const mostRepresentedCardCount = counts.length ? Math.max(...counts) : 0;
  const imbalanceRatio = leastRepresentedCardCount ? mostRepresentedCardCount / leastRepresentedCardCount : 0;

  if (!dataset.examples.length) warnings.push('Henüz insan onaylı eğitim örneği yok.');
  if (dataset.matches.length < 3) warnings.push('Güvenilir train/validation/test değerlendirmesi için en az 3 ayrı maç grubu önerilir.');
  if (duplicateEvents) warnings.push(`${duplicateEvents} yinelenen olay kimliği bulundu.`);
  for (const [cardKey, count] of Object.entries(cardCounts)) {
    if (count < minimumExamplesPerCard) warnings.push(`${cardKey}: yalnızca ${count} örnek var; önerilen alt sınır ${minimumExamplesPerCard}.`);
  }
  if (imbalanceRatio >= 5) warnings.push(`Sınıf dengesizliği yüksek: en büyük sınıf en küçük sınıfın ${imbalanceRatio.toFixed(1)} katı.`);

  return {
    exampleCount: dataset.examples.length,
    matchCount: dataset.matches.length,
    sourceCount: dataset.sources.length,
    cardCounts,
    leastRepresentedCardCount,
    mostRepresentedCardCount,
    imbalanceRatio: Math.round(imbalanceRatio * 100) / 100,
    warnings
  };
}

export type DatasetSplitRatios = { train: number; validation: number; test: number };
export type ReplayTrainingSplit = {
  train: ReplayTrainingExample[];
  validation: ReplayTrainingExample[];
  test: ReplayTrainingExample[];
  groupCounts: { train: number; validation: number; test: number };
  warnings: string[];
};

function stableHash(value: string): number {
  // FNV-1a, kept unsigned for deterministic cross-platform partitioning.
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/**
 * Keeps every example from the same source video + match in one partition.
 * Hash-based assignment is deterministic and does not depend on input ordering.
 */
export function splitReplayTrainingDataset(
  examples: ReplayTrainingExample[],
  ratios: DatasetSplitRatios = { train: 0.7, validation: 0.15, test: 0.15 }
): ReplayTrainingSplit {
  const ratioTotal = ratios.train + ratios.validation + ratios.test;
  if (![ratios.train, ratios.validation, ratios.test].every(value => Number.isFinite(value) && value >= 0) ||
      Math.abs(ratioTotal - 1) > 1e-9 || ratios.train <= 0 || ratios.validation <= 0 || ratios.test <= 0) {
    throw new Error('Train, validation ve test oranları sıfırdan büyük olmalı ve toplamları 1 olmalı.');
  }

  const groups = new Map<string, ReplayTrainingExample[]>();
  for (const example of examples) {
    const groupKey = JSON.stringify([example.videoHash, example.matchId]);
    const group = groups.get(groupKey) ?? [];
    group.push(example);
    groups.set(groupKey, group);
  }

  const train: ReplayTrainingExample[] = [];
  const validation: ReplayTrainingExample[] = [];
  const test: ReplayTrainingExample[] = [];
  let trainGroups = 0, validationGroups = 0, testGroups = 0;

  for (const [groupKey, group] of [...groups.entries()].sort(([left], [right]) => stableHash(left) - stableHash(right) || left.localeCompare(right))) {
    const bucket = stableHash(groupKey) / 0x1_0000_0000;
    if (bucket < ratios.train) {
      train.push(...group);
      trainGroups += 1;
    } else if (bucket < ratios.train + ratios.validation) {
      validation.push(...group);
      validationGroups += 1;
    } else {
      test.push(...group);
      testGroups += 1;
    }
  }

  const warnings: string[] = [];
  if (groups.size < 3) warnings.push('Üçten az bağımsız maç grubu var; tüm bölümlerin dolması garanti edilemez.');
  if (!validation.length) warnings.push('Validation bölümü boş; doğrulama sonucu üretilemez.');
  if (!test.length) warnings.push('Test bölümü boş; bağımsız test sonucu üretilemez.');
  return {
    train, validation, test,
    groupCounts: { train: trainGroups, validation: validationGroups, test: testGroups },
    warnings
  };
}

export type CardPrediction = { exampleId: string; predictedCardKey: string | null };
export type PerCardEvaluation = {
  cardKey: string;
  support: number;
  predicted: number;
  truePositive: number;
  precision: number;
  recall: number;
  f1: number;
};
export type CardEvaluationReport = {
  total: number;
  correct: number;
  accuracy: number;
  coverage: number;
  perCard: PerCardEvaluation[];
  confusionMatrix: Record<string, Record<string, number>>;
  missingPredictions: number;
  unknownPredictions: number;
};

/** Evaluate predictions against human labels. Pass only the held-out test partition. */
export function evaluateCardPredictions(
  examples: ReplayTrainingExample[],
  predictions: CardPrediction[]
): CardEvaluationReport {
  const exampleIds = new Set(examples.map(example => example.id));
  const predictionById = new Map<string, string | null>();
  for (const prediction of predictions) {
    if (!exampleIds.has(prediction.exampleId)) throw new Error(`Test kümesinde bulunmayan tahmin kimliği: ${prediction.exampleId}`);
    if (predictionById.has(prediction.exampleId)) throw new Error(`Yinelenen tahmin kimliği: ${prediction.exampleId}`);
    predictionById.set(prediction.exampleId, prediction.predictedCardKey);
  }

  const labels = new Set(examples.map(example => example.cardKey));
  const confusionMatrix: Record<string, Record<string, number>> = {};
  for (const label of labels) confusionMatrix[label] = {};
  confusionMatrix['__unknown__'] = {};
  const stats = new Map<string, { support: number; predicted: number; truePositive: number }>();
  for (const label of labels) stats.set(label, { support: 0, predicted: 0, truePositive: 0 });

  let correct = 0, covered = 0, missingPredictions = 0, unknownPredictions = 0;
  for (const example of examples) {
    const actual = example.cardKey;
    const prediction = predictionById.has(example.id) ? predictionById.get(example.id)! : null;
    const predicted = prediction && labels.has(prediction) ? prediction : '__unknown__';
    const actualStats = stats.get(actual)!;
    actualStats.support += 1;
    if (predicted !== '__unknown__') {
      covered += 1;
      stats.get(predicted)!.predicted += 1;
    } else {
      unknownPredictions += 1;
      if (!predictionById.has(example.id)) missingPredictions += 1;
    }
    if (predicted === actual) {
      correct += 1;
      actualStats.truePositive += 1;
    }
    confusionMatrix[actual][predicted] = (confusionMatrix[actual][predicted] ?? 0) + 1;
    if (predicted === '__unknown__') confusionMatrix['__unknown__'][actual] = (confusionMatrix['__unknown__'][actual] ?? 0) + 1;
  }

  const perCard = [...stats.entries()].sort(([left], [right]) => left.localeCompare(right)).map(([cardKey, item]) => {
    const precision = item.predicted ? item.truePositive / item.predicted : 0;
    const recall = item.support ? item.truePositive / item.support : 0;
    const f1 = precision + recall ? (2 * precision * recall) / (precision + recall) : 0;
    return {
      cardKey, support: item.support, predicted: item.predicted, truePositive: item.truePositive,
      precision: roundMetric(precision), recall: roundMetric(recall), f1: roundMetric(f1)
    };
  });

  return {
    total: examples.length,
    correct,
    accuracy: roundMetric(examples.length ? correct / examples.length : 0),
    coverage: roundMetric(examples.length ? covered / examples.length : 0),
    perCard,
    confusionMatrix,
    missingPredictions,
    unknownPredictions
  };
}

function roundMetric(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}
