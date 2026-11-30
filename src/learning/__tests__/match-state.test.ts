import { describe, expect, it } from 'vitest';
import { reconstructReplaySnapshot } from '../match-state';
import type { ReplayEvent } from '../types';

const base: ReplayEvent = {
  id: 'play', sourceId: 'source', matchId: 'm1', timestampMs: 1000,
  type: 'card-play', player: 'blue', cardKey: 'knight', elixirBefore: 5,
  annotation: 'human-verified'
};

describe('replay state reconstruction', () => {
  it('uses only verified events up to the requested timestamp', () => {
    const later = { ...base, id: 'later', timestampMs: 3000, cardKey: 'hog-rider' };
    const proposed = { ...base, id: 'proposal', timestampMs: 1500, annotation: 'machine-proposed' as const, cardKey: 'fireball' };
    const snapshot = reconstructReplaySnapshot([base, proposed, later], 'm1', 2000);
    expect(snapshot.blue.knownPlayedCards).toEqual(['knight']);
    expect(snapshot.blue.lastKnownElixir).toBe(5);
    expect(snapshot.unknowns.length).toBeGreaterThan(0);
  });

  it('does not invent current elixir or hand information', () => {
    const snapshot = reconstructReplaySnapshot([], 'm1', 5000);
    expect(snapshot.blue.lastKnownElixir).toBeNull();
    expect(snapshot.blue.knownPlayedCards).toEqual([]);
    expect(snapshot.unknowns.length).toBeGreaterThan(0);
  });
});
