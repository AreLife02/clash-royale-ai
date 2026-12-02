import { describe, expect, it } from 'vitest';
import { buildDatasetRecords } from '../dataset-build';
import { buildDatasetPackage, mergeDatasetRecords, parseDatasetPackage, MANIFEST_FILE } from '../dataset-package';
import type { DatasetImageRecord } from '../dataset-schema';
import type { CardVisualSample } from '../vision';
import { createZip, readZip, type ZipInputEntry } from '../zip';

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0xff, 0xd9]);
const VIDEO_HASH = 'b'.repeat(64);

const sample = (overrides: Partial<CardVisualSample> = {}): CardVisualSample => ({
  id: 'sample-1',
  cardKey: 'knight',
  verification: 'human-verified-hand-presence',
  feature: [],
  region: { x: 0.4, y: 0.72, width: 0.075, height: 0.2 },
  regionType: 'hand',
  slotIndex: 0,
  sourceFrame: 'frame-000001.jpg',
  timestampMs: 1000,
  createdAt: '2026-11-30T00:00:00.000Z',
  sessionId: '1764470400000',
  videoHash: VIDEO_HASH,
  sourceId: 'source-a',
  matchId: 'match-1',
  player: 'blue',
  ...overrides
});

const io = {
  readFrame: async () => ({ dataUrl: 'data:image/jpeg;base64,AA==' }),
  hashFrame: async () => ({ sha256: 'c'.repeat(64) }),
  encodeCrop: async () => ({ bytes: JPEG, pixelCrop: { x: 100, y: 500, width: 160, height: 180, imageWidth: 1280, imageHeight: 720 } })
};

async function buildRecords(): Promise<{ records: DatasetImageRecord[]; images: Map<string, Uint8Array> }> {
  const report = await buildDatasetRecords([
    sample(),
    sample({ id: 'sample-2', slotIndex: 2, timestampMs: 2000, sourceFrame: 'frame-000002.jpg' })
  ], io);
  return { records: report.records, images: report.images };
}

async function rebuild(zip: Uint8Array, mutate: (entries: ZipInputEntry[]) => ZipInputEntry[]): Promise<Uint8Array> {
  const archive = readZip(zip);
  expect(archive.errors).toEqual([]);
  return createZip(mutate(archive.entries.map(entry => ({ name: entry.name, data: entry.data }))));
}

describe('dataset package export and import', () => {
  it('exports real JPEG bytes, a manifest and verified hashes', async () => {
    const { records, images } = await buildRecords();
    const { zip, manifest } = await buildDatasetPackage(records, images, '2026-11-30T00:00:00.000Z');
    expect(manifest.recordCount).toBe(2);
    expect(manifest.videoMetadata).toEqual([expect.objectContaining({
      videoHash: VIDEO_HASH,
      sourceId: 'source-a',
      matchIds: ['match-1'],
      players: ['blue'],
      recordCount: 2
    })]);
    expect(Object.keys(manifest.imageHashes).sort()).toEqual(records.map(record => record.imageFile).sort());
    const names = readZip(zip).entries.map(entry => entry.name);
    expect(names).toContain(MANIFEST_FILE);
    expect(names).toContain('README.txt');
    for (const record of records) expect(names).toContain(record.imageFile);
  });

  it('imports the package back with identical records, slots and images', async () => {
    const { records, images } = await buildRecords();
    const { zip } = await buildDatasetPackage(records, images);
    const parsed = await parseDatasetPackage(zip);
    expect(parsed.errors).toEqual([]);
    expect(parsed.records).toEqual(records);
    expect(parsed.manifest?.videoMetadata[0].videoHash).toBe(VIDEO_HASH);
    expect(parsed.records.map(record => record.slotIndex).sort()).toEqual([0, 2]);
    expect(parsed.records[0].sessionId).toBe('1764470400000');
    for (const record of records) expect(parsed.images.get(record.id)).toEqual(JPEG);
  });

  it('rejects an image whose pixels were modified', async () => {
    const { records, images } = await buildRecords();
    const { zip } = await buildDatasetPackage(records, images);
    const tampered = await rebuild(zip, entries => entries.map(entry => {
      if (entry.name !== records[0].imageFile) return entry;
      const data = entry.data.slice();
      data[5] ^= 0xff;
      return { ...entry, data };
    }));
    const parsed = await parseDatasetPackage(tampered);
    expect(parsed.records).toEqual([]);
    expect(parsed.errors.join(' ')).toMatch(/SHA-256 özeti değiştirilmiş/);
  });

  it('rejects a package with a missing image file', async () => {
    const { records, images } = await buildRecords();
    const { zip } = await buildDatasetPackage(records, images);
    const incomplete = await rebuild(zip, entries => entries.filter(entry => entry.name !== records[1].imageFile));
    const parsed = await parseDatasetPackage(incomplete);
    expect(parsed.records).toEqual([]);
    expect(parsed.errors.join(' ')).toMatch(/Görüntü dosyası eksik/);
  });

  it('rejects a manifest whose record count does not match its content', async () => {
    const { records, images } = await buildRecords();
    const { zip } = await buildDatasetPackage(records, images);
    const corrupted = await rebuild(zip, entries => entries.map(entry => {
      if (entry.name !== MANIFEST_FILE) return entry;
      const manifest = JSON.parse(new TextDecoder().decode(entry.data));
      manifest.recordCount = 5;
      return { ...entry, data: new TextEncoder().encode(JSON.stringify(manifest)) };
    }));
    const parsed = await parseDatasetPackage(corrupted);
    expect(parsed.records).toEqual([]);
    expect(parsed.errors.join(' ')).toMatch(/Kayıt sayısı/);
  });

  it('rejects an unsupported schema version and foreign archives', async () => {
    const legacy = createZip([{ name: MANIFEST_FILE, data: new TextEncoder().encode(JSON.stringify({ schemaVersion: 1, decisions: [] })) }]);
    expect((await parseDatasetPackage(legacy)).errors.length).toBeGreaterThan(0);
    const foreign = createZip([{ name: 'notes.txt', data: new TextEncoder().encode('hello') }]);
    expect((await parseDatasetPackage(foreign)).errors).toContain('Paket içinde manifest.json yok.');
  });

  it('refuses to build a package from an image that is not a verified JPEG', async () => {
    const { records } = await buildRecords();
    const images = new Map<string, Uint8Array>();
    for (const record of records) {
      const notJpeg = new Uint8Array(record.imageBytes);
      images.set(record.id, notJpeg);
    }
    await expect(buildDatasetPackage(records, images)).rejects.toThrow(/JPEG/);
  });
});

