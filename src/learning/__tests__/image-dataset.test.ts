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
const frame = (id: string, sourceId: string, timestampMs: number, videoId: string) => ({
  id, sourceId, matchId: 'm1', player: 'blue' as const, videoId,
  sourceVideoSha256: 'a'.repeat(64), timestampMs, imagePath: `${id}.jpg`
});

describe('reviewed image dataset', () => {
  it('joins only exact human-reviewed frame timestamps', () => {
    const report = buildCardImageDataset(
      [source('a', 'youtube-video-id')],
      [event('a', 1000), event('a', 2000, 'machine-proposed')],
      [frame('f1', 'a', 1000, 'youtube-video-id'), frame('f2', 'a', 2000, 'youtube-video-id'), frame('f3', 'a', 3000, 'youtube-video-id')]
    );
    expect(report.examples).toHaveLength(1);
    expect(report.examples[0]).toMatchObject({
      cardKey: 'knight', videoId: 'youtube-video-id', eventId: 'a1000knight',
      annotation: 'human-verified', sourceVideoSha256: 'a'.repeat(64)
    });
    expect(report.excluded.map(item => item.reason)).toEqual([
      'no-exact-human-verified-card-label', 'no-exact-human-verified-card-label'
    ]);
  });

  it('splits by canonical source video identity', () => {
    const dataset = buildCardImageDataset(
      [source('a', 'youtube-a'), source('b', 'youtube-b')],
      [event('a', 1000), event('b', 1000)],
      [frame('a1', 'a', 1000, 'youtube-a'), frame('b1', 'b', 1000, 'youtube-b')]
    );
    const split = splitDatasetByVideo(dataset, ['youtube-b']);
    expect(split.train.map(x => x.videoId)).toEqual(['youtube-a']);
    expect(split.test.map(x => x.videoId)).toEqual(['youtube-b']);
  });

  it('keeps source aliases for the same video in the same split', () => {
    const dataset = buildCardImageDataset(
      [source('a', 'youtube-same'), source('alias', 'youtube-same'), source('b', 'youtube-other')],
      [event('a', 1000), event('alias', 2000), event('b', 1000)],
      [
        frame('a1', 'a', 1000, 'youtube-same'),
        frame('alias1', 'alias', 2000, 'youtube-same'),
        frame('b1', 'b', 1000, 'youtube-other')
      ]
    );
    const split = splitDatasetByVideo(dataset, ['youtube-same']);
    expect(split.test).toHaveLength(2);
    expect(split.train).toHaveLength(1);
  });

  it('excludes ambiguous frames with multiple verified card labels', () => {
    const report = buildCardImageDataset(
      [source('a', 'youtube-a')],
      [event('a', 1000, 'human-verified', 'knight'), event('a', 1000, 'human-verified', 'archers')],
      [frame('f1', 'a', 1000, 'youtube-a')]
    );
    expect(report.examples).toHaveLength(0);
    expect(report.excluded).toEqual([{ frameId: 'f1', reason: 'ambiguous-multiple-card-labels' }]);
  });

  it('excludes frames without a valid local video hash', () => {
    const asset = { ...frame('f1', 'a', 1000, 'youtube-a'), sourceVideoSha256: 'not-a-sha' };
    const report = buildCardImageDataset([source('a', 'youtube-a')], [event('a', 1000)], [asset]);
    expect(report.examples).toHaveLength(0);
    expect(report.excluded[0].reason).toBe('invalid-local-video-sha256');
  });
});
