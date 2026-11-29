import type { ReplayEvent } from './types';

export type ReviewFrameKeyInput = {
  videoId: string;
  sourceId: string;
  matchId: string;
  player: 'blue' | 'red';
  timestampMs: number;
  fileName: string;
};

export function createReviewFrameKey(input: ReviewFrameKeyInput): string {
  return JSON.stringify([
    input.videoId, input.sourceId, input.matchId.trim(),
    input.player, input.timestampMs, input.fileName
  ]);
}

export type VerifiedCardPlayInput = { sourceId: string; matchId: string; timestampMs: number; player: 'blue' | 'red'; cardKey: string; elixirBefore: number };
export function replayEventDeduplicationKey(event: ReplayEvent): string { return [event.sourceId, event.matchId, event.timestampMs, event.type, event.player, event.cardKey ?? '', event.target ?? '', event.amount ?? '', event.phase ?? '', event.result ?? '', event.lane ?? ''].join('|'); }
export function hasDuplicateReplayEvent(events: ReplayEvent[], candidate: ReplayEvent): boolean { const key = replayEventDeduplicationKey(candidate); return events.some(event => event.id === candidate.id || replayEventDeduplicationKey(event) === key); }
export function createVerifiedCardPlayEvent(input: VerifiedCardPlayInput): ReplayEvent {
  if (!input.sourceId.trim() || !input.matchId.trim()) throw new Error('Video kaynağı ve maç kimliği gerekli.');
  if (!Number.isInteger(input.timestampMs) || input.timestampMs < 0) throw new Error('Video zaman damgası geçersiz.');
  if (!input.cardKey.trim()) throw new Error('Kart seçilmedi.');
  if (!Number.isFinite(input.elixirBefore) || input.elixirBefore < 0 || input.elixirBefore > 10) throw new Error('İksir değeri 0 ile 10 arasında olmalı.');
  const fingerprint = [input.sourceId, input.matchId, input.timestampMs, input.player, input.cardKey].join('|');
  return { id: `vision-${encodeURIComponent(fingerprint)}`, sourceId: input.sourceId, matchId: input.matchId.trim(), timestampMs: input.timestampMs, type: 'card-play', player: input.player, cardKey: input.cardKey, elixirBefore: input.elixirBefore, annotation: 'human-verified' };
}
export function appendVerifiedReplayEvent(events: ReplayEvent[], candidate: ReplayEvent): ReplayEvent[] {
  if (candidate.annotation !== 'human-verified' || candidate.type !== 'card-play' || hasDuplicateReplayEvent(events, candidate)) return events;
  return [...events, candidate].sort((a, b) => a.timestampMs - b.timestampMs);
}
