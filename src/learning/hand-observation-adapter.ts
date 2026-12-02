import type { CropRegion, CardVisualSample } from './vision';
import { FRAME_FILE_NAME, FRAME_SESSION_ID } from './dataset-schema';
import { SHA256_HEX } from './sha256';

/** Explicit provenance marker; machine suggestions can never be promoted by this module. */
export type HandObservationVerification = 'human-verified-hand-presence' | 'machine-proposed';

/**
 * The enriched shape used by new observations. The optional fields in the input
 * type are intentional: old PR #13 records are accepted for inspection but are
 * rejected from image training when provenance is incomplete.
 */
export type HandObservation = {
  id: string;
  sourceId: string;
  matchId: string;
  timestampMs: number;
  player: 'blue' | 'red';
  cardKey: string;
  fileName: string;
  observedAt: string;
  kind: 'hand-presence';
  verification?: HandObservationVerification;
  videoHash?: string;
  sessionId?: string;
  slotIndex?: 0 | 1 | 2 | 3;
  crop?: CropRegion;
};

export type VerifiedHandObservationInput = Omit<HandObservation, 'id' | 'kind' | 'verification' | 'videoHash' | 'sessionId' | 'slotIndex' | 'crop'> & {
  verification?: 'human-verified-hand-presence';
  feature?: number[];
  videoHash: string;
  sessionId: string;
  slotIndex: 0 | 1 | 2 | 3;
  crop: CropRegion;
};

export type HandObservationRejectionReason =
  | 'not-hand-presence'
  | 'machine-proposed'
  | 'missing-human-verification'
  | 'missing-video-identity'
  | 'missing-session-id'
  | 'missing-slot-index'
  | 'missing-crop'
  | 'invalid-source'
  | 'invalid-match'
  | 'invalid-frame'
  | 'invalid-timestamp'
  | 'invalid-player'
  | 'invalid-card'
  | 'duplicate-observation'
  | 'conflicting-card-label';

export type HandObservationConversion = {
  sample?: CardVisualSample;
  reason?: HandObservationRejectionReason;
  detail?: string;
};

function validCrop(crop: unknown): crop is CropRegion {
  if (!crop || typeof crop !== 'object') return false;
  const candidate = crop as CropRegion;
  return [candidate.x, candidate.y, candidate.width, candidate.height].every(Number.isFinite) &&
    candidate.x >= 0 && candidate.y >= 0 && candidate.width > 0 && candidate.height > 0 &&
    candidate.x + candidate.width <= 1 + 1e-9 && candidate.y + candidate.height <= 1 + 1e-9;
}

function reject(reason: HandObservationRejectionReason, detail?: string): HandObservationConversion {
  return { reason, ...(detail ? { detail } : {}) };
}

/**
 * Converts only a complete, explicitly human-verified HandObservation. No field
 * is inferred: legacy records missing videoHash/session/slot/crop are rejected.
 */
