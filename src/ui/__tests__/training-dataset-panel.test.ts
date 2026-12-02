import { describe, expect, it } from 'vitest';
import { bytesToBase64 } from '../../learning/base64';
import { buildDatasetPackage } from '../../learning/dataset-package';
import { buildDatasetRecords } from '../../learning/dataset-build';
import type { CardVisualSample } from '../../learning/vision';
import { datasetActionsEnabled, loadStoredDataset } from '../TrainingDatasetPanel';

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0xff, 0xd9]);
const sample = (): CardVisualSample => ({
  id: 'sample-1', cardKey: 'knight', verification: 'human-verified-hand-presence', feature: [],
  region: { x: 0.4, y: 0.72, width: 0.075, height: 0.2 }, regionType: 'hand', slotIndex: 0,
  sourceFrame: 'frame-000001.jpg', timestampMs: 1000, createdAt: '2026-11-30T00:00:00.000Z',
  sessionId: '1764470400000', videoHash: 'b'.repeat(64), sourceId: 'source-a', matchId: 'match-1', player: 'blue'
});

describe('training dataset panel loading guard', () => {
  it('keeps build, import and export disabled while the store is loading', () => {
    expect(datasetActionsEnabled(false, false)).toBe(false);
    expect(datasetActionsEnabled(false, true)).toBe(false);
  });

  it('enables actions only after loading completes and no operation is busy', () => {
    expect(datasetActionsEnabled(true, false)).toBe(true);
    expect(datasetActionsEnabled(true, true)).toBe(false);
  });

  it('waits for delayed readStore and parses the stored ZIP before completing', async () => {
    const built = await buildDatasetRecords([sample()], {
      readFrame: async () => ({ dataUrl: 'data:image/jpeg;base64,AA==' }),
      hashFrame: async () => ({ sha256: 'c'.repeat(64) }),
      encodeCrop: async () => ({ bytes: JPEG, pixelCrop: { x: 100, y: 500, width: 160, height: 180, imageWidth: 1280, imageHeight: 720 } })
    });
    const packaged = await buildDatasetPackage(built.records, built.images, '2026-11-30T00:00:00.000Z');
    let release!: (value: { base64: string }) => void;
    const delayedStore = new Promise<{ base64: string }>(resolve => { release = resolve; });
    let settled = false;
    const loading = loadStoredDataset(() => delayedStore).then(result => { settled = true; return result; });

    await Promise.resolve();
    expect(settled).toBe(false);
    release({ base64: bytesToBase64(packaged.zip) });
    const result = await loading;
    expect(settled).toBe(true);
    expect(result.error).toBeUndefined();
    expect(result.records).toEqual(built.records);
    expect(result.images.get(built.records[0].id)).toEqual(JPEG);
  });
});
