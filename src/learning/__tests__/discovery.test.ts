import { describe, expect, it } from 'vitest';
import { DISCOVERY_QUERIES, mergeDiscoveredSources, normalizeYouTubeResults } from '../discovery';

describe('video source discovery', () => {
  it('normalizes metadata without creating card labels', () => {
    const sources = normalizeYouTubeResults([{
      id: { videoId: 'abc123' },
      snippet: { title: 'Mohamed Light 2.6 Hog Cycle gameplay', channelTitle: 'Creator', publishedAt: '2026-11-29T10:00:00Z' }
    }], DISCOVERY_QUERIES[0], '2026-11-30T00:00:00Z');
    expect(sources[0]).toMatchObject({ videoId: 'abc123', channel: 'Creator', archetypes: ['hog-2.6'], players: ['Mohamed Light'] });
    expect(sources[0].notes).toMatch(/insan doğrulaması/i);
  });
  it('merges the same video and keeps query hints without duplication', () => {
    const first = normalizeYouTubeResults([{ id: { videoId: 'abc123' }, snippet: { title: 'X-Bow match', channelTitle: 'A', publishedAt: '2026-11-29T10:00:00Z' } }], DISCOVERY_QUERIES[4]);
    const second = normalizeYouTubeResults([{ id: { videoId: 'abc123' }, snippet: { title: 'Mohamed Light match', channelTitle: 'A', publishedAt: '2026-11-30T10:00:00Z' } }], DISCOVERY_QUERIES[8]);
    const merged = mergeDiscoveredSources(first, second);
    expect(merged).toHaveLength(1);
    expect(merged[0].matchedQueries).toEqual(expect.arrayContaining(['X-Bow', 'Mohamed Light / Pedro']));
    expect(mergeDiscoveredSources(merged, second, new Set(['abc123']))).toEqual(merged);
  });
});
