import { SHA256_HEX } from './sha256';

/** Version 2 adds real image files, video identity, frame session, slot and crop provenance. */
export const DATASET_SCHEMA_VERSION = 2;
export const MAX_DATASET_RECORDS = 4000;
export const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
export const FRAME_FILE_NAME = /^frame-\d{6}\.jpg$/;
export const FRAME_SESSION_ID = /^\d+$/;
export const RECORD_ID = /^[a-f0-9]{32}$/;
export const IMAGE_FILE_NAME = /^images\/[a-f0-9]{32}\.jpg$/;

export type ImageCrop = { x: number; y: number; width: number; height: number };
export type PixelCrop = { x: number; y: number; width: number; height: number; imageWidth: number; imageHeight: number };

/**
 * One human-labelled hand-card image. It records where the pixels came from
 * (video content hash, extraction session, frame, timestamp, hand slot) so that
 * frames with the same file name from different videos can never be confused.
 *
 * This is a "card seen in hand" observation. It is not a card-play event.
 */
export type DatasetImageRecord = {
  schemaVersion: 2;
  id: string;
  cardKey: string;
  annotation: 'human-verified';
  verification: 'human-verified-hand-presence';
  sourceId: string;
  matchId: string;
  player: 'blue' | 'red';
  /** Frame time in milliseconds from the start of the source video. */
  timestampMs: number;
  frameFileName: string;
  sessionId: string;
  /** SHA-256 of the complete source video file. */
  videoHash: string;
  slotIndex: 0 | 1 | 2 | 3;
  /** Normalized crop inside the frame that was used to create the example. */
  crop: ImageCrop;
  /** Exact pixel rectangle that was encoded, with the source image size. */
  pixelCrop: PixelCrop;
  imageFile: string;
  /** SHA-256 of the exported JPEG bytes. */
  imageSha256: string;
  imageBytes: number;
  /** SHA-256 of the complete source frame JPEG. */
  sourceFrameSha256: string;
  verifiedAt: string;
};

export type DatasetExclusionReason =
  | 'missing-card-label'
  | 'missing-human-verification'
  | 'unknown-card-key'
  | 'non-hand-sample'
  | 'legacy-whole-hand-sample'
  | 'missing-video-identity'
  | 'missing-match-identity'
  | 'invalid-frame-name'
  | 'invalid-timestamp'
  | 'invalid-crop-region'
  | 'duplicate-sample-id'
  | 'conflicting-card-label'
  | 'frame-unreadable'
  | 'crop-failed'
  | 'image-too-large'
  | 'record-limit-reached';

export type DatasetExclusion = { sampleId: string; reason: DatasetExclusionReason; detail?: string };

/** Identity of one image example; two records with this key describe the same pixels. */
export function datasetRecordIdentity(
  record: Pick<DatasetImageRecord, 'videoHash' | 'sessionId' | 'frameFileName' | 'timestampMs' | 'slotIndex'>
): string {
  return JSON.stringify([record.videoHash, record.sessionId, record.frameFileName, record.timestampMs, record.slotIndex]);
}

export function isFiniteCrop(crop: ImageCrop): boolean {
  const values = [crop.x, crop.y, crop.width, crop.height];
  if (!values.every(Number.isFinite)) return false;
  if (crop.x < 0 || crop.y < 0 || crop.width <= 0 || crop.height <= 0) return false;
  return crop.x + crop.width <= 1 + 1e-9 && crop.y + crop.height <= 1 + 1e-9;
}

function isPixelCrop(value: unknown): value is PixelCrop {
  if (!value || typeof value !== 'object') return false;
  const crop = value as Record<string, unknown>;
  const numbers = ['x', 'y', 'width', 'height', 'imageWidth', 'imageHeight'].map(key => crop[key]);
  if (!numbers.every(part => typeof part === 'number' && Number.isFinite(part))) return false;
  const { x, y, width, height, imageWidth, imageHeight } = crop as unknown as PixelCrop;
  if (![x, y, width, height, imageWidth, imageHeight].every(Number.isInteger)) return false;
  if (imageWidth <= 0 || imageHeight <= 0 || imageWidth > 100000 || imageHeight > 100000) return false;
  return x >= 0 && y >= 0 && width > 0 && height > 0 && x + width <= imageWidth && y + height <= imageHeight;
}

