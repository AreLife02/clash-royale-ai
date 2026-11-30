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

  it('excludes every record when the same event ID has conflicting event contents', () => {
    const conflicting = { ...event, cardKey: 'knight' };
    const forward = buildReplayTrainingDataset(replaySources, [event, conflicting], [decision], '2026-11-30T00:00:00.000Z');
    const reversed = buildReplayTrainingDataset(replaySources, [conflicting, event], [decision], '2026-11-30T00:00:00.000Z');

    expect(forward.dataset.examples).toEqual([]);
    expect(reversed.dataset.examples).toEqual([]);
    expect(forward.skipped).toBe(2);
    expect(reversed.skipped).toBe(2);
    expect(forward.warnings).toHaveLength(1);
    expect(forward.warnings[0]).toContain('farklı içeriklerle');
  });

  it('round-trips a versioned dataset and rejects malformed or unverified imports', () => {
    const built = buildReplayTrainingDataset(replaySources, [event], [decision], '2026-11-30T00:00:00.000Z').dataset;
    const raw = exportReplayTrainingDataset(built);
    expect(importReplayTrainingDataset(raw, replaySources, [event], [decision])).toMatchObject({ dataset: built, errors: [] });
    const tampered = JSON.parse(raw);
    tampered.examples[0].annotation = 'machine-proposed';
    expect(importReplayTrainingDataset(JSON.stringify(tampered), replaySources, [event], [decision]).errors).not.toHaveLength(0);
    expect(importReplayTrainingDataset('{bad json', replaySources, [event], [decision]).dataset).toBeNull();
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

  it('orders review decisions by instant, not by timestamp text, across UTC offsets', () => {
    const verifiedInIstanbul: ReviewDecision = { ...decision, updatedAt: '2026-11-30T03:00:00+03:00' }; // 00:00Z
    const laterRejection: ReviewDecision = {
      id: 'rejected', frameKey: decision.frameKey, timestampMs: 12_500, decision: 'not-card',
      videoId: 'a'.repeat(64), fileName: 'frame-000003.jpg', updatedAt: '2026-11-30T00:30:00.000Z'
    };
    const report = buildReplayTrainingDataset(replaySources, [event], [verifiedInIstanbul, laterRejection], '2026-11-30T00:00:00.000Z');
    expect(report.dataset.examples).toEqual([]);
    expect(report.skipped).toBe(1);
  });

  it('excludes unknown card keys when building and rejects them on import', () => {
    const unknown = { ...event, cardKey: 'not-a-card' };
    const report = buildReplayTrainingDataset(replaySources, [unknown], [{ ...decision, cardKey: 'not-a-card' }], '2026-11-30T00:00:00.000Z');
    expect(report.dataset.examples).toEqual([]);
    expect(report.skipped).toBe(1);

    const built = buildReplayTrainingDataset(replaySources, [event], [decision], '2026-11-30T00:00:00.000Z').dataset;
    const tampered = JSON.parse(exportReplayTrainingDataset(built));
    tampered.examples[0].cardKey = 'not-a-card';
    expect(importReplayTrainingDataset(JSON.stringify(tampered), replaySources, [event], [decision]).dataset).toBeNull();
  });

  it('reports repeated plays that map to one example identity instead of dropping them silently', () => {
    const sameIdentity = { ...event, id: 'event-2' };
    const second: ReviewDecision = { ...decision, id: 'review-2', frameKey: 'frame-key-2', eventId: 'event-2' };
    const report = buildReplayTrainingDataset(replaySources, [event, sameIdentity], [decision, second], '2026-11-30T00:00:00.000Z');
    expect(report.dataset.examples).toHaveLength(1);
    expect(report.skipped).toBe(1);
    expect(report.warnings[0]).toContain('yinelenen');
  });

  it('rejects imported examples whose match id differs only by surrounding whitespace', () => {
    const built = buildReplayTrainingDataset(replaySources, [event], [decision], '2026-11-30T00:00:00.000Z').dataset;
    const tampered = JSON.parse(exportReplayTrainingDataset(built));
    const padded = ' match-1 ';
    const example = tampered.examples[0];
    // Keep the file internally consistent so only the whitespace rule can reject it.
    example.matchId = padded;
    example.id = `training-${encodeURIComponent(JSON.stringify([example.sourceId, example.videoHash, padded, example.player, example.timestampMs, example.cardKey]))}`;
    tampered.matches[0].matchId = padded;
    expect(importReplayTrainingDataset(JSON.stringify(tampered), replaySources, [event], [decision]).dataset).toBeNull();
  });

  it('rejects two examples that claim the same source event', () => {
    const otherEvent = { ...event, id: 'event-2', timestampMs: 20_000 };
    const otherDecision: ReviewDecision = { ...decision, id: 'review-3', frameKey: 'frame-key-3', eventId: 'event-2', timestampMs: 20_000, fileName: 'frame-000004.jpg' };
    const built = buildReplayTrainingDataset(replaySources, [event, otherEvent], [decision, otherDecision], '2026-11-30T00:00:00.000Z').dataset;
    expect(built.examples).toHaveLength(2);
    const tampered = JSON.parse(exportReplayTrainingDataset(built));
    tampered.examples[1].eventId = tampered.examples[0].eventId;
    expect(importReplayTrainingDataset(JSON.stringify(tampered), replaySources, [event], [decision]).dataset).toBeNull();
  });

  it('does not report a conflict when an imported example only has a different key order', () => {
    const built = buildReplayTrainingDataset(replaySources, [event], [decision], '2026-11-30T00:00:00.000Z').dataset;
    const reordered = { ...built, examples: [Object.fromEntries(Object.entries(built.examples[0]).reverse()) as typeof built.examples[0]] };
    expect(mergeReplayTrainingDatasets(built, reordered)).toMatchObject({ added: 0, skipped: 1, errors: [] });
  });

  it('rejects a merge where one source event would produce two different examples', () => {
    const built = buildReplayTrainingDataset(replaySources, [event], [decision], '2026-11-30T00:00:00.000Z').dataset;
    const movedEvent = { ...event, timestampMs: 20_000 };
    const movedDecision: ReviewDecision = { ...decision, id: 'review-moved', frameKey: 'frame-key-moved', timestampMs: 20_000, fileName: 'frame-000004.jpg' };
    const other = buildReplayTrainingDataset(replaySources, [movedEvent], [movedDecision], '2026-11-30T00:00:00.000Z').dataset;
    const merged = mergeReplayTrainingDatasets(built, other);
    expect(merged.errors).toHaveLength(1);
    expect(merged.dataset).toBe(built);
  });

  it('rejects conflicting source metadata atomically during dataset merge', () => {
    const built = buildReplayTrainingDataset(replaySources, [event], [decision], '2026-11-30T00:00:00.000Z').dataset;
    const conflicting = {
      ...built,
      sources: built.sources.map(item => ({ ...item, title: item.title + ' (different)' }))
    };
    const merged = mergeReplayTrainingDatasets(built, conflicting);
    expect(merged.errors).toContain(`Çakışan kaynak kimliği: ${source.id}`);
    expect(merged.dataset).toBe(built);
    expect(merged.added).toBe(0);
  });

  it('rejects conflicting match metadata atomically during dataset merge', () => {
    const built = buildReplayTrainingDataset(replaySources, [event], [decision], '2026-11-30T00:00:00.000Z').dataset;
    const conflicting = {
      ...built,
      matches: built.matches.map(item => ({ ...item, videoHash: 'b'.repeat(64) }))
    };
    const merged = mergeReplayTrainingDatasets(built, conflicting);
    expect(merged.errors).toContain(`Çakışan maç kimliği: ${built.matches[0].id}`);
    expect(merged.dataset).toBe(built);
    expect(merged.added).toBe(0);
  });


  it('falls back to an older verified frame when the newest linked frame is later rejected', () => {
    const olderFrame: ReviewDecision = {
      ...decision, id: 'review-older-frame', frameKey: 'older-frame',
      fileName: 'frame-000003.jpg', updatedAt: '2026-11-30T00:01:00.000Z'
    };
    const newerFrame: ReviewDecision = {
      ...decision, id: 'review-newer-frame', frameKey: 'newer-frame',
      fileName: 'frame-000004.jpg', updatedAt: '2026-11-30T00:02:00.000Z'
    };
    const rejection: ReviewDecision = {
      id: 'review-newer-rejected', frameKey: 'newer-frame', timestampMs: 12_500,
      decision: 'not-card', sourceId: source.id, matchId: 'match-1', player: 'blue',
      videoId: 'a'.repeat(64), fileName: 'frame-000004.jpg', updatedAt: '2026-11-30T00:03:00.000Z'
    };

    const report = buildReplayTrainingDataset(replaySources, [event], [newerFrame, rejection, olderFrame], '2026-11-30T00:04:00.000Z');
    expect(report.dataset.examples).toHaveLength(1);
    expect(report.dataset.examples[0].frameFileName).toBe('frame-000003.jpg');
  });

  it('uses the newest verified frame linked to an event regardless of review-history order', () => {
    const olderFrame: ReviewDecision = {
      ...decision, id: 'review-older-frame', frameKey: 'older-frame',
      fileName: 'frame-000003.jpg', updatedAt: '2026-11-30T00:01:00.000Z'
    };
    const newerFrame: ReviewDecision = {
      ...decision, id: 'review-newer-frame', frameKey: 'newer-frame',
      fileName: 'frame-000004.jpg', updatedAt: '2026-11-30T00:02:00.000Z'
    };

    const forward = buildReplayTrainingDataset(replaySources, [event], [olderFrame, newerFrame], '2026-11-30T00:03:00.000Z');
    const reversed = buildReplayTrainingDataset(replaySources, [event], [newerFrame, olderFrame], '2026-11-30T00:03:00.000Z');

    expect(forward.dataset.examples).toHaveLength(1);
    expect(reversed.dataset.examples).toHaveLength(1);
    expect(forward.dataset.examples[0].frameFileName).toBe('frame-000004.jpg');
    expect(reversed.dataset.examples[0].frameFileName).toBe('frame-000004.jpg');
    expect(forward.dataset.examples[0].id).toBe(reversed.dataset.examples[0].id);
  });


  it('rejects unexpected top-level and nested fields in imported JSON', () => {
    const built = buildReplayTrainingDataset(replaySources, [event], [decision], '2026-11-30T00:00:00.000Z').dataset;
    const topLevel = { ...built, trusted: true };
    const nestedExample = { ...built, examples: [{ ...built.examples[0], trusted: true }] };
    const nestedSource = { ...built, sources: [{ ...built.sources[0], localPath: 'C:/private/video.mp4' }] };
    const nestedMatch = { ...built, matches: [{ ...built.matches[0], checksumOverride: 'fake' }] };

    for (const tampered of [topLevel, nestedExample, nestedSource, nestedMatch]) {
      expect(importReplayTrainingDataset(JSON.stringify(tampered), replaySources, [event], [decision]).dataset).toBeNull();
    }
  });

  it('rejects oversized JSON before parsing it', () => {
    const oversized = ' '.repeat(10 * 1024 * 1024 + 1);
    const report = importReplayTrainingDataset(oversized, replaySources, [event], [decision]);
    expect(report.dataset).toBeNull();
    expect(report.errors).toContain('JSON dosyası izin verilen boyut sınırını aşıyor.');
  });

  it('rejects datasets exceeding the record-count safety limits', () => {
    const built = buildReplayTrainingDataset(replaySources, [event], [decision], '2026-11-30T00:00:00.000Z').dataset;
    const oversized = { ...built, sources: Array.from({ length: 1_001 }, () => built.sources[0]) };
    expect(importReplayTrainingDataset(JSON.stringify(oversized), replaySources, [event], [decision]).dataset).toBeNull();
  });


  it('rejects orphan source and match records instead of silently accepting unused metadata', () => {
    const built = buildReplayTrainingDataset(replaySources, [event], [decision], '2026-11-30T00:00:00.000Z').dataset;
    const orphanMatch = { ...built, matches: [...built.matches, { ...built.matches[0], id: 'orphan-match', matchId: 'orphan' }] };
    const orphanSource = { ...built, sources: [...built.sources, { ...built.sources[0], sourceId: replaySources[1].id, sourceVideoId: replaySources[1].videoId, title: replaySources[1].title, url: replaySources[1].url }] };
    expect(importReplayTrainingDataset(JSON.stringify(orphanMatch), replaySources, [event], [decision]).dataset).toBeNull();
    expect(importReplayTrainingDataset(JSON.stringify(orphanSource), replaySources, [event], [decision]).dataset).toBeNull();
  });

  it('rejects unsafe integer timestamps and oversized external event identifiers', () => {
    const built = buildReplayTrainingDataset(replaySources, [event], [decision], '2026-11-30T00:00:00.000Z').dataset;
    const unsafeTimestamp = JSON.parse(exportReplayTrainingDataset(built));
    unsafeTimestamp.examples[0].timestampMs = Number.MAX_SAFE_INTEGER + 1;
    expect(importReplayTrainingDataset(JSON.stringify(unsafeTimestamp), replaySources, [event], [decision]).dataset).toBeNull();

    const longEventId = JSON.parse(exportReplayTrainingDataset(built));
    longEventId.examples[0].eventId = 'x'.repeat(257);
    expect(importReplayTrainingDataset(JSON.stringify(longEventId), replaySources, [event], [decision]).dataset).toBeNull();
  });

  it('returns a validation error rather than throwing for malformed Unicode in identity fields', () => {
    const built = buildReplayTrainingDataset(replaySources, [event], [decision], '2026-11-30T00:00:00.000Z').dataset;
    const malformed = JSON.parse(exportReplayTrainingDataset(built));
    malformed.examples[0].matchId = '\\ud800';
    expect(() => importReplayTrainingDataset(JSON.stringify(malformed), replaySources, [event], [decision])).not.toThrow();
    expect(importReplayTrainingDataset(JSON.stringify(malformed), replaySources, [event], [decision]).dataset).toBeNull();
  });


  it('does not trust a forged human-verified flag without a matching local event and review record', () => {
    const built = buildReplayTrainingDataset(replaySources, [event], [decision], '2026-11-30T00:00:00.000Z').dataset;
    const forged = JSON.parse(exportReplayTrainingDataset(built));
    forged.examples[0].eventId = 'invented-event';
    const identity = [forged.examples[0].sourceId, forged.examples[0].videoHash, forged.examples[0].matchId, forged.examples[0].player, forged.examples[0].timestampMs, forged.examples[0].cardKey];
    forged.examples[0].id = `training-${encodeURIComponent(JSON.stringify(identity))}`;
    const report = importReplayTrainingDataset(JSON.stringify(forged), replaySources, [event], [decision]);
    expect(report.dataset).toBeNull();
    expect(report.errors).toContain('İçe aktarılan veri seti yerel insan onaylı olay ve inceleme geçmişiyle doğrulanamadı.');
  });

  it('rejects imported training examples when no trusted review ledger is supplied', () => {
    const built = buildReplayTrainingDataset(replaySources, [event], [decision], '2026-11-30T00:00:00.000Z').dataset;
    const report = importReplayTrainingDataset(exportReplayTrainingDataset(built), replaySources, [], []);
    expect(report.dataset).toBeNull();
    expect(report.errors).toContain('İçe aktarılan veri seti yerel insan onaylı olay ve inceleme geçmişiyle doğrulanamadı.');
  });

});