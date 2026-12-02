import { createUnknownLiveGameState, type Confidence, type LiveGameState } from '../engine/live-state';
import {
  DEFAULT_VISION_REGIONS, extractCardFeature, rankCardMatches,
  type CardVisualSample, type CropRegion
} from './vision';
import { matchesHandSlotSample, splitHandRegionIntoSlots } from './hand-slots';

export type LiveFrameInput = {
  dataUrl: string;
  capturedAtMs: number;
  matchId?: string | null;
  elapsedMs?: number | null;
};

export type LivePerceptionOptions = {
  regions?: { hand: CropRegion };
  samples?: CardVisualSample[];
  /** Similarity is a visual score, not a calibrated probability. */
  minimumSimilarity?: number;
  extractFeature?: (dataUrl: string, region: CropRegion) => Promise<number[]>;
};

const DEFAULT_MINIMUM_SIMILARITY = 70;

function confidence(score: number, status: Confidence['status']): Confidence {
  return { score: Math.max(0, Math.min(1, score / 100)), source: 'vision', status };
}

/**
 * Converts one replay frame into the common live state shape.
 * This is a conservative RGB baseline: only hand slots with a sufficiently close
 * human-labelled sample receive a card key. It does not infer elixir, towers or units.
 */
export async function observeLiveFrame(
  input: LiveFrameInput,
  options: LivePerceptionOptions = {}
): Promise<LiveGameState> {
  if (!input.dataUrl.trim()) throw new Error('Kare görüntüsü boş olamaz.');
  if (!Number.isSafeInteger(input.capturedAtMs) || input.capturedAtMs < 0) {
    throw new Error('capturedAtMs sıfır veya pozitif güvenli bir tam sayı olmalı.');
  }
  const state = createUnknownLiveGameState(input.matchId ?? null, input.capturedAtMs);
  state.elapsedMs = input.elapsedMs ?? null;
  const region = options.regions?.hand ?? DEFAULT_VISION_REGIONS.hand;
  const samples = options.samples ?? [];
  const minimumSimilarity = options.minimumSimilarity ?? DEFAULT_MINIMUM_SIMILARITY;
  if (!Number.isFinite(minimumSimilarity) || minimumSimilarity < 0 || minimumSimilarity > 100) {
    throw new Error('minimumSimilarity 0 ile 100 arasında olmalı.');
  }
  const slots = splitHandRegionIntoSlots(region);
  if (slots.length !== 4) {
    state.unknowns.push('Kart eli bölgesi dört yuvaya ayrıştırılamadı.');
    return state;
  }

  const extract = options.extractFeature ?? extractCardFeature;
  let unknownSlots = 0;
  for (const slot of slots) {
    const handSlot = state.self.hand[slot.slotIndex];
    try {
      const feature = await extract(input.dataUrl, slot.region);
      const slotSamples = samples.filter(sample =>
        (!sample.regionType || sample.regionType === 'hand') &&
        matchesHandSlotSample(sample, slot.slotIndex, slot.region)
      );
      const match = rankCardMatches(feature, slotSamples, 1)[0];
      if (!match || match.similarity < minimumSimilarity) {
        unknownSlots += 1;
        handSlot.confidence = confidence(match?.similarity ?? 0, 'unknown');
        handSlot.observedAtMs = input.capturedAtMs;
        continue;
      }
      handSlot.cardKey = match.cardKey;
      handSlot.confidence = confidence(match.similarity, 'inferred');
      handSlot.observedAtMs = input.capturedAtMs;
    } catch {
      unknownSlots += 1;
      handSlot.confidence = confidence(0, 'unknown');
      handSlot.observedAtMs = input.capturedAtMs;
    }
  }

  if (unknownSlots > 0) state.unknowns.push(`${unknownSlots} el kartı yuvası güvenilir biçimde tanınamadı.`);
  state.unknowns.push('İksir görüntüden okunmadı; değer bilinmiyor.');
  state.unknowns.push('Kule canları görüntüden okunmadı; değerler bilinmiyor.');
  state.unknowns.push('Arena birlikleri ve konumları henüz algılanmadı.');
  return state;
}
