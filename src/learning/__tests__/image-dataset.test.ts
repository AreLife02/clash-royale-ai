import { describe, expect, it } from 'vitest';
import { buildCardImageDataset, splitDatasetByVideo } from '../image-dataset';
import type { ReplayEvent, ReplaySource } from '../types';

const source = (id: string, videoId: string): ReplaySource => ({
  id, videoId, title: id, url: `https://www.youtube.com/watch?v=${videoId}`,
  channel: 'Test', kind: 'professional-match', players: ['Player'],
  archetypes: ['general'], publishedAt: '2026-01-01', language: 'en', quality: 'official', notes: ''
});
const event = (sourceId: string, timestampMs: number, annotation: ReplayEvent['annotation'] = 'human-verified'): ReplayEvent => ({
  id: sourceId + timestampMs, sourceId, matchId: 'm1', timestampMs, type: 'card-play',
  player: 'blue', cardKey: 'knight', elixirBefore: 4, annotation
});

describe('reviewed image dataset', () => {
  it('joins only exact human-reviewed frame timestamps', () => {
    const report = buildCardImageDataset(
      [source('a', 'aaaaaaaaaaa')],
      [event('a', 1000), event('a', 2000, 'machine-proposed')],
      [
        { id: 'f1', sourceId: 'a', matchId: 'm1', player: 'blue', timestampMs: 1000, imagePath: 'frames/1.png' },
        { id: 'f2', sourceId: 'a', matchId: 'm1', player: 'blue', timestampMs: 2000, imagePath: 'frames/2.png' },
        { id: 'f3', sourceId: 'a', matchId: 'm1', player: 'blue', timestampMs: 3000, imagePath: 'frames/3.png' }
      ]
    );
    expect(report.examples).toHaveLength(1);
    expect(report.examples[0].cardKey).toBe('knight');
    expect(report.excluded.map(item => item.reason)).toEqual([
      'no-exact-human-verified-card-label', 'no-exact-human-verified-card-label'
    ]);
  });

  it('keeps all images from the same video in one split', () => {
    const dataset = buildCardImageDataset(
      [source('a', 'aaaaaaaaaaa'), source('b', 'bbbbbbbbbbb')],
      [event('a', 1000), event('b', 1000)],
      [
        { id: 'a1', sourceId: 'a', matchId: 'm1', player: 'blue', timestampMs: 1000, imagePath: 'a.png' },
        { id: 'b1', sourceId: 'b', matchId: 'm1', player: 'blue', timestampMs: 1000, imagePath: 'b.png' }
      ]
    );
    const split = splitDatasetByVideo(dataset, ['bbbbbbbbbbb']);
    expect(split.train.map(x => x.videoId)).toEqual(['aaaaaaaaaaa']);
    expect(split.test.map(x => x.videoId)).toEqual(['bbbbbbbbbbb']);
  });

  it('excludes a frame when human labels conflict for the same exact context', () => {
    const dataset = buildCardImageDataset(
      [source('a', 'aaaaaaaaaaa')],
      [event('a', 1000), { ...event('a', 1000), id: 'a-conflict', cardKey: 'archers' }],
      [{ id: 'frame', sourceId: 'a', matchId: 'm1', player: 'blue', timestampMs: 1000, imagePath: 'frame.png' }]
    );
    expect(dataset.examples).toEqual([]);
    expect(dataset.excluded).toEqual([{ frameId: 'frame', reason: 'conflicting-human-card-labels' }]);
  });

  it('keeps only one example when duplicate frame assets share the same identity', () => {
    const dataset = buildCardImageDataset(
      [source('a', 'aaaaaaaaaaa')],
      [event('a', 1000)],
      [
        { id: 'first', sourceId: 'a', matchId: 'm1', player: 'blue', timestampMs: 1000, imagePath: 'first.png' },
        { id: 'second', sourceId: 'a', matchId: 'm1', player: 'blue', timestampMs: 1000, imagePath: 'second.png' }
      ]
    );
    expect(dataset.examples.map(example => example.id)).toEqual(['first']);
    expect(dataset.excluded).toEqual([{ frameId: 'second', reason: 'duplicate-frame-identity' }]);
  });
});