/** Structural validation used before any imported record can be merged. */
export function validateDatasetRecord(value: unknown): string[] {
  if (!value || typeof value !== 'object') return ['Kayıt bir nesne değil.'];
  const record = value as Record<string, unknown>;
  const errors: string[] = [];
  if (record.schemaVersion !== DATASET_SCHEMA_VERSION) errors.push('Kayıt şema sürümü desteklenmiyor.');
  if (typeof record.id !== 'string' || !RECORD_ID.test(record.id)) errors.push('Kayıt kimliği geçersiz.');
  if (typeof record.cardKey !== 'string' || !record.cardKey.trim()) errors.push('Kart etiketi eksik.');
  if (record.annotation !== 'human-verified') errors.push('Yalnızca insan doğrulamalı kayıtlar kabul edilir.');
  if (record.verification !== 'human-verified-hand-presence') errors.push('İnsan doğrulamalı el gözlemi kanıtı eksik veya geçersiz.');
  if (typeof record.sourceId !== 'string' || !record.sourceId.trim()) errors.push('Kaynak video kimliği eksik.');
  if (typeof record.matchId !== 'string' || !record.matchId.trim()) errors.push('Maç kimliği eksik.');
  if (record.player !== 'blue' && record.player !== 'red') errors.push('Oyuncu tarafı geçersiz.');
  if (typeof record.timestampMs !== 'number' || !Number.isSafeInteger(record.timestampMs) || record.timestampMs < 0) {
    errors.push('Kare zaman damgası geçersiz.');
  }
  if (typeof record.frameFileName !== 'string' || !FRAME_FILE_NAME.test(record.frameFileName)) errors.push('Kare dosya adı geçersiz.');
  if (typeof record.sessionId !== 'string' || !FRAME_SESSION_ID.test(record.sessionId)) errors.push('Kare oturum kimliği geçersiz.');
  if (typeof record.videoHash !== 'string' || !SHA256_HEX.test(record.videoHash)) errors.push('Video SHA-256 kimliği geçersiz.');
  if (record.slotIndex !== 0 && record.slotIndex !== 1 && record.slotIndex !== 2 && record.slotIndex !== 3) errors.push('Kart yuvası geçersiz.');
  if (!record.crop || typeof record.crop !== 'object' || !isFiniteCrop(record.crop as ImageCrop)) errors.push('Kırpma bölgesi geçersiz.');
  if (!isPixelCrop(record.pixelCrop)) errors.push('Piksel kırpma bilgisi geçersiz.');
  if (typeof record.imageFile !== 'string' || !IMAGE_FILE_NAME.test(record.imageFile)) errors.push('Görüntü dosya adı geçersiz.');
  if (typeof record.imageSha256 !== 'string' || !SHA256_HEX.test(record.imageSha256)) errors.push('Görüntü SHA-256 özeti geçersiz.');
  if (typeof record.imageBytes !== 'number' || !Number.isSafeInteger(record.imageBytes) || record.imageBytes <= 0 || record.imageBytes > MAX_IMAGE_BYTES) {
    errors.push('Görüntü boyutu geçersiz.');
  }
  if (typeof record.sourceFrameSha256 !== 'string' || !SHA256_HEX.test(record.sourceFrameSha256)) errors.push('Kaynak kare SHA-256 özeti geçersiz.');
  if (typeof record.verifiedAt !== 'string' || !Number.isFinite(Date.parse(record.verifiedAt))) errors.push('Doğrulama zamanı geçersiz.');
  return errors;
}

/** JPEG files always start with FF D8 FF and end with FF D9. */
export function looksLikeJpeg(bytes: Uint8Array): boolean {
  if (bytes.length < 4) return false;
  return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff &&
    bytes[bytes.length - 2] === 0xff && bytes[bytes.length - 1] === 0xd9;
}
