import { describe, expect, it } from 'vitest';
import { replaySources } from '../sources';
import { validateReplayEvents, validateReplaySources } from '../validate';
import { importReplayEvents } from '../import';
import { summarizeLearningCoverage } from '../metrics';
import type { ReplayEvent } from '../types';
const sample: ReplayEvent = { id: 'm1-e1', sourceId: 'ian77-hog-26-long-gameplay', matchId: 'm1', timestampMs: 12500,
  type: 'card-play', player: 'blue', cardKey: 'hog-rider', elixirBefore: 8, annotation: 'human-verified' };
describe('replay learning foundation', () => {
  it('curated video source records are structurally valid', () => {
    expect(validateReplaySources(replaySources)).toEqual([]);
    expect(replaySources.length).toBeGreaterThanOrEqual(8);
  });
  it('requires card and elixir information for card-play events', () => {
    expect(validateReplayEvents([sample], new Set(replaySources.map(source => source.id)))).toEqual([]);
    expect(validateReplayEvents([{ ...sample, cardKey: undefined }], new Set([sample.sourceId]))).toContain('Kart oynama olayında cardKey gerekli: m1-e1');
  });
  it('imports valid reviewed JSON and rejects unknown source ids', () => {
    const known = new Set(replaySources.map(source => source.id));
    expect(importReplayEvents(JSON.stringify([sample]), known).events).toHaveLength(1);
    expect(importReplayEvents(JSON.stringify([{ ...sample, sourceId: 'missing' }]), known).errors.length).toBeGreaterThan(0);
  });
  it('counts only human-reviewed events', () => {
    const events = [sample, { ...sample, id: 'm1-e2', annotation: 'machine-proposed' as const }];
    const hog = summarizeLearningCoverage(replaySources, events).find(item => item.archetype === 'hog-2.6');
    expect(hog?.verifiedCardPlays).toBe(1);
    expect(hog?.distinctMatches).toBe(1);
  });
});
