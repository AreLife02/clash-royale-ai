import * as jpeg from 'jpeg-js';
import type { DatasetImageRecord } from '../dataset-schema';
import { sha256Hex } from '../sha256';

export function makeJpeg(red: number, green: number, blue: number): Uint8Array {
  const width = 16, height = 16;
  const data = new Uint8Array(width * height * 4);
  for (let offset = 0; offset < data.length; offset += 4) {
    data[offset] = red;
    data[offset + 1] = green;
    data[offset + 2] = blue;
    data[offset + 3] = 255;
  }
  return new Uint8Array(jpeg.encode({ data, width, height }, 90).data);
}

export async function makeRecord(
  id: string,
  cardKey: string,
  bytes: Uint8Array,
  overrides: Partial<DatasetImageRecord> = {}
): Promise<DatasetImageRecord> {
  const idHex = (await sha256Hex(new TextEncoder().encode(id))).slice(0, 32);
  const imageSha256 = await sha256Hex(bytes);
  const sourceFrameSha256 = await sha256Hex(new TextEncoder().encode(`source-frame:${id}`));
  const videoHash = await sha256Hex(new TextEncoder().encode(`video:${id}`));
  return {
    schemaVersion: 2,
    id: idHex,
    cardKey,
    annotation: 'human-verified',
    verification: 'human-verified-hand-presence',
    sourceId: `source-${id}`,
    matchId: `match-${id}`,
    player: 'blue',
    timestampMs: 1000,
    frameFileName: 'frame-000001.jpg',
    sessionId: '1',
    videoHash,
    slotIndex: 0,
    crop: { x: 0, y: 0, width: 1, height: 1 },
    pixelCrop: { x: 0, y: 0, width: 16, height: 16, imageWidth: 16, imageHeight: 16 },
    imageFile: `images/${idHex}.jpg`,
    imageSha256,
    imageBytes: bytes.byteLength,
    sourceFrameSha256,
    verifiedAt: '2026-12-01T12:00:00.000Z',
    ...overrides
  };
}

export async function makeSample(
  id: string,
  cardKey: string,
  bytes: Uint8Array,
  overrides: Partial<DatasetImageRecord> = {}
) {
  return { record: await makeRecord(id, cardKey, bytes, overrides), imageBytes: bytes };
}
