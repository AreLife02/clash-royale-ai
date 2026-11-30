import { describe, expect, it } from 'vitest';
import { buildDatasetRecords, type DatasetBuildIo } from '../dataset-build';
import type { CardVisualSample } from '../vision';
import { sha256Hex } from '../sha256';

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0xff, 0xd9]);
const VIDEO_HASH = 'b'.repeat(64);
const FRAME_HASH = 'c'.repeat(64);
const PIXEL_CROP = { x: 100, y: 500, width: 160, height: 180, imageWidth: 1280, imageHeight: 720 };

const sample = (overrides: Partial<CardVisualSample> = {}): CardVisualSample => ({
  id: 'sample-1',
  cardKey: 'knight',
  verification: 'human-verified-hand-presence',
  feature: [],
  region: { x: 0.4, y: 0.72, width: 0.075, height: 0.2 },
  regionType: 'hand',
  slotIndex: 1,
  sourceFrame: 'frame-000010.jpg',
  timestampMs: 5000,
  createdAt: '2026-11-30T00:00:00.000Z',
  sessionId: '1764470400000',
  videoHash: VIDEO_HASH,
  sourceId: 'source-a',
  matchId: 'match-1',
  player: 'blue',
  ...overrides
});

function fakeIo(overrides: Partial<DatasetBuildIo> = {}): DatasetBuildIo {
  return {
    readFrame: async () => ({ dataUrl: 'data:image/jpeg;base64,AA==' }),
    hashFrame: async () => ({ sha256: FRAME_HASH }),
    encodeCrop: async () => ({ bytes: JPEG, pixelCrop: PIXEL_CROP }),
    ...overrides
  };
}

describe('dataset build from real frames', () => {
  it('creates a record with full provenance and hashes the real JPEG bytes', async () => {
    const report = await buildDatasetRecords([sample()], fakeIo());
    expect(report.excluded).toEqual([]);
    expect(report.records).toHaveLength(1);
    const record = report.records[0];
    expect(record.cardKey).toBe('knight');
    expect(record.annotation).toBe('human-verified');
    expect(record.sessionId).toBe('1764470400000');
    expect(record.videoHash).toBe(VIDEO_HASH);
    expect(record.frameFileName).toBe('frame-000010.jpg');
    expect(record.slotIndex).toBe(1);
    expect(record.crop).toEqual({ x: 0.4, y: 0.72, width: 0.075, height: 0.2 });
    expect(record.pixelCrop).toEqual(PIXEL_CROP);
    expect(record.imageFile).toBe(`images/${record.id}.jpg`);
    expect(record.imageSha256).toBe(await sha256Hex(JPEG));
    expect(record.sourceFrameSha256).toBe(FRAME_HASH);
    expect(report.images.get(record.id)).toBe(JPEG);
  });

  it('excludes legacy samples without video identity instead of guessing', async () => {
    const report = await buildDatasetRecords([
      sample({ id: 'legacy-1', sessionId: undefined, videoHash: undefined }),
      sample({ id: 'legacy-2', slotIndex: undefined })
    ], fakeIo());
    expect(report.records).toEqual([]);
    expect(report.excluded.map(item => item.reason)).toEqual(['missing-video-identity', 'legacy-whole-hand-sample']);
  });

  it('excludes samples with missing match identity, invalid frames or unknown cards', async () => {
    const report = await buildDatasetRecords([
      sample({ id: 'a', matchId: '' }),
      sample({ id: 'b', sourceFrame: 'frame-1.jpg' }),
      sample({ id: 'c', cardKey: 'not-a-card' })
    ], fakeIo(), { knownCardKeys: new Set(['knight']) });
    expect(report.records).toEqual([]);
    expect(report.excluded.map(item => item.reason)).toEqual([
      'missing-match-identity', 'invalid-frame-name', 'unknown-card-key'
    ]);
  });

  it('excludes non-hand samples and unreadable frames', async () => {
    const io = fakeIo({
      readFrame: async (_session, fileName) => fileName === 'frame-000011.jpg' ? { error: 'Kare dosyası okunamadı.' } : { dataUrl: 'data:image/jpeg;base64,AA==' },
      encodeCrop: async () => ({ bytes: new Uint8Array([1, 2, 3, 4]), pixelCrop: PIXEL_CROP })
    });
    const report = await buildDatasetRecords([
      sample({ id: 'arena', regionType: 'arena' }),
      sample({ id: 'missing', sourceFrame: 'frame-000011.jpg' }),
      sample({ id: 'bad-jpeg', sourceFrame: 'frame-000012.jpg' })
    ], io);
    expect(report.records).toEqual([]);
    expect(report.excluded.map(item => item.reason)).toEqual(['non-hand-sample', 'frame-unreadable', 'crop-failed']);
  });

  it('keeps one record per frame and slot and rejects conflicting labels', async () => {
    const report = await buildDatasetRecords([
      sample({ id: 'one' }),
      sample({ id: 'same-again' }),
      sample({ id: 'different-card', cardKey: 'archers' })
    ], fakeIo());
    expect(report.records).toHaveLength(1);
    expect(report.excluded.map(item => item.reason)).toEqual(['duplicate-sample-id', 'conflicting-card-label']);
  });

  it('keeps a same-card crop change as a separate JPEG record', async () => {
    const report = await buildDatasetRecords([
      sample({ id: 'original-crop' }),
      sample({ id: 'updated-crop', region: { x: 0.42, y: 0.72, width: 0.075, height: 0.2 } })
    ], fakeIo());
    expect(report.excluded).toEqual([]);
    expect(report.records).toHaveLength(2);
    expect(report.records[0].id).not.toBe(report.records[1].id);
    expect(new Set([...report.images.keys()])).toEqual(new Set(report.records.map(record => record.id)));
  });

  it('does not merge frames with the same file name from different sessions', async () => {
    const report = await buildDatasetRecords([
      sample({ id: 's1', sessionId: '1764470400000' }),
      sample({ id: 's2', sessionId: '1764470400001' })
    ], fakeIo());
    expect(report.records).toHaveLength(2);
    expect(new Set(report.records.map(record => record.id)).size).toBe(2);
  });

  it('produces a deterministic record id for the same pixels', async () => {
    const first = await buildDatasetRecords([sample()], fakeIo());
    const second = await buildDatasetRecords([sample({ id: 'another-id' })], fakeIo());
    expect(first.records[0].id).toBe(second.records[0].id);
  });
});
