import { describe, expect, it } from 'vitest';
import { replaySources } from '../sources';
import { buildReplayTrainingDataset, exportReplayTrainingDataset, importReplayTrainingDataset, mergeReplayTrainingDatasets } from '../dataset';
import type { ReplayEvent } from '../types';
import type { ReviewDecision } from '../review-history';

const source = replaySources[0];
const event: ReplayEvent = {
  id: 'event-1', sourceId: source.id, matchId: 'match-1', timestampMs: 12_500,
  type: 'card-play', player: 'blue', cardKey: 'hog-rider', elixirBefore: 8,
  annotation: 'human-verified'
};
const decision: ReviewDecision = {
  id: 'review-1', frameKey: 'frame-key', timestampMs: 12_500, decision: 'verified',
  sourceId: source.id, matchId: 'match-1', player: 'blue', videoId: 'a'.repeat(64),
  fileName: 'frame-000003.jpg', cardKey: 'hog-rider', eventId: 'event-1',
  elixirBefore: 8, updatedAt: '2026-11-30T00:00:00.000Z'
};

describe('human-verified replay training dataset', () => {
  it('exports only card plays linked to a human-verified frame decision and exact local video hash', () => {
    const report = buildReplayTrainingDataset(replaySources, [event], [decision], '2026-11-30T00:00:00.000Z');
    expect(report.skipped).toBe(0);
    expect(report.dataset.examples).toHaveLength(1);
    expect(report.dataset.examples[0]).toMatchObject({
      sourceId: source.id, sourceVideoId: source.videoId, videoHash: 'a'.repeat(64),
      matchId: 'match-1', player: 'blue', cardKey: 'hog-rider',
      timestampMs: 12_500, frameTimestampMs: 12_500, frameFileName: 'frame-000003.jpg',
      elixirBefore: 8, annotation: 'human-verified'
    });
    expect(report.dataset.matches).toHaveLength(1);
  });

  it('excludes machine-proposed, unlinked and incomplete events from training', () => {
    const proposed = { ...event, id: 'proposed', annotation: 'machine-proposed' as const };
    const missingFrame = { ...decision, id: 'review-2', eventId: 'event-1', videoId: undefined };
    const report = buildReplayTrainingDataset(replaySources, [proposed, event], [missingFrame], '2026-11-30T00:00:00.000Z');
    expect(report.dataset.examples).toEqual([]);
    expect(report.skipped).toBe(1);
    expect(report.warnings).toHaveLength(1);
  });

  it('excludes an event when a later human decision rejects the same frame', () => {
    const laterRejection: ReviewDecision = {
      id: 'review-rejected-later', frameKey: decision.frameKey, timestampMs: 12_500,
      decision: 'not-card', sourceId: source.id, matchId: 'match-1', player: 'blue',
      videoId: 'a'.repeat(64), fileName: 'frame-000003.jpg',
      updatedAt: '2026-11-30T00:01:00.000Z'
    };
    const report = buildReplayTrainingDataset(replaySources, [event], [decision, laterRejection], '2026-11-30T00:00:00.000Z');
    expect(report.dataset.examples).toEqual([]);
    expect(report.skipped).toBe(1);
  });

  it('deduplicates repeated verified events and produces stable example identities', () => {
    const first = buildReplayTrainingDataset(replaySources, [event, event], [decision], '2026-11-30T00:00:00.000Z');
    const second = buildReplayTrainingDataset(replaySources, [event], [decision], '2026-11-30T00:00:00.000Z');
    expect(first.dataset.examples).toHaveLength(1);
    expect(first.dataset.examples[0].id).toBe(second.dataset.examples[0].id);
  });

  it('round-trips a versioned dataset and rejects malformed or unverified imports', () => {
    const built = buildReplayTrainingDataset(replaySources, [event], [decision], '2026-11-30T00:00:00.000Z').dataset;
    const raw = exportReplayTrainingDataset(built);
    expect(importReplayTrainingDataset(raw, replaySources)).toMatchObject({ dataset: built, errors: [] });
    const tampered = JSON.parse(raw);
    tampered.examples[0].annotation = 'machine-proposed';
    expect(importReplayTrainingDataset(JSON.stringify(tampered), replaySources).errors).not.toHaveLength(0);
    expect(importReplayTrainingDataset('{bad json', replaySources).dataset).toBeNull();
  });

  it('merges dataset backups idempotently and rejects conflicting identities atomically', () => {
    const built = buildReplayTrainingDataset(replaySources, [event], [decision], '2026-11-30T00:00:00.000Z').dataset;
    const first = mergeReplayTrainingDatasets(built, built);
    expect(first).toMatchObject({ added: 0, skipped: 1, errors: [] });
    expect(first.dataset.examples).toHaveLength(1);
    const conflicting = { ...built, examples: [{ ...built.examples[0], cardKey: 'knight' }] };
    const rejected = mergeReplayTrainingDatasets(built, conflicting);
    expect(rejected.errors).toHaveLength(1);
    expect(rejected.dataset).toBe(built);
  });
});