export function handObservationToCardVisualSample(
  value: unknown,
  feature: number[] = []
): HandObservationConversion {
  if (!value || typeof value !== 'object') return reject('not-hand-presence');
  const observation = value as Partial<HandObservation>;
  if (observation.kind !== 'hand-presence') return reject('not-hand-presence');
  if (observation.verification === 'machine-proposed') return reject('machine-proposed');
  if (observation.verification !== 'human-verified-hand-presence') return reject('missing-human-verification');
  if (typeof observation.sourceId !== 'string' || !observation.sourceId.trim()) return reject('invalid-source');
  if (typeof observation.matchId !== 'string' || !observation.matchId.trim()) return reject('invalid-match');
  if (!Number.isSafeInteger(observation.timestampMs) || observation.timestampMs! < 0) return reject('invalid-timestamp');
  if (typeof observation.observedAt !== 'string' || !Number.isFinite(Date.parse(observation.observedAt))) return reject('invalid-timestamp');
  if (observation.player !== 'blue' && observation.player !== 'red') return reject('invalid-player');
  if (typeof observation.cardKey !== 'string' || !observation.cardKey.trim()) return reject('invalid-card');
  if (typeof observation.fileName !== 'string' || !FRAME_FILE_NAME.test(observation.fileName)) return reject('invalid-frame');
  if (typeof observation.videoHash !== 'string' || !SHA256_HEX.test(observation.videoHash)) return reject('missing-video-identity');
  if (typeof observation.sessionId !== 'string' || !FRAME_SESSION_ID.test(observation.sessionId)) return reject('missing-session-id');
  if (observation.slotIndex !== 0 && observation.slotIndex !== 1 && observation.slotIndex !== 2 && observation.slotIndex !== 3) return reject('missing-slot-index');
  if (!validCrop(observation.crop)) return reject('missing-crop');
  if (!Array.isArray(feature) || !feature.every(part => typeof part === 'number' && Number.isFinite(part))) return reject('missing-crop');
  const timestampMs = observation.timestampMs as number;
  const videoHash = observation.videoHash as string;
  const sessionId = observation.sessionId as string;
  const slotIndex = observation.slotIndex as 0 | 1 | 2 | 3;
  const crop = observation.crop as CropRegion;
  const observedAt = observation.observedAt as string;
  const cropKey = encodeURIComponent(JSON.stringify([crop.x, crop.y, crop.width, crop.height]));

  const id = typeof observation.id === 'string' && observation.id.trim()
    ? `sample-${observation.id}-${cropKey}`
    : `sample-${videoHash}-${sessionId}-${observation.fileName}-${slotIndex}-${timestampMs}-${cropKey}`;
  return {
    sample: {
      id,
      cardKey: observation.cardKey.trim(),
      feature: feature.slice(),
      region: { ...crop },
      regionType: 'hand',
      slotIndex,
      sourceFrame: observation.fileName,
      timestampMs,
      createdAt: observedAt,
      verification: 'human-verified-hand-presence',
      videoHash,
      sessionId,
      sourceId: observation.sourceId.trim(),
      matchId: observation.matchId.trim(),
      player: observation.player
    }
  };
}

/** New records must be complete at creation time; the old PR #13 shape cannot use this constructor. */
export function createVerifiedHandObservation(input: VerifiedHandObservationInput): HandObservation {
  const observation: HandObservation = {
    ...input,
    id: '',
    kind: 'hand-presence',
    verification: 'human-verified-hand-presence'
  };
  const converted = handObservationToCardVisualSample(observation, input.feature ?? []);
  if (!converted.sample) throw new Error(`Eksik veya geçersiz insan doğrulamalı el gözlemi: ${converted.reason}`);
  const fingerprint = [input.sourceId.trim(), input.matchId.trim(), input.timestampMs, input.player, input.cardKey.trim(), input.videoHash, input.sessionId, input.slotIndex, input.crop.x, input.crop.y, input.crop.width, input.crop.height].join('|');
  return { ...observation, id: `hand-${encodeURIComponent(fingerprint)}` };
}

export type HandObservationDatasetInput = { observation: unknown; feature?: number[] };
export type HandObservationDatasetReport = { samples: CardVisualSample[]; rejected: Array<{ id: string; reason: HandObservationRejectionReason; detail?: string }> };

/** Batch adapter used before JPEG extraction; all rejected legacy/machine records are reported. */
export function convertHandObservationsToSamples(input: HandObservationDatasetInput[]): HandObservationDatasetReport {
  const samples: CardVisualSample[] = [];
  const rejected: HandObservationDatasetReport['rejected'] = [];
  const identities = new Map<string, string>();
  for (const item of input) {
    const observation = item.observation as Partial<HandObservation>;
    const result = handObservationToCardVisualSample(item.observation, item.feature ?? []);
    if (!result.sample) {
      rejected.push({ id: typeof observation?.id === 'string' ? observation.id : '', reason: result.reason ?? 'not-hand-presence', ...(result.detail ? { detail: result.detail } : {}) });
      continue;
    }
    const sample = result.sample;
    const identity = JSON.stringify([sample.videoHash, sample.sessionId, sample.sourceFrame, sample.timestampMs, sample.slotIndex]);
    const previous = identities.get(identity);
    if (previous !== undefined) {
      rejected.push({ id: sample.id, reason: previous === sample.cardKey ? 'duplicate-observation' : 'conflicting-card-label', detail: previous === sample.cardKey ? 'duplicate' : `${previous} / ${sample.cardKey}` });
      continue;
    }
    identities.set(identity, sample.cardKey);
    samples.push(sample);
  }
  return { samples, rejected };
}
