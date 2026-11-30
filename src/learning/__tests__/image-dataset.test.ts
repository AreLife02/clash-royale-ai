import { describe, expect, it } from 'vitest';
import { buildCardImageDataset, splitDatasetByVideo } from '../image-dataset';
import type { ReplayEvent, ReplaySource } from '../types';

const source = (id: string, videoId: string): ReplaySource => ({
  id, videoId, title: id, url: `https://www.youtube.com/watch?v=${videoId}`,
  channel: 'Test', kind: 'professional-match', players: ['Player'],
  archetypes: ['general'], publishedAt: '2026-01-01', language: 'en', quality: 'official', notes: ''
});
const event = (sourceId: string, timestampMs: number, annotation: ReplayEvent['annotation'] = 'human-verified', cardKey = 'knight'): ReplayEvent => ({
  id: sourceId + timestampMs + cardKey, sourceId, matchId: 'm1', timestampMs, type: 'card-play',
  player: 'blue', cardKey, elixirBefore: 4, annotation
});
const frame = (id: string, sourceId: string, timestampMs: number, videoId = 'local-sha-256-a') => ({
  id, sourceId, matchId: 'm1', player: 'blue' as const, videoId, timestampMs, imagePath: `${id}.jpg`
});

describe('reviewed image dataset', () => {
  it('joins only exact human-reviewed frame timestamps', () => {
    const report = buildCardImageDataset(
      [source('a', 'youtube-video-id')],
      [event('a', 1000), event('a', 2000, 'machine-proposed')],
      [frame('f1', 'a', 1000), frame('f2', 'a', 2000), frame('f3', 'a', 3000)]
    );
    expect(report.examples).toHaveLength(1);
    expect(report.examples[0]).toMatchObject({
      cardKey: 'knight', videoId: 'local-sha-256-a', eventId: 'a1000knight',
      annotation: 'human-verified'
    });
    expect(report.excluded.map(item => item.reason)).toEqual([
      'no-exact-human-verified-card-label', 'no-exact-human-verified-card-label'
    ]);
  });

  it('splits by the local video identity rather than the catalogue video ID', () => {
    const dataset = buildCardImageDataset(
      [source('a', 'youtube-a'), source('b', 'youtube-b')],
      [event('a', 1000), event('b', 1000)],
      [frame('a1', 'a', 1000, 'local-video-A'), frame('b1', 'b', 1000, 'local-video-B')]
    );
    const split = splitDatasetByVideo(dataset, ['local-video-B']);
    expect(split.train.map(x => x.videoId)).toEqual(['local-video-A']);
    expect(split.test.map(x => x.videoId)).toEqual(['local-video-B']);
  });

  it('excludes ambiguous frames with multiple verified card labels', () => {
    const report = buildCardImageDataset(
      [source('a', 'youtube-a')],
      [event('a', 1000, 'human-verified', 'knight'), event('a', 1000, 'human-verified', 'archers')],
      [frame('f1', 'a', 1000)]
    );
    expect(report.examples).toHaveLength(0);
    expect(report.excluded).toEqual([{ frameId: 'f1', reason: 'ambiguous-multiple-card-labels' }]);
  });

  it('excludes frames without a local video identity', () => {
    const report = buildCardImageDataset(
      [source('a', 'youtube-a')],
      [event('a', 1000)],
      [frame('f1', 'a', 1000, '')]
    );
    expect(report.examples).toHaveLength(0);
    expect(report.excluded[0].reason).toBe('missing-local-video-identity');
  });
});
