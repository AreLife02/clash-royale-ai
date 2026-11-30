import { describe, expect, it } from 'vitest';
import type { ReplayTrainingExample, ReplayTrainingDataset } from '../dataset';
import { auditTrainingDataset, evaluateCardPredictions, splitReplayTrainingDataset } from '../training';

function example(id: string, matchId: string, videoHash: string, cardKey = 'hog-rider'): ReplayTrainingExample {
  return {
    id, eventId: `event-${id}`, sourceId: 'source-1', sourceVideoId: 'video-id',
    videoHash, matchId, player: 'blue', cardKey, timestampMs: 1000,
    frameFileName: 'frame-000001.jpg', frameTimestampMs: 1000, elixirBefore: 4,
    annotation: 'human-verified'
  };
}

function dataset(examples: ReplayTrainingExample[]): ReplayTrainingDataset {
  return {
    schemaVersion: 1, exportedAt: '2026-11-30T00:00:00.000Z',
    sources: [{ sourceId: 'source-1', sourceVideoId: 'video-id', title: 'Source', url: 'https://example.com' }],
    matches: [...new Map(examples.map(item => {
      const id = JSON.stringify([item.sourceId, item.videoHash, item.matchId]);
      return [id, { id, sourceId: item.sourceId, sourceVideoId: item.sourceVideoId, videoHash: item.videoHash, matchId: item.matchId }];
    })).values()],
    examples
  };
}

describe('training data quality and evaluation', () => {
  it('reports sample counts, class imbalance and underrepresented labels', () => {
    const report = auditTrainingDataset(dataset([
      example('1', 'm1', 'a'.repeat(64)),
      example('2', 'm1', 'a'.repeat(64)),
      example('3', 'm2', 'b'.repeat(64), 'knight')
    ]), 2);

    expect(report).toMatchObject({
      exampleCount: 3, matchCount: 2, sourceCount: 1,
      cardCounts: { 'hog-rider': 2, knight: 1 },
      leastRepresentedCardCount: 1, mostRepresentedCardCount: 2, imbalanceRatio: 2
    });
    expect(report.warnings.some(item => item.includes('en az 3 ayrı maç'))).toBe(true);
    expect(report.warnings.some(item => item.includes('knight'))).toBe(true);
  });

  it('warns clearly when no reviewed examples exist', () => {
    const report = auditTrainingDataset(dataset([]));
    expect(report.exampleCount).toBe(0);
    expect(report.warnings).toContain('Henüz insan onaylı eğitim örneği yok.');
  });

  it('keeps the same video-match group entirely inside one deterministic split', () => {
    const examples = [
      example('a', 'match-1', 'a'.repeat(64)),
      example('b', 'match-1', 'a'.repeat(64), 'knight'),
      example('c', 'match-2', 'b'.repeat(64)),
      ...Array.from({ length: 120 }, (_, index) => example(`extra-${index}`, `match-${index + 3}`, index.toString(16).padStart(64, '0')))
    ];
    const first = splitReplayTrainingDataset(examples);
    const second = splitReplayTrainingDataset([...examples].reverse());

    expect(first.train.map(item => item.id).sort()).toEqual(second.train.map(item => item.id).sort());
    expect(first.validation.map(item => item.id).sort()).toEqual(second.validation.map(item => item.id).sort());
    expect(first.test.map(item => item.id).sort()).toEqual(second.test.map(item => item.id).sort());

    for (const group of [['a', 'b']]) {
      const partitions = [first.train, first.validation, first.test].filter(part => part.some(item => group.includes(item.id)));
      expect(partitions).toHaveLength(1);
    }
    expect(first.train.length + first.validation.length + first.test.length).toBe(examples.length);
    expect(first.train.length).toBeGreaterThan(0);
    expect(first.validation.length).toBeGreaterThan(0);
    expect(first.test.length).toBeGreaterThan(0);
  });

  it('rejects invalid split ratios', () => {
    expect(() => splitReplayTrainingDataset([], { train: 0.8, validation: 0.1, test: 0.2 })).toThrow();
  });

  it('calculates accuracy, coverage, per-card metrics and unknown predictions', () => {
    const examples = [
      example('1', 'm1', 'a'.repeat(64), 'hog-rider'),
      example('2', 'm2', 'b'.repeat(64), 'hog-rider'),
      example('3', 'm3', 'c'.repeat(64), 'knight'),
      example('4', 'm4', 'd'.repeat(64), 'knight')
    ];
    const report = evaluateCardPredictions(examples, [
      { exampleId: '1', predictedCardKey: 'hog-rider' },
      { exampleId: '2', predictedCardKey: 'knight' },
      { exampleId: '3', predictedCardKey: null }
    ]);

    expect(report).toMatchObject({
      total: 4, correct: 1, accuracy: 0.25, coverage: 0.5,
      missingPredictions: 1, unknownPredictions: 2
    });
    expect(report.perCard.find(item => item.cardKey === 'hog-rider')).toMatchObject({ support: 2, predicted: 1, truePositive: 1, precision: 1, recall: 0.5 });
    expect(report.confusionMatrix['hog-rider'].knight).toBe(1);
    expect(report.confusionMatrix['knight'].__unknown__).toBe(2);
  });

  it('rejects duplicate prediction identities instead of silently overwriting them', () => {
    const item = example('1', 'm1', 'a'.repeat(64));
    expect(() => evaluateCardPredictions([item], [
      { exampleId: item.id, predictedCardKey: 'hog-rider' },
      { exampleId: item.id, predictedCardKey: 'knight' }
    ])).toThrow('Yinelenen tahmin kimliği');
  });
});