describe('dataset merge', () => {
  it('adds new records and skips identical duplicates', async () => {
    const { records } = await buildRecords();
    const first = mergeDatasetRecords([], records);
    expect(first.added).toBe(2);
    const second = mergeDatasetRecords(first.records, records);
    expect(second.errors).toEqual([]);
    expect(second.added).toBe(0);
    expect(second.skipped).toBe(2);
    expect(second.records).toHaveLength(2);
  });

  it('replaces a human-corrected crop for the same card and frame slot', async () => {
    const { records } = await buildRecords();
    const existing = [records[0]];
    const corrected: DatasetImageRecord = {
      ...records[0],
      id: 'e'.repeat(32),
      crop: { ...records[0].crop, x: records[0].crop.x + 0.01 },
      pixelCrop: { ...records[0].pixelCrop, x: records[0].pixelCrop.x + 10 },
      imageFile: `images/${'e'.repeat(32)}.jpg`,
      imageSha256: 'd'.repeat(64),
      verifiedAt: '2026-12-01T00:00:00.000Z'
    };
    const merged = mergeDatasetRecords(existing, [corrected]);
    expect(merged.errors).toEqual([]);
    expect(merged.added).toBe(0);
    expect(merged.replaced).toBe(1);
    expect(merged.records).toEqual([corrected]);
  });

  it('does not let an older exported crop overwrite a newer local correction', async () => {
    const { records } = await buildRecords();
    const newer: DatasetImageRecord = {
      ...records[0],
      id: 'a'.repeat(32),
      imageFile: `images/${'a'.repeat(32)}.jpg`,
      imageSha256: 'a'.repeat(64),
      verifiedAt: '2026-12-02T00:00:00.000Z'
    };
    const older: DatasetImageRecord = {
      ...records[0],
      id: 'b'.repeat(32),
      imageFile: `images/${'b'.repeat(32)}.jpg`,
      imageSha256: 'b'.repeat(64),
      verifiedAt: '2026-11-29T00:00:00.000Z'
    };
    const merged = mergeDatasetRecords([newer], [older]);
    expect(merged.errors).toEqual([]);
    expect(merged.replaced).toBe(0);
    expect(merged.skipped).toBe(1);
    expect(merged.records).toEqual([newer]);
  });

  it('keeps existing data untouched when the same frame and slot has another label', async () => {
    const { records } = await buildRecords();
    const existing = [records[0]];
    const conflicting: DatasetImageRecord = { ...records[0], id: 'f'.repeat(32), cardKey: 'archers' };
    const merged = mergeDatasetRecords(existing, [conflicting]);
    expect(merged.errors).toHaveLength(1);
    expect(merged.records).toEqual(existing);
    expect(merged.added).toBe(0);
  });
});
