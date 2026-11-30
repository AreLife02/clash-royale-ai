import { describe, expect, it } from 'vitest';
import { assessReplayDataReadiness } from '../data-readiness';
import type { ReplayEvent, ReplaySource } from '../types';

const source = (id: string, videoId: string): ReplaySource => ({
  id, videoId, title: id, url: `https://www.youtube.com/watch?v=${videoId}`,
  channel: 'Test channel', kind: 'professional-match', players: ['Player'],
  archetypes: ['general'], publishedAt: '2026-01-01', language: 'en',
  quality: 'official', notes: ''
});

const event = (id: string, sourceId: string, cardKey: string, annotation: ReplayEvent['annotation'] = 'human-verified'): ReplayEvent => ({
  id, sourceId, matchId: 'match-1', timestampMs: 1000, type: 'card-play',
  player: 'blue', cardKey, elixirBefore: 4, annotation
});

describe('replay data readiness', () => {
  it('does not treat machine proposals as human labels', () => {
    const report = assessReplayDataReadiness(
      [source('a', 'aaaaaaaaaaa')],
      [event('proposal', 'a', 'knight', 'machine-proposed')]
    );
    expect(report.proposedCardPlayCount).toBe(1);
    expect(report.verifiedCardPlayCount).toBe(0);
    expect(report.eligibleForVideoHeldOutEvaluation).toBe(false);
  });

  it('requires each card label to occur in at least two independent videos', () => {
    const report = assessReplayDataReadiness(
      [source('a', 'aaaaaaaaaaa'), source('b', 'bbbbbbbbbbb')],
      [event('one', 'a', 'knight'), event('two', 'b', 'knight')]
    );
    expect(report.eligibleForVideoHeldOutEvaluation).toBe(true);
    expect(report.labelledVideoCount).toBe(2);
    expect(report.perCard).toEqual([{
      cardKey: 'knight', verifiedPlayCount: 2, independentVideoCount: 2, independentMatchCount: 2
    }]);
  });

  it('keeps cards with one-video coverage blocked even when other cards span videos', () => {
    const report = assessReplayDataReadiness(
      [source('a', 'aaaaaaaaaaa'), source('b', 'bbbbbbbbbbb')],
      [event('one', 'a', 'knight'), event('two', 'b', 'knight'), event('three', 'a', 'archers')]
    );
    expect(report.eligibleForVideoHeldOutEvaluation).toBe(false);
    expect(report.blockers.some(item => item.includes('archers'))).toBe(true);
  });

  it('ignores events from unknown sources and non-card-play events', () => {
    const unknown = event('unknown', 'missing', 'knight');
    const tower = { ...event('tower', 'a', 'knight'), type: 'tower-damage' as const };
    const report = assessReplayDataReadiness([source('a', 'aaaaaaaaaaa')], [unknown, tower]);
    expect(report.verifiedCardPlayCount).toBe(0);
    expect(report.cardCount).toBe(0);
  });

  it('counts unique video identities rather than source aliases as independent groups', () => {
    const report = assessReplayDataReadiness(
      [source('a', 'aaaaaaaaaaa'), source('alias', 'aaaaaaaaaaa')],
      [event('one', 'a', 'knight'), event('two', 'alias', 'knight')]
    );
    expect(report.labelledVideoCount).toBe(1);
    expect(report.eligibleForVideoHeldOutEvaluation).toBe(false);
  });
});
