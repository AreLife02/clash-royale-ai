import type { CardVisualSample } from './vision';
import {
  DATASET_SCHEMA_VERSION, FRAME_FILE_NAME, FRAME_SESSION_ID, MAX_DATASET_RECORDS, MAX_IMAGE_BYTES,
  datasetRecordIdentity, isFiniteCrop, looksLikeJpeg,
  type DatasetExclusion, type DatasetExclusionReason, type DatasetImageRecord, type ImageCrop, type PixelCrop
} from './dataset-schema';
import { SHA256_HEX, sha256Hex } from './sha256';

export type FrameDataResult = { dataUrl?: string; error?: string };
export type FrameHashResult = { sha256?: string; error?: string };
export type CropResult = { bytes: Uint8Array; pixelCrop: PixelCrop } | { error: string };

/** All file and image access is injected so the builder stays testable without Electron or a canvas. */
export type DatasetBuildIo = {
  readFrame: (sessionId: string, fileName: string) => Promise<FrameDataResult>;
  hashFrame: (sessionId: string, fileName: string) => Promise<FrameHashResult>;
  encodeCrop: (dataUrl: string, crop: ImageCrop) => Promise<CropResult>;
};

export type DatasetBuildReport = {
  records: DatasetImageRecord[];
  /** JPEG bytes keyed by record id. */
  images: Map<string, Uint8Array>;
  excluded: DatasetExclusion[];
};

export type DatasetBuildOptions = {
  knownCardKeys?: ReadonlySet<string>;
  verifiedAt?: string;
};

const frameCacheKey = (sessionId: string, fileName: string): string => `${sessionId}/${fileName}`;

function validateSample(
  sample: CardVisualSample,
  knownCardKeys: ReadonlySet<string> | undefined
): { reason: DatasetExclusionReason; detail?: string } | null {
  if (!sample || typeof sample !== 'object') return { reason: 'missing-card-label' };
  if (sample.verification === 'machine-proposed' || sample.verification !== 'human-verified-hand-presence') return { reason: 'missing-human-verification' };
  if (typeof sample.cardKey !== 'string' || !sample.cardKey.trim()) return { reason: 'missing-card-label' };
  if (knownCardKeys && !knownCardKeys.has(sample.cardKey)) return { reason: 'unknown-card-key', detail: sample.cardKey };
  if (sample.regionType !== undefined && sample.regionType !== 'hand') return { reason: 'non-hand-sample', detail: sample.regionType };
  if (sample.slotIndex !== 0 && sample.slotIndex !== 1 && sample.slotIndex !== 2 && sample.slotIndex !== 3) {
    return { reason: 'legacy-whole-hand-sample' };
  }
  if (typeof sample.sessionId !== 'string' || !FRAME_SESSION_ID.test(sample.sessionId) ||
      typeof sample.videoHash !== 'string' || !SHA256_HEX.test(sample.videoHash)) {
    return { reason: 'missing-video-identity' };
  }
  if (typeof sample.sourceId !== 'string' || !sample.sourceId.trim() ||
      typeof sample.matchId !== 'string' || !sample.matchId.trim() ||
      (sample.player !== 'blue' && sample.player !== 'red')) {
    return { reason: 'missing-match-identity' };
  }
  if (typeof sample.sourceFrame !== 'string' || !FRAME_FILE_NAME.test(sample.sourceFrame)) return { reason: 'invalid-frame-name' };
  if (!Number.isSafeInteger(sample.timestampMs) || sample.timestampMs < 0) return { reason: 'invalid-timestamp' };
  if (!sample.region || !isFiniteCrop(sample.region as ImageCrop)) return { reason: 'invalid-crop-region' };
  return null;
}

/**
 * Converts human-labelled hand-slot samples into image records backed by the real
 * frame files. A sample is only exported when its video hash, extraction session,
 * frame file, timestamp, slot and crop are all known. Unverifiable samples are
 * excluded with a reason and never silently promoted to training data.
 */
