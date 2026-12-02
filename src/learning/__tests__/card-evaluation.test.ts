import { describe, expect, it } from 'vitest';
import {
  evaluateCardClassifier,
  selectClassifierThresholds,
  sweepClassifierThresholds,
  type GroupedCardSample,
  type ThresholdSweepEntry
} from '../card-evaluation';
import type { CardClassifierThresholds } from '../card-classifier';
import type { CardVisualSample } from '../vision';

const grouped = (groupId: string, cardKey: string, value: number): GroupedCardSample => ({
  groupId,
  sample: {
    id: `${groupId}-${cardKey}-${value}`, cardKey, feature: [value, value, value],
    region: { x: 0, y: 0, width: 1, height: 1 },
    sourceFrame: 'frame-000001.jpg', timestampMs: 0, createdAt: '2026-01-01T00:00:00.000Z'
  } as CardVisualSample
});

const thresholds: CardClassifierThresholds = { maxDistance: 0.1, minMargin: 0.005, unknownDistance: 0.5 };

const twoGroups = [
  grouped('A', 'knight', 0), grouped('A', 'archers', 1),
  grouped('B', 'archers', 0.02), grouped('B', 'knight', 0.01)
];

describe('grouped card classifier evaluation', () => {
  it('reports no accuracy with fewer than two groups', () => {
    const report = evaluateCardClassifier([grouped('A', 'knight', 0), grouped('A', 'archers', 1)], thresholds);
    expect(report.status).toBe('insufficient-data');
    if (report.status === 'insufficient-data') expect(report.groupCount).toBe(1);
  });

  it('normalizes group IDs so whitespace cannot split one video into separate folds', () => {
    const report = evaluateCardClassifier([
      grouped('video-a', 'knight', 0),
      grouped(' video-a ', 'archers', 1)
    ], thresholds);
    expect(report.status).toBe('insufficient-data');
    if (report.status === 'insufficient-data') expect(report.groupCount).toBe(1);
  });

  it('never lets samples from the same group serve as their own reference', () => {
    const report = evaluateCardClassifier([
      grouped('A', 'knight', 0), grouped('A', 'knight', 0),
      grouped('B', 'archers', 1), grouped('B', 'archers', 1)
    ], thresholds);
    expect(report.status).toBe('evaluated');
    if (report.status !== 'evaluated') return;
    expect(report.metrics.unseenCardSamples).toBe(4);
    expect(report.metrics.confident).toBe(0);
    expect(report.metrics.confidentCorrect).toBe(0);
    expect(report.metrics.bestGuessAccuracy).toBeNull();
  });

  it('counts confident mistakes, abstentions and confusions', () => {
    const report = evaluateCardClassifier(twoGroups, thresholds);
    expect(report.status).toBe('evaluated');
    if (report.status !== 'evaluated') return;
    const { metrics } = report;
    expect(metrics.total).toBe(4);
    expect(metrics.confident).toBe(3);
    expect(metrics.unknown).toBe(1);
    expect(metrics.uncertain).toBe(0);
    expect(metrics.confidentCorrect).toBe(2);
    expect(metrics.confidentWrong).toBe(1);
    expect(metrics.confidentAccuracy).toBeCloseTo(2 / 3, 10);
    expect(metrics.coverage).toBeCloseTo(0.75, 10);
    expect(metrics.bestGuessAccuracy).toBeCloseTo(2 / 3, 10);
    expect(metrics.confusions).toEqual([{ actual: 'archers', predicted: 'knight', count: 1 }]);
    expect(report.warnings.some(warning => warning.includes('iki grup'))).toBe(true);
  });

  it('excludes invalid samples and says so', () => {
    const broken = grouped('C', 'knight', 0);
    broken.sample.feature = [Number.NaN, 0, 0];
    const report = evaluateCardClassifier([...twoGroups, broken], thresholds);
    expect(report.status).toBe('evaluated');
    if (report.status !== 'evaluated') return;
    expect(report.invalidSamples).toBe(1);
    expect(report.metrics.total).toBe(4);
    expect(report.warnings.some(warning => warning.includes('geçersiz'))).toBe(true);
  });

  it('warns about cards seen in only one group', () => {
    const report = evaluateCardClassifier([...twoGroups, grouped('B', 'hog-rider', 0.5)], thresholds);
    expect(report.status).toBe('evaluated');
    if (report.status !== 'evaluated') return;
    expect(report.warnings.some(warning => warning.includes('hog-rider'))).toBe(true);
  });
});

describe('threshold sweep and selection', () => {
  it('evaluates each candidate on the same held-out data', () => {
    const strict: CardClassifierThresholds = { maxDistance: 0.005, minMargin: 0.005, unknownDistance: 0.5 };
    const sweep = sweepClassifierThresholds(twoGroups, [thresholds, strict]);
    expect(sweep).toHaveLength(2);
    expect(sweep[0].confident).toBe(3);
    expect(sweep[1].confident).toBe(0);
    expect(sweep[1].confidentAccuracy).toBeNull();
  });

  it('returns an empty sweep when evaluation is impossible', () => {
    expect(sweepClassifierThresholds([grouped('A', 'knight', 0)], [thresholds])).toEqual([]);
  });

  const entry = (maxDistance: number, confident: number, coverage: number, confidentAccuracy: number | null): ThresholdSweepEntry => ({
    thresholds: { maxDistance, minMargin: 0.01, unknownDistance: 0.5 }, confident, coverage, confidentAccuracy
  });

  it('selects the highest coverage that still meets the accuracy target', () => {
    const picked = selectClassifierThresholds([
      entry(0.05, 30, 0.3, 1), entry(0.1, 60, 0.6, 0.97), entry(0.2, 90, 0.9, 0.8)
    ]);
    expect(picked?.thresholds.maxDistance).toBe(0.1);
  });

  it('rejects invalid threshold selection requirements', () => {
    expect(() => selectClassifierThresholds([], { minConfidentAccuracy: 1.1 })).toThrow();
    expect(() => selectClassifierThresholds([], { minConfidentSamples: 0 })).toThrow();
    expect(() => selectClassifierThresholds([], { minConfidentSamples: 1.5 })).toThrow();
  });

  it('refuses to select when evidence is too thin or accuracy too low', () => {
    expect(selectClassifierThresholds([entry(0.05, 5, 0.1, 1), entry(0.2, 90, 0.9, 0.8)])).toBeNull();
    expect(selectClassifierThresholds([entry(0.05, 30, 0.3, null)])).toBeNull();
    expect(selectClassifierThresholds([])).toBeNull();
  });
});
