import { describe, expect, it } from 'vitest';
import { assessDatasetCoverage } from '../coverage-manager';
import type { DatasetImageRecord } from '../dataset-schema';
import type { ReplaySource } from '../types';

const videoA = 'a'.repeat(64);
const videoB = 'b'.repeat(64);
function record(overrides: Partial<DatasetImageRecord> = {}): DatasetImageRecord {
  const id = overrides.id ?? '1'.repeat(32);
  return {
    schemaVersion: 2, id, cardKey: 'knight', annotation: 'human-verified', verification: 'human-verified-hand-presence',
    sourceId: 'source-a', matchId: 'match-1', player: 'blue', timestampMs: 1000, frameFileName: 'frame-000001.jpg',
    sessionId: '1', videoHash: videoA, slotIndex: 0, crop: { x: 0, y: 0, width: .1, height: .1 },
    pixelCrop: { x: 0, y: 0, width: 10, height: 10, imageWidth: 100, imageHeight: 100 }, imageFile: `images/${id}.jpg`,
    imageSha256: 'd'.repeat(64), imageBytes: 100, sourceFrameSha256: 'e'.repeat(64), verifiedAt: '2026-11-30T00:00:00Z', ...overrides
  };
}
const cards = [
  { key: 'knight', name: 'Knight', special: false },
  { key: 'archers', name: 'Archers', special: false },
];
const sources: ReplaySource[] = [
  { id: 'source-a', title: 'A', url: 'https://example.com/a', videoId: 'a', channel: 'A', kind: 'professional-match', players: ['Player A'], archetypes: ['hog-2.6'], publishedAt: '2026-01-01', language: 'en', quality: 'official', notes: '' },
  { id: 'source-b', title: 'B', url: 'https://example.com/b', videoId: 'b', channel: 'B', kind: 'professional-match', players: ['Player B'], archetypes: ['log-bait'], publishedAt: '2026-01-01', language: 'en', quality: 'official', notes: '' },
];

describe('dataset coverage manager', () => {
  it('includes every catalog card and calculates target deficits', () => {
    const report = assessDatasetCoverage([record()], cards, sources, { defaultTarget: { images: 2, videos: 1, matches: 1 } });
    expect(report.totalCards).toBe(2);
    expect(report.cards.find(card => card.cardKey === 'knight')).toMatchObject({ totalImages: 1, approvedSamples: 1, missingImages: 1, status: 'insufficient' });
    expect(report.cards.find(card => card.cardKey === 'archers')).toMatchObject({ totalImages: 0, status: 'missing' });
    expect(report.missingCards.map(card => card.cardKey)).toEqual(['archers', 'knight']);
  });
  it('tracks video, match, player and archetype diversity', () => {
    const report = assessDatasetCoverage([
      record({ id: '1'.repeat(32), imageSha256: '1'.repeat(64) }),
      record({ id: '2'.repeat(32), imageSha256: '2'.repeat(64), videoHash: videoB, sessionId: '2', sourceId: 'source-b', matchId: 'match-2', timestampMs: 2000 }),
    ], cards, sources, { defaultTarget: { images: 1, videos: 2, matches: 2 } });
    expect(report.diversity).toEqual({ videos: 2, matches: 2, players: 2, decks: 2 });
    expect(report.cards[1]).toMatchObject({ videoCount: 2, matchCount: 2, playerCount: 2, deckCount: 2, status: 'sufficient' });
  });
  it('reports exact and same frame-slot duplicate signals without deleting records', () => {
    const report = assessDatasetCoverage([
      record({ id: '1'.repeat(32) }),
      record({ id: '2'.repeat(32), timestampMs: 2000, imageSha256: 'f'.repeat(64) }),
      record({ id: '3'.repeat(32), timestampMs: 3000, imageSha256: 'f'.repeat(64) }),
    ], cards, sources, { defaultTarget: { images: 1, videos: 1, matches: 1 } });
    expect(report.totalImages).toBe(2);
    expect(report.duplicateGroups.some(group => group.kind === 'same-frame-slot')).toBe(true);
    expect(report.duplicateGroups.some(group => group.kind === 'exact-image')).toBe(true);
    expect(report.duplicateGroups.find(group => group.kind === 'exact-image')?.recordIds).toHaveLength(2);
  });
});