export async function buildDatasetRecords(
  samples: CardVisualSample[],
  io: DatasetBuildIo,
  options: DatasetBuildOptions = {}
): Promise<DatasetBuildReport> {
  const records: DatasetImageRecord[] = [];
  const images = new Map<string, Uint8Array>();
  const excluded: DatasetExclusion[] = [];
  if (!Array.isArray(samples)) return { records, images, excluded: [{ sampleId: '', reason: 'missing-card-label' }] };

  const verifiedAt = options.verifiedAt ?? new Date().toISOString();
  const seenSampleIds = new Set<string>();
  const identityToCard = new Map<string, string>();
  const identityToCrops = new Map<string, Set<string>>();
  const frameData = new Map<string, Promise<FrameDataResult>>();
  const frameHashes = new Map<string, Promise<FrameHashResult>>();
  const readFrame = (sessionId: string, fileName: string): Promise<FrameDataResult> => {
    const key = frameCacheKey(sessionId, fileName);
    const cached = frameData.get(key);
    if (cached) return cached;
    const pending = io.readFrame(sessionId, fileName);
    frameData.set(key, pending);
    return pending;
  };
  const hashFrame = (sessionId: string, fileName: string): Promise<FrameHashResult> => {
    const key = frameCacheKey(sessionId, fileName);
    const cached = frameHashes.get(key);
    if (cached) return cached;
    const pending = io.hashFrame(sessionId, fileName);
    frameHashes.set(key, pending);
    return pending;
  };

  for (const sample of samples) {
    const sampleId = typeof sample?.id === 'string' ? sample.id : '';
    const invalid = validateSample(sample, options.knownCardKeys);
    if (invalid) {
      excluded.push({ sampleId, reason: invalid.reason, ...(invalid.detail ? { detail: invalid.detail } : {}) });
      continue;
    }
    if (seenSampleIds.has(sampleId)) {
      excluded.push({ sampleId, reason: 'duplicate-sample-id' });
      continue;
    }
    seenSampleIds.add(sampleId);
    if (records.length >= MAX_DATASET_RECORDS) {
      excluded.push({ sampleId, reason: 'record-limit-reached' });
      continue;
    }

    const identity = datasetRecordIdentity({
      videoHash: sample.videoHash!,
      sessionId: sample.sessionId!,
      frameFileName: sample.sourceFrame,
      timestampMs: sample.timestampMs,
      slotIndex: sample.slotIndex as 0 | 1 | 2 | 3
    });
    const cropIdentity = JSON.stringify([
      sample.region!.x, sample.region!.y, sample.region!.width, sample.region!.height
    ]);
    const previousCard = identityToCard.get(identity);
    if (previousCard !== undefined) {
      if (previousCard !== sample.cardKey) {
        excluded.push({ sampleId, reason: 'conflicting-card-label', detail: `${previousCard} / ${sample.cardKey}` });
        continue;
      }
      if (identityToCrops.get(identity)?.has(cropIdentity)) {
        excluded.push({ sampleId, reason: 'duplicate-sample-id' });
        continue;
      }
    }

    let frame: FrameDataResult;
    let frameHash: FrameHashResult;
    try {
      [frame, frameHash] = await Promise.all([
        readFrame(sample.sessionId!, sample.sourceFrame),
        hashFrame(sample.sessionId!, sample.sourceFrame)
      ]);
    } catch {
      excluded.push({ sampleId, reason: 'frame-unreadable' });
      continue;
    }
    if (!frame.dataUrl || !frameHash.sha256 || !SHA256_HEX.test(frameHash.sha256)) {
      excluded.push({ sampleId, reason: 'frame-unreadable', detail: frame.error ?? frameHash.error });
      continue;
    }

    let crop: CropResult;
    try {
      crop = await io.encodeCrop(frame.dataUrl, sample.region as ImageCrop);
    } catch {
      excluded.push({ sampleId, reason: 'crop-failed' });
      continue;
    }
    if ('error' in crop) {
      excluded.push({ sampleId, reason: 'crop-failed', detail: crop.error });
      continue;
    }
    if (crop.bytes.length > MAX_IMAGE_BYTES) {
      excluded.push({ sampleId, reason: 'image-too-large' });
      continue;
    }
    if (!looksLikeJpeg(crop.bytes)) {
      excluded.push({ sampleId, reason: 'crop-failed', detail: 'JPEG biçimi doğrulanamadı.' });
      continue;
    }

    const recordIdentity = JSON.stringify([identity, sample.cardKey, cropIdentity]);
    const id = (await sha256Hex(new TextEncoder().encode(recordIdentity))).slice(0, 32);
    const imageSha256 = await sha256Hex(crop.bytes);
    identityToCard.set(identity, sample.cardKey);
    const crops = identityToCrops.get(identity) ?? new Set<string>();
    crops.add(cropIdentity);
    identityToCrops.set(identity, crops);
    records.push({
      schemaVersion: DATASET_SCHEMA_VERSION,
      id,
      cardKey: sample.cardKey,
      annotation: 'human-verified',
      verification: 'human-verified-hand-presence',
      sourceId: sample.sourceId!,
      matchId: sample.matchId!.trim(),
      player: sample.player!,
      timestampMs: sample.timestampMs,
      frameFileName: sample.sourceFrame,
      sessionId: sample.sessionId!,
      videoHash: sample.videoHash!,
      slotIndex: sample.slotIndex as 0 | 1 | 2 | 3,
      crop: { x: sample.region.x, y: sample.region.y, width: sample.region.width, height: sample.region.height },
      pixelCrop: crop.pixelCrop,
      imageFile: `images/${id}.jpg`,
      imageSha256,
      imageBytes: crop.bytes.length,
      sourceFrameSha256: frameHash.sha256,
      verifiedAt: Number.isFinite(Date.parse(sample.createdAt)) ? sample.createdAt : new Date().toISOString()
    });
    images.set(id, crop.bytes);
  }

  records.sort((left, right) =>
    left.timestampMs - right.timestampMs || left.cardKey.localeCompare(right.cardKey) || Date.parse(left.verifiedAt) - Date.parse(right.verifiedAt));
  return { records, images, excluded };
}
