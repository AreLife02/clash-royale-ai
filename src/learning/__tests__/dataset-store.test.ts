import { describe, expect, it } from 'vitest';
import { base64ToBytes, bytesToBase64 } from '../base64';
import { buildDatasetPackage, mergeDatasetRecords, parseDatasetPackage } from '../dataset-package';
import { buildDatasetRecords } from '../dataset-build';
import { DatasetStoreController } from '../dataset-store';
import type { CardVisualSample } from '../vision';
import { persistDatasetBeforeReplace } from '../../ui/TrainingDatasetPanel';

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0xff, 0xd9]);
const sample = (id: string, timestampMs: number): CardVisualSample => ({
  id, cardKey: 'knight', verification: 'human-verified-hand-presence', feature: [],
  region: { x: 0.4, y: 0.72, width: 0.075, height: 0.2 }, regionType: 'hand', slotIndex: 0,
  sourceFrame: 'frame-000001.jpg', timestampMs, createdAt: '2026-11-30T00:00:00.000Z',
  sessionId: '1764470400000', videoHash: 'b'.repeat(64), sourceId: 'source-a', matchId: 'match-1', player: 'blue'
});

async function packageFor(id: string, timestampMs: number): Promise<string> {
  const built = await buildDatasetRecords([sample(id, timestampMs)], {
    readFrame: async () => ({ dataUrl: 'data:image/jpeg;base64,AA==' }),
    hashFrame: async () => ({ sha256: 'c'.repeat(64) }),
    encodeCrop: async () => ({ bytes: JPEG, pixelCrop: { x: 100, y: 500, width: 160, height: 180, imageWidth: 1280, imageHeight: 720 } })
  });
  return bytesToBase64((await buildDatasetPackage(built.records, built.images, '2026-11-30T00:00:00.000Z')).zip);
}

describe('shared dataset store', () => {
  it('keeps the previous shared state when persisting a built dataset fails', async () => {
    const store = new DatasetStoreController();
    const existing = { id: 'existing', timestampMs: 1000 } as never;
    const incoming = { id: 'incoming', timestampMs: 2000 } as never;
    store.replace([existing], new Map());
    const error = await persistDatasetBeforeReplace(
      [existing, incoming], new Map(), async () => 'disk full',
      (records, images) => store.replace(records, images)
    );
    expect(error).toBe('disk full');
    expect(store.getSnapshot().records).toEqual([existing]);
  });

  it('replaces the shared state only after persistence succeeds', async () => {
    const store = new DatasetStoreController();
    const existing = { id: 'existing', timestampMs: 1000 } as never;
    const incoming = { id: 'incoming', timestampMs: 2000 } as never;
    store.replace([existing], new Map());
    const error = await persistDatasetBeforeReplace(
      [existing, incoming], new Map(), async () => null,
      (records, images) => store.replace(records, images)
    );
    expect(error).toBeNull();
    expect(store.getSnapshot().records).toEqual([existing, incoming]);
  });

  it('keeps an import result when the panel is remounted while import is pending', async () => {
    const firstPackage = await packageFor('sample-1', 1000);
    const secondPackage = await packageFor('sample-2', 2000);
    const store = new DatasetStoreController();
    await store.load(async () => ({ base64: firstPackage }));

    let release!: (value: { base64: string }) => void;
    const delayedPackage = new Promise<{ base64: string }>(resolve => { release = resolve; });
    const importing = store.importPackage(() => delayedPackage, async () => null);

    // A newly mounted panel reads the same controller while the old import is still open.
    const remountedSnapshot = store.getSnapshot();
    expect(remountedSnapshot.records).toHaveLength(1);
    release({ base64: secondPackage });
    await importing;

    const finalSnapshot = store.getSnapshot();
    expect(finalSnapshot.records).toHaveLength(2);
    expect(finalSnapshot.records.map(record => record.timestampMs).sort()).toEqual([1000, 2000]);
  });

  it('keeps the ZIP import when the first video build is queued at the same time', async () => {
    const firstPackage = await packageFor('sample-1', 1000);
    const importedPackage = await packageFor('sample-2', 2000);
    const builtFromFirstVideo = await packageFor('sample-3', 3000);
    const store = new DatasetStoreController();
    await store.load(async () => ({ base64: firstPackage }));

    let release!: (value: { base64: string }) => void;
    const importing = store.importPackage(
      () => new Promise<{ base64: string }>(resolve => { release = resolve; }),
      async () => null
    );
    const building = store.enqueue(async () => {
      const parsed = await parseDatasetPackage(base64ToBytes(builtFromFirstVideo)!);
      const current = store.getSnapshot();
      const merged = mergeDatasetRecords(current.records, parsed.records);
      store.replace(merged.records, new Map([...current.images, ...parsed.images]));
    });
    await Promise.resolve();
    await Promise.resolve();
    release({ base64: importedPackage });
    await Promise.all([importing, building]);

    expect(store.getSnapshot().records.map(record => record.timestampMs).sort()).toEqual([1000, 2000, 3000]);
  });
});
