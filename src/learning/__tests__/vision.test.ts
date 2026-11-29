import { describe, expect, it } from 'vitest';
import { appendHandObservation, createHandObservation, normalizeHandObservations } from '../hand-observations';
import { DEFAULT_VISION_REGIONS, rankCardMatches, visualFeatureDistance, type CardVisualSample } from '../vision';

const sample = (cardKey: string, feature: number[]): CardVisualSample => ({
  id: cardKey, cardKey, feature, region: { x: 0, y: 0, width: 1, height: 1 },
  sourceFrame: 'frame-000001.jpg', timestampMs: 0, createdAt: '2026-01-01T00:00:00.000Z'
});

describe('card visual matching', () => {
  it('keeps hand, arena and tower crops independently configurable', () => {
    expect(DEFAULT_VISION_REGIONS.hand).not.toEqual(DEFAULT_VISION_REGIONS.arena);
    expect(DEFAULT_VISION_REGIONS.arena).not.toEqual(DEFAULT_VISION_REGIONS.towers);
  });
  it('returns zero distance for identical feature vectors', () => {
    expect(visualFeatureDistance([0, 0.5, 1], [0, 0.5, 1])).toBe(0);
  });
  it('returns maximum normalized distance for opposite RGB vectors', () => {
    expect(visualFeatureDistance([0, 0, 0], [1, 1, 1])).toBe(1);
  });
  it('ranks the nearest labelled card first and keeps one result per card', () => {
    const matches = rankCardMatches([0, 0, 0], [
      sample('hog-rider', [0.2, 0.2, 0.2]),
      sample('knight', [0.8, 0.8, 0.8]),
      sample('hog-rider', [0.1, 0.1, 0.1])
    ]);
    expect(matches.map(match => match.cardKey)).toEqual(['hog-rider', 'knight']);
    expect(matches[0].similarity).toBe(90);
  });
  it('ignores malformed feature dimensions', () => {
    expect(rankCardMatches([0, 0], [sample('knight', [0])])).toEqual([]);
  });
});

describe('separate hand-presence observations', () => {
  const input = { sourceId: 'source-1', matchId: 'match-1', timestampMs: 12000, player: 'blue' as const, cardKey: 'hog-rider', fileName: 'frame-000002.jpg', observedAt: '2026-01-01T00:00:00.000Z' };
  it('records hand presence as a separate observation, not a replay event', () => {
    const observation = createHandObservation(input);
    expect(observation).toMatchObject({ kind: 'hand-presence', timestampMs: 12000, cardKey: 'hog-rider' });
    expect(observation).not.toHaveProperty('type', 'card-play');
  });
  it('deduplicates the same hand observation', () => {
    const observation = createHandObservation(input);
    expect(appendHandObservation(appendHandObservation([], observation), observation)).toHaveLength(1);
  });
  it('rejects invalid hand observation context', () => {
    expect(() => createHandObservation({ ...input, matchId: ' ' })).toThrow();
    expect(() => createHandObservation({ ...input, timestampMs: -1 })).toThrow();
  });
  it('loads only valid hand-presence records', () => {
    const observation = createHandObservation(input);
    expect(normalizeHandObservations([observation, null, { ...observation, kind: 'card-play' }])).toEqual([observation]);
  });
});
