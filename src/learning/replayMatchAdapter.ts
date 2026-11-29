import type { MatchObservation } from '../engine/matchStateTypes';
import type { ReplayExample } from './types';

/**
 * Turns manually verified replay decisions into timestamped match observations.
 * Callers should scope examples to one video/match before building a snapshot.
 */
export function replayExamplesToMatchObservations(
  examples: readonly ReplayExample[]
): MatchObservation[] {
  return [...examples]
    .sort((a, b) => a.timestampSeconds - b.timestampSeconds
      || a.createdAt.localeCompare(b.createdAt)
      || a.id.localeCompare(b.id))
    .map(example => ({
      id: `replay-${example.id}`,
      observedAt: example.createdAt,
      timestampSeconds: example.timestampSeconds,
      source: 'manual' as const,
      confidence: 1,
      ownElixir: example.observation.ownElixir,
      opponentElixir: example.observation.opponentElixir,
      ownHand: [...example.observation.ownHand],
      opponentKnownCards: [...example.observation.opponentCards],
      ownPlayedCards: [example.action.cardKey],
      phase: example.observation.phase
    }));
}
