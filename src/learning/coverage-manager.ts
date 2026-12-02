import type { Card } from '../engine/types';
import type { DatasetImageRecord } from './dataset-schema';
import type { ReplaySource } from './types';

export const DEFAULT_CARD_TARGET = 35;
export const DEFAULT_MIN_VIDEOS = 2;
export const DEFAULT_MIN_MATCHES = 2;

export type CardCoverageStatus = 'missing' | 'insufficient' | 'sufficient';
export type CardCoverageTarget = { images: number; videos: number; matches: number };
export type CardCoverageRow = CardCoverageTarget & {
  cardKey: string;
  name: string;
  totalImages: number;
  approvedSamples: number;
  videoCount: number;
  matchCount: number;
  playerCount: number;
  deckCount: number;
  missingImages: number;
  priority: number;
  status: CardCoverageStatus;
};
export type SimilarImageGroup = { kind: 'exact-image' | 'same-frame-slot'; key: string; recordIds: string[] };
export type DatasetCoverageReport = {
  cards: CardCoverageRow[];
  missingCards: CardCoverageRow[];
  priorityCards: CardCoverageRow[];
  sufficientCards: number;
  totalCards: number;
  totalImages: number;
  approvedSamples: number;
  diversity: { videos: number; matches: number; players: number; decks: number };
  duplicateGroups: SimilarImageGroup[];
  ready: boolean;
  blockers: string[];
};

type CardLike = Pick<Card, 'key' | 'name' | 'special'>;
export type CoverageOptions = {
  targets?: Partial<Record<string, Partial<CardCoverageTarget>>>;
  defaultTarget?: Partial<CardCoverageTarget>;
  minPriorityMissingImages?: number;
};

function targetFor(cardKey: string, options: CoverageOptions): CardCoverageTarget {
  const base = { images: options.defaultTarget?.images ?? DEFAULT_CARD_TARGET, videos: options.defaultTarget?.videos ?? DEFAULT_MIN_VIDEOS, matches: options.defaultTarget?.matches ?? DEFAULT_MIN_MATCHES };
  return { ...base, ...(options.targets?.[cardKey] ?? {}) };
}

/**
 * Builds an actionable coverage matrix from the complete catalog. Dataset records
 * are human-verified by contract; no predicted label is counted as coverage.
 */
export function assessDatasetCoverage(
  records: DatasetImageRecord[],
  cards: readonly CardLike[],
  sources: readonly ReplaySource[] = [],
  options: CoverageOptions = {}
): DatasetCoverageReport {
  const sourceById = new Map(sources.map(source => [source.id, source]));
  const labelableCards = cards.filter(card => !card.special);
  const grouped = new Map<string, DatasetImageRecord[]>();
  for (const record of records) {
    const list = grouped.get(record.cardKey) ?? [];
    list.push(record);
    grouped.set(record.cardKey, list);
  }
  const rows = labelableCards.map(card => {
    const items = grouped.get(card.key) ?? [];
    const uniqueItems = [...new Map(items.map(item => [item.imageSha256, item])).values()];
    const videos = new Set(uniqueItems.map(item => item.videoHash));
    const matches = new Set(uniqueItems.map(item => `${item.videoHash}:${item.matchId}`));
    const players = new Set<string>();
    const decks = new Set<string>();
    for (const item of uniqueItems) {
      const source = sourceById.get(item.sourceId);
      for (const player of source?.players ?? []) players.add(player.trim().toLowerCase());
      for (const archetype of source?.archetypes ?? []) decks.add(archetype);
    }
    const target = targetFor(card.key, options);
    const missingImages = Math.max(0, target.images - uniqueItems.length);
    const sufficient = uniqueItems.length >= target.images && videos.size >= target.videos && matches.size >= target.matches;
    const status: CardCoverageStatus = items.length === 0 ? 'missing' : sufficient ? 'sufficient' : 'insufficient';
    const priority = (status === 'missing' ? 100000 : status === 'insufficient' ? 10000 : 0) + missingImages * 10 + Math.max(0, target.videos - videos.size) * 3 + Math.max(0, target.matches - matches.size);
    return { cardKey: card.key, name: card.name, ...target, totalImages: uniqueItems.length, approvedSamples: uniqueItems.filter(item => item.annotation === 'human-verified').length, videoCount: videos.size, matchCount: matches.size, playerCount: players.size, deckCount: decks.size, missingImages, priority, status };
  }).sort((a, b) => b.priority - a.priority || a.name.localeCompare(b.name));

  const uniqueRecords = [...new Map(records.map(record => [record.imageSha256, record])).values()];
  const allVideos = new Set(uniqueRecords.map(record => record.videoHash));
  const allMatches = new Set(uniqueRecords.map(record => `${record.videoHash}:${record.matchId}`));
  const allPlayers = new Set<string>();
  const allDecks = new Set<string>();
  for (const record of uniqueRecords) {
    const source = sourceById.get(record.sourceId);
    for (const player of source?.players ?? []) allPlayers.add(player.trim().toLowerCase());
    for (const archetype of source?.archetypes ?? []) allDecks.add(archetype);
  }
  const duplicateGroups: SimilarImageGroup[] = [];
  const byExact = new Map<string, string[]>();
  const byFrameSlot = new Map<string, string[]>();
  for (const record of records) {
    const exact = byExact.get(record.imageSha256) ?? [];
    exact.push(record.id); byExact.set(record.imageSha256, exact);
    const frameSlot = `${record.videoHash}:${record.sessionId}:${record.frameFileName}:${record.slotIndex}`;
    const similar = byFrameSlot.get(frameSlot) ?? [];
    similar.push(record.id); byFrameSlot.set(frameSlot, similar);
  }
  for (const [key, ids] of byExact) if (ids.length > 1) duplicateGroups.push({ kind: 'exact-image', key, recordIds: ids.sort() });
  for (const [key, ids] of byFrameSlot) if (ids.length > 1) duplicateGroups.push({ kind: 'same-frame-slot', key, recordIds: ids.sort() });

  const blockers: string[] = [];
  if (!records.length) blockers.push('Kapsam raporu için en az bir insan doğrulamalı görüntü gerekli.');
  if (rows.some(row => row.status !== 'sufficient')) blockers.push(`${rows.filter(row => row.status !== 'sufficient').length} kartın hedef kapsamı eksik.`);
  if (allVideos.size < 2) blockers.push('Çeşitlilik için en az iki farklı video gerekli.');
  return {
    cards: rows,
    missingCards: rows.filter(row => row.status !== 'sufficient'),
    priorityCards: rows.filter(row => row.status !== 'sufficient').slice(0, 12),
    sufficientCards: rows.filter(row => row.status === 'sufficient').length,
    totalCards: rows.length,
    totalImages: uniqueRecords.length,
    approvedSamples: uniqueRecords.filter(record => record.annotation === 'human-verified').length,
    diversity: { videos: allVideos.size, matches: allMatches.size, players: allPlayers.size, decks: allDecks.size },
    duplicateGroups,
    ready: blockers.length === 0,
    blockers
  };
}
