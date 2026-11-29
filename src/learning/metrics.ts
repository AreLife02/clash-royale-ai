import type { Archetype, ReplayEvent, ReplaySource } from './types';
export type ArchetypeLearningSummary = {
  archetype: Archetype; sourceCount: number; verifiedCardPlays: number;
  distinctMatches: number; status: 'source-only' | 'needs-annotations' | 'has-reviewed-events';
};
export function summarizeLearningCoverage(sources: ReplaySource[], events: ReplayEvent[]): ArchetypeLearningSummary[] {
  const archetypes = [...new Set(sources.flatMap(source => source.archetypes))];
  return archetypes.map(archetype => {
    const sourceIds = new Set(sources.filter(source => source.archetypes.includes(archetype)).map(source => source.id));
    const matching = events.filter(event => sourceIds.has(event.sourceId));
    const verified = matching.filter(event => event.type === 'card-play' && event.annotation === 'human-verified');
    const matches = new Set(verified.map(event => event.matchId));
    return { archetype, sourceCount: sourceIds.size, verifiedCardPlays: verified.length, distinctMatches: matches.size,
      status: verified.length ? 'has-reviewed-events' : sourceIds.size ? 'needs-annotations' : 'source-only' };
  });
}
export function countReviewedCardPlays(events: ReplayEvent[]): number {
  return events.filter(event => event.type === 'card-play' && event.annotation === 'human-verified').length;
}
