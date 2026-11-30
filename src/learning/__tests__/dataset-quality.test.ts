import { describe, expect, it } from 'vitest';
import { assessDatasetQuality, findConflictingIdentities, splitDatasetByVideo } from '../dataset-quality';
import type { DatasetImageRecord } from '../dataset-schema';

const videoA = 'a'.repeat(64);
const videoB = 'b'.repeat(64);
const videoC = 'c'.repeat(64);

function record(overrides: Partial<DatasetImageRecord> = {}): DatasetImageRecord {
  const id = overrides.id ?? '1'.repeat(32);
  return {
    schemaVersion: 2,
    id,
    cardKey: 'knight',
    annotation: 'human-verified',
    verification: 'human-verified-hand-presence',
    sourceId: 'source-a',
    matchId: 'match-1',
    player: 'blue',
    timestampMs: 1000,
    frameFileName: 'frame-000001.jpg',
    sessionId: '1764470400000',
    videoHash: videoA,
    slotIndex: 0,
    crop: { x: 0.4, y: 0.72, width: 0.075, height: 0.2 },
    pixelCrop: { x: 100, y: 500, width: 160, height: 180, imageWidth: 1280, imageHeight: 720 },
    imageFile: `images/${id}.jpg`,
    imageSha256: 'd'.repeat(64),
    imageBytes: 1200,
    sourceFrameSha256: 'e'.repeat(64),
    verifiedAt: '2026-11-30T00:00:00.000Z',
    ...overrides
  };
}

describe('dataset quality report', () => {
  it('counts records per card, video and match', () => {
    const report = assessDatasetQuality([
      record({ id: '1'.repeat(32) }),
      record({ id: '2'.repeat(32), videoHash: videoB, matchId: 'match-2', cardKey: 'archers', slotIndex: 1 }),
      record({ id: '3'.repeat(32), videoHash: videoB, matchId: 'match-2', cardKey: 'knight', slotIndex: 2 })
    ]);
    expect(report.totalRecords).toBe(3);
    expect(report.cardCount).toBe(2);
    expect(report.videoCount).toBe(2);
    expect(report.matchCount).toBe(2);
    expect(report.perCard[0]).toMatchObject({ cardKey: 'knight', count: 2, videoCount: 2, matchCount: 2 });
    expect(report.perVideo[0]).toMatchObject({ videoHash: videoB, count: 2, cardCount: 2, matchCount: 1 });
  });

  it('warns about class imbalance, dominant videos and single-video cards', () => {
    const records = [
      ...Array.from({ length: 6 }, (_, index) => record({ id: `${index}`.padStart(32, '0'), videoHash: videoA, slotIndex: 0 })),
      record({ id: '9'.repeat(32), cardKey: 'archers', videoHash: videoB, matchId: 'match-2' })
    ];
    const report = assessDatasetQuality(records, [], { imbalanceRatioLimit: 3, dominantShareLimit: 0.5 });
    expect(report.imbalance.ratio).toBe(6);
    expect(report.warnings.join(' ')).toMatch(/dengesizlik/);
    expect(report.warnings.join(' ')).toMatch(/Tek bir video/);
    expect(report.warnings.join(' ')).toMatch(/archers/);
  });

  it('reports duplicate image content without merging records', () => {
    const report = assessDatasetQuality([
      record({ id: '1'.repeat(32) }),
      record({ id: '2'.repeat(32), timestampMs: 2000, imageFile: `images/${'2'.repeat(32)}.jpg` })
    ]);
    expect(report.duplicateImages).toHaveLength(1);
    expect(report.duplicateImages[0].recordIds).toEqual(['1'.repeat(32), '2'.repeat(32)]);
    expect(report.warnings.join(' ')).toMatch(/tekrar ediyor/);
  });

  it('counts exclusions and missing identity as blockers', () => {
    const report = assessDatasetQuality(
      [record({ cardKey: ' ' }), record({ videoHash: '', id: '2'.repeat(32) })],
      [{ sampleId: 's1', reason: 'legacy-whole-hand-sample' }, { sampleId: 's2', reason: 'missing-video-identity' }]
    );
    expect(report.excludedByReason).toEqual({ 'legacy-whole-hand-sample': 1, 'missing-video-identity': 1 });
    expect(report.missingLabels).toBe(1);
    expect(report.missingVideoIdentity).toBe(1);
    expect(report.blockers.join(' ')).toMatch(/kart etiketi eksik/);
  });

  it('flags conflicting labels for the same frame and slot', () => {
    const conflicts = findConflictingIdentities([
      record({ id: '1'.repeat(32) }),
      record({ id: '2'.repeat(32), cardKey: 'archers' })
    ]);
    expect(conflicts).toHaveLength(1);
  });
});

describe('video-held-out split', () => {
  it('keeps every record of one video in a single partition', () => {
    const records = [
      record({ id: '1'.repeat(32), videoHash: videoA }),
      record({ id: '2'.repeat(32), videoHash: videoA, timestampMs: 2000, slotIndex: 1 }),
      record({ id: '3'.repeat(32), videoHash: videoB, matchId: 'match-2' }),
      record({ id: '4'.repeat(32), videoHash: videoC, matchId: 'match-3' })
    ];
    const split = splitDatasetByVideo(records, { testShare: 0.3 });
    expect(split.eligible).toBe(true);
    expect(split.leakage).toEqual([]);
    expect(split.train.length + split.validation.length + split.test.length).toBe(4);
    for (const item of split.train) expect(split.trainVideos).toContain(item.videoHash);
    for (const item of split.test) expect(split.testVideos).toContain(item.videoHash);
    expect(split.trainVideos.filter(video => split.testVideos.includes(video))).toEqual([]);
    expect(split.trainVideos.filter(video => split.validationVideos.includes(video))).toEqual([]);
    expect(split.validationVideos.filter(video => split.testVideos.includes(video))).toEqual([]);
  });

  it('is deterministic for the same records', () => {
    const records = [
      record({ id: '1'.repeat(32), videoHash: videoA }),
      record({ id: '2'.repeat(32), videoHash: videoB }),
      record({ id: '3'.repeat(32), videoHash: videoC })
    ];
    const first = splitDatasetByVideo(records);
    const second = splitDatasetByVideo(records);
    expect(first.testVideos).toEqual(second.testVideos);
    expect(first.trainVideos).toEqual(second.trainVideos);
  });

  it('refuses a split when only one video exists', () => {
    const split = splitDatasetByVideo([record(), record({ id: '2'.repeat(32), slotIndex: 1 })]);
    expect(split.eligible).toBe(false);
    expect(split.blockers.join(' ')).toMatch(/en az iki/);
  });

  it('rejects an out-of-range test share', () => {
    expect(splitDatasetByVideo([record(), record({ id: '2'.repeat(32), videoHash: videoB })], { testShare: 1 }).eligible).toBe(false);
  });
});
