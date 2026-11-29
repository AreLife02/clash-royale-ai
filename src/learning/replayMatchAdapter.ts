import type { MatchObservation } from '../engine/matchStateTypes';
import type { ReplayExample } from './types';

/** Converts manually verified replay decisions into timestamped match observations. */
export function replayExamplesToMatchObservations(examples: readonly ReplayExample[]): MatchObservation[] {
  let previousOpponentHistory: string[] = [];
  return [...examples]
    .sort((a, b) => a.timestampSeconds - b.timestampSeconds
      || a.createdAt.localeCompare(b.createdAt)
      || a.id.localeCompare(b.id))
    .map(example => {
      // The replay form stores the full known history at each frame. Emit only its new suffix.
      const history = example.observation.opponentPlayedCards ?? [];
      let commonPrefix = 0;
      while (
        commonPrefix < previousOpponentHistory.length
        && commonPrefix < history.length
        && previousOpponentHistory[commonPrefix] === history[commonPrefix]
      ) commonPrefix += 1;
      const newlyObservedPlays = history.slice(commonPrefix);
      if (history.length >= previousOpponentHistory.length) previousOpponentHistory = [...history];

      return {
        id: 'replay-' + example.id,
        observedAt: example.createdAt,
        timestampSeconds: example.timestampSeconds,
        source: 'manual' as const,
        confidence: 1,
        ownElixir: example.observation.ownElixir,
        opponentElixir: example.observation.opponentElixir,
        ownHand: [...example.observation.ownHand],
        opponentKnownCards: [...example.observation.opponentCards],
        ...(newlyObservedPlays.length ? { opponentPlayedCards: newlyObservedPlays } : {}),
        ownPlayedCards: [example.action.cardKey],
        phase: example.observation.phase
      };
    });
}
