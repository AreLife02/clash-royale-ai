import type { ReplayEvent, ReplaySource } from './types';

export type CardLabelCoverage = {
  cardKey: string;
  verifiedPlayCount: number;
  independentVideoCount: number;
  independentMatchCount: number;
};

export type ReplayDataReadiness = {
  verifiedCardPlayCount: number;
  proposedCardPlayCount: number;
  sourceVideoCount: number;
  labelledVideoCount: number;
  labelledMatchCount: number;
  cardCount: number;
  perCard: CardLabelCoverage[];
  eligibleForVideoHeldOutEvaluation: boolean;
  blockers: string[];
};

/**
 * Summarizes human-confirmed card-play metadata without pretending it is image training data.
 * A card is eligible for video-held-out evaluation only when it has labels in at least
 * two distinct source videos. Frames from one video must never cross the train/test split.
 */
export function assessReplayDataReadiness(
  sources: ReplaySource[],
  events: ReplayEvent[]
): ReplayDataReadiness {
  const sourceById = new Map(sources.map(source => [source.id, source]));
  const verifiedByCard = new Map<string, { count: number; videos: Set<string>; matches: Set<string> }>();
  const labelledVideos = new Set<string>();
  const labelledMatches = new Set<string>();
  let verifiedCardPlayCount = 0;
  let proposedCardPlayCount = 0;

  for (const event of events) {
    if (!event || event.type !== 'card-play' || !sourceById.has(event.sourceId) ||
        typeof event.cardKey !== 'string' || !event.cardKey.trim() ||
        !Number.isSafeInteger(event.timestampMs) || event.timestampMs < 0 ||
        typeof event.matchId !== 'string' || !event.matchId.trim()) continue;

    if (event.annotation === 'machine-proposed') {
      proposedCardPlayCount += 1;
      continue;
    }
    if (event.annotation !== 'human-verified') continue;

    const source = sourceById.get(event.sourceId)!;
    if (!source.videoId) continue;
    verifiedCardPlayCount += 1;
    labelledVideos.add(source.videoId);
    const matchIdentity = JSON.stringify([source.videoId, event.matchId.trim()]);
    labelledMatches.add(matchIdentity);
    const coverage = verifiedByCard.get(event.cardKey) ?? {
      count: 0,
      videos: new Set<string>(),
      matches: new Set<string>()
    };
    coverage.count += 1;
    coverage.videos.add(source.videoId);
    coverage.matches.add(matchIdentity);
    verifiedByCard.set(event.cardKey, coverage);
  }

  const perCard = [...verifiedByCard.entries()]
    .map(([cardKey, coverage]) => ({
      cardKey,
      verifiedPlayCount: coverage.count,
      independentVideoCount: coverage.videos.size,
      independentMatchCount: coverage.matches.size
    }))
    .sort((left, right) => left.cardKey.localeCompare(right.cardKey));

  const blockers: string[] = [];
  if (labelledVideos.size < 2) blockers.push('Video bazlı bağımsız değerlendirme için en az iki farklı maç videosunda insan onaylı etiket gerekli.');
  if (perCard.length === 0) blockers.push('Henüz bilinen bir kaynağa bağlı insan onaylı kart oynama etiketi yok.');
  for (const card of perCard) {
    if (card.independentVideoCount < 2) {
      blockers.push(`${card.cardKey}: kart etiketi en az iki farklı videoda bulunmalı; mevcut: ${card.independentVideoCount}.`);
    }
  }

  return {
    verifiedCardPlayCount,
    proposedCardPlayCount,
    sourceVideoCount: new Set(sources.map(source => source.videoId)).size,
    labelledVideoCount: labelledVideos.size,
    labelledMatchCount: labelledMatches.size,
    cardCount: perCard.length,
    perCard,
    eligibleForVideoHeldOutEvaluation: blockers.length === 0,
    blockers
  };
}
