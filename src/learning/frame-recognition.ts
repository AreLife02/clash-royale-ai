import {
  classifyCard,
  DEFAULT_CLASSIFIER_THRESHOLDS,
  type CardClassification,
  type CardClassificationReason,
  type CardClassificationStatus,
  type CardClassifierThresholds
} from './card-classifier';
import { evaluateCardClassifier, type CardEvaluationReport, type GroupedCardSample } from './card-evaluation';
import { matchesHandSlotSample, splitHandRegionIntoSlots, type HandSlotIndex } from './hand-slots';
import type { CardVisualSample, CropRegion } from './vision';

export type SlotClassification = { slotIndex: HandSlotIndex; classification: CardClassification };

export type FrameGuess = {
  cardKey: string;
  status: Exclude<CardClassificationStatus, 'unknown'>;
  source: HandSlotIndex | 'whole-hand';
  /** Visual distance (0–1); not a probability. */
  distance: number;
};

export const STATUS_LABELS: Record<CardClassificationStatus, string> = {
  confident: 'Güvenli eşleşme',
  uncertain: 'Belirsiz',
  unknown: 'Bilinmiyor'
};

export const REASON_LABELS: Record<CardClassificationReason, string> = {
  ok: 'En yakın örnek yakın ve ikinci karttan belirgin ayrışıyor',
  'no-reference-samples': 'Bu yuva için etiketli örnek yok',
  'invalid-feature': 'Görüntü özelliği okunamadı',
  'too-far': 'Hiçbir etiketli örneğe yeterince yakın değil',
  far: 'En yakın örnek uzak',
  ambiguous: 'İki kart birbirine çok yakın',
  'single-reference-class': 'Referansta yalnızca tek kart var; ayrım yapılamaz'
};

const STATUS_RANK: Record<CardClassificationStatus, number> = { confident: 0, uncertain: 1, unknown: 2 };

/**
 * Best machine guess for a frame: confident answers first, then uncertain ones, nearest first.
 * "unknown" results never yield a card. A guess is a review cue only, never a label.
 */
export function pickFrameGuess(
  slots: SlotClassification[],
  wholeHand?: CardClassification
): FrameGuess | undefined {
  const candidates: FrameGuess[] = [];
  const add = (source: FrameGuess['source'], result: CardClassification | undefined) => {
    if (!result || result.status === 'unknown' || result.cardKey === undefined || result.distance === undefined) return;
    candidates.push({ cardKey: result.cardKey, status: result.status, source, distance: result.distance });
  };
  for (const slot of slots) add(slot.slotIndex, slot.classification);
  add('whole-hand', wholeHand);
  candidates.sort((a, b) =>
    STATUS_RANK[a.status] - STATUS_RANK[b.status] ||
    a.distance - b.distance ||
    String(a.source).localeCompare(String(b.source)));
  return candidates[0];
}

/** Only a confident guess may be pre-selected in the review form; everything else needs a human choice. */
export function preselectedCardKey(guess: FrameGuess | undefined): string | undefined {
  return guess?.status === 'confident' ? guess.cardKey : undefined;
}

export function classifySlotFeature(
  slotIndex: HandSlotIndex,
  feature: number[],
  allSamples: CardVisualSample[],
  slotRegion: CropRegion,
  thresholds: CardClassifierThresholds = DEFAULT_CLASSIFIER_THRESHOLDS
): SlotClassification {
  const references = allSamples.filter(sample =>
    (!sample.regionType || sample.regionType === 'hand') && matchesHandSlotSample(sample, slotIndex, slotRegion));
  return { slotIndex, classification: classifyCard(feature, references, thresholds) };
}

export type SlotEvaluation = {
  slotIndex: HandSlotIndex;
  slotSampleCount: number;
  /** Slot samples without a video identity; they cannot be held out and are excluded. */
  ungroupedSamples: number;
  report: CardEvaluationReport;
};

/**
 * Evaluates each hand slot separately, mirroring how classification uses only same-slot samples.
 * Legacy whole-hand samples and samples without a group identity are never evaluated.
 */
export function evaluateHandSlots(
  samples: CardVisualSample[],
  handRegion: CropRegion,
  thresholds: CardClassifierThresholds = DEFAULT_CLASSIFIER_THRESHOLDS
): SlotEvaluation[] {
  return splitHandRegionIntoSlots(handRegion).map(({ slotIndex, region }) => {
    const slotSamples = samples.filter(sample =>
      (!sample.regionType || sample.regionType === 'hand') && matchesHandSlotSample(sample, slotIndex, region));
    const grouped: GroupedCardSample[] = [];
    for (const sample of slotSamples) {
      if (typeof sample.groupId === 'string' && sample.groupId.trim()) grouped.push({ groupId: sample.groupId, sample });
    }
    return {
      slotIndex,
      slotSampleCount: slotSamples.length,
      ungroupedSamples: slotSamples.length - grouped.length,
      report: evaluateCardClassifier(grouped, thresholds)
    };
  });
}

/** Raw nearest-neighbour rankings are review hints only when the abstaining classifier returned a card. */
export function reviewSuggestionMatches<T extends { cardKey: string }>(
  matches: T[],
  classification: CardClassification | undefined
): T[] {
  return classification && classification.status !== 'unknown' && classification.cardKey
    ? matches
    : [];
}

/** Machine provenance must never be reconstructed from raw nearest-neighbour rankings. */
export function machineSuggestedCardKey(guess: FrameGuess | undefined): string | undefined {
  return guess?.cardKey;
}
