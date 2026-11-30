import { describe, expect, it } from 'vitest';
import { appendVerifiedReplayEvent, createReviewFrameKey, createVerifiedCardPlayEvent, hasDuplicateReplayEvent } from '../review';
import { validateReplayEvents } from '../validate';
import { importReplayEvents } from '../import';
import { appendReviewDecision, importReviewHistory, latestReviewDecision, normalizeStoredReviewHistory, reviewHistoryToCsv, serializeReviewHistory, type ReviewDecision } from '../review-history';
const input = { sourceId: 'ian77-hog-26-long-gameplay', matchId: 'match-1', timestampMs: 12500, player: 'blue' as const, cardKey: 'hog-rider', elixirBefore: 8 };
describe('stable video-scoped review keys', () => {
 it('keeps the same frame decision addressable when the same video is extracted again', () => {
  const input = { videoId: 'sha256-video-a', sourceId: 'source-1', matchId: 'match-27', player: 'red' as const, timestampMs: 20000, fileName: 'frame-000003.jpg' };
  expect(createReviewFrameKey(input)).toBe(createReviewFrameKey({ ...input }));
 });
 it('keeps identical frame names and timestamps separate across different videos', () => {
  const input = { videoId: 'sha256-video-a', sourceId: 'source-1', matchId: 'match-27', player: 'red' as const, timestampMs: 20000, fileName: 'frame-000003.jpg' };
  expect(createReviewFrameKey(input)).not.toBe(createReviewFrameKey({ ...input, videoId: 'sha256-video-b' }));
 });
});

describe('human-reviewed card events', () => {
 it('creates a timestamped human-verified card-play event', () => { expect(createVerifiedCardPlayEvent(input)).toMatchObject({ timestampMs: 12500, type: 'card-play', cardKey: 'hog-rider', annotation: 'human-verified' }); });
 it('rejects missing context and invalid elixir values', () => { expect(() => createVerifiedCardPlayEvent({ ...input, matchId: ' ' })).toThrow(); expect(() => createVerifiedCardPlayEvent({ ...input, elixirBefore: 11 })).toThrow(); });
 it('prevents duplicates by stable id and semantic identity', () => { const event = createVerifiedCardPlayEvent(input); const duplicate = { ...event, id: 'different-id' }; expect(hasDuplicateReplayEvent([event], duplicate)).toBe(true); expect(appendVerifiedReplayEvent([event], duplicate)).toHaveLength(1); });
 it('rejects duplicate semantic event records during import validation', () => { const event = createVerifiedCardPlayEvent(input); expect(validateReplayEvents([event, { ...event, id: 'another-id' }], new Set([input.sourceId]))).toContain('Yinelenen olay kaydı: another-id'); });
 it('does not append machine-proposed events', () => { const proposed = { ...createVerifiedCardPlayEvent(input), annotation: 'machine-proposed' as const }; expect(appendVerifiedReplayEvent([], proposed)).toEqual([]); });
 it('returns a validation error for malformed JSON event entries', () => { expect(() => importReplayEvents('[null]', new Set([input.sourceId]))).not.toThrow(); expect(importReplayEvents('[null]', new Set([input.sourceId])).errors).toContain('Geçersiz olay kaydı.'); });
 it('keeps every review decision as an append-only audit history', () => { const first: ReviewDecision = { id: 'r1', frameKey: 'frame-a', timestampMs: 1000, decision: 'not-card', updatedAt: '2026-01-01T00:00:00.000Z' }; const second: ReviewDecision = { ...first, id: 'r2', decision: 'verified', cardKey: 'hog-rider', eventId: 'event-1', updatedAt: '2026-01-01T00:01:00.000Z' }; const history = appendReviewDecision(appendReviewDecision([], first), second); expect(history).toHaveLength(2); expect(latestReviewDecision(history, 'frame-a')?.decision).toBe('verified'); expect(appendReviewDecision(history, second)).toHaveLength(2); });
 it('exports complete review history as versioned JSON and CSV', () => { const record: ReviewDecision = { id: 'r1', frameKey: 'frame-a', timestampMs: 12500, decision: 'verified', sourceId: 'source-1', matchId: 'match-1', player: 'blue', videoId: 'a'.repeat(64), fileName: 'frame-000002.jpg', cardKey: 'hog-rider', eventId: 'event-1', elixirBefore: 8, updatedAt: '2026-01-01T00:00:00.000Z' }; const json = JSON.parse(serializeReviewHistory([record], '2026-01-02T00:00:00.000Z')); expect(json).toMatchObject({ schemaVersion: 1, recordCount: 1, decisions: [record] }); expect(reviewHistoryToCsv([record])).toContain('hog-rider'); });
 it('imports versioned review history idempotently and merges without overwriting local entries', () => { const local: ReviewDecision = { id: 'local', frameKey: 'frame-local', timestampMs: 1000, decision: 'not-card', updatedAt: '2026-01-01T00:00:00.000Z' }; const remote: ReviewDecision = { id: 'remote', frameKey: 'frame-remote', timestampMs: 2000, decision: 'verified', updatedAt: '2026-01-02T00:00:00.000Z', cardKey: 'hog-rider' }; const backup = serializeReviewHistory([local, remote]); const first = importReviewHistory(backup, [local]); expect(first).toMatchObject({ added: 1, skipped: 1, errors: [] }); expect(first.decisions).toHaveLength(2); const second = importReviewHistory(backup, first.decisions); expect(second).toMatchObject({ added: 0, skipped: 2, errors: [] }); });
 it('recognizes the same decision when local object key order differs from exported JSON', () => { const local: ReviewDecision = { id: 'existing', frameKey: 'frame-x', timestampMs: 1000, decision: 'verified', sourceId: 's', matchId: 'm', player: 'blue', videoId: 'a'.repeat(64), fileName: 'frame.jpg', cardKey: 'hog-rider', eventId: 'e', elixirBefore: 8, updatedAt: '2026-01-01T00:00:00.000Z' }; const report = importReviewHistory(serializeReviewHistory([local]), [local]); expect(report).toMatchObject({ added: 0, skipped: 1, errors: [] }); });
 it('rejects malformed or conflicting history atomically', () => { const local: ReviewDecision = { id: 'same', frameKey: 'frame-a', timestampMs: 1000, decision: 'not-card', updatedAt: '2026-01-01T00:00:00.000Z' }; const conflict = { schemaVersion: 1, recordCount: 1, decisions: [{ ...local, decision: 'verified' }] }; const report = importReviewHistory(JSON.stringify(conflict), [local]); expect(report.errors[0]).toContain('çakışan kayıt kimliği'); expect(report.decisions).toEqual([local]); expect(importReviewHistory('{bad json', [local]).decisions).toEqual([local]); });
 it('migrates legacy decisions without IDs to stable IDs', () => { const legacy = { frameKey: 'legacy-frame', timestampMs: 500, decision: 'not-card', updatedAt: '2026-01-01T00:00:00.000Z' }; const migrated = normalizeStoredReviewHistory([legacy]); expect(migrated).toHaveLength(1); expect(migrated[0].id).toMatch(/^legacy-/); });
 it('escapes spreadsheet formula prefixes in CSV exports', () => { const record: ReviewDecision = { id: 'r1', frameKey: '=IMPORTXML(1)', timestampMs: 0, decision: 'not-card', updatedAt: '2026-01-01T00:00:00.000Z' }; expect(reviewHistoryToCsv([record])).toContain("'=IMPORTXML(1)"); });
 it('sorts distinct events by video timestamp', () => { const a = createVerifiedCardPlayEvent(input), b = createVerifiedCardPlayEvent({ ...input, timestampMs: 20000, cardKey: 'knight' }), c = createVerifiedCardPlayEvent({ ...input, timestampMs: 5000, cardKey: 'archers' }); expect(appendVerifiedReplayEvent([a, b], c).map(event => event.timestampMs)).toEqual([5000, 12500, 20000]); });

 it('orders review decisions by actual instant across UTC offsets', () => {
  const earlier: ReviewDecision = { id: 'offset-earlier', frameKey: 'offset-frame', timestampMs: 1000, decision: 'not-card', updatedAt: '2026-01-01T01:30:00+02:00' };
  const later: ReviewDecision = { ...earlier, id: 'offset-later', decision: 'verified', updatedAt: '2025-12-31T23:45:00Z' };
  const history = appendReviewDecision(appendReviewDecision([], later), earlier);
  expect(latestReviewDecision(history, 'offset-frame')?.id).toBe('offset-later');
  expect(history.at(-1)?.id).toBe('offset-later');
 });
 it('imports an identical review decision when JSON property order differs', () => {
  const local: ReviewDecision = { id: 'order-independent', frameKey: 'frame-order', timestampMs: 1500, decision: 'verified', sourceId: 's', matchId: 'm', player: 'blue', videoId: 'a'.repeat(64), fileName: 'frame-000001.jpg', cardKey: 'hog-rider', eventId: 'event-order', elixirBefore: 8, updatedAt: '2026-01-01T00:00:00.000Z' };
  const reordered = { updatedAt: local.updatedAt, eventId: local.eventId, elixirBefore: local.elixirBefore, cardKey: local.cardKey, fileName: local.fileName, videoId: local.videoId, player: local.player, matchId: local.matchId, sourceId: local.sourceId, decision: local.decision, timestampMs: local.timestampMs, frameKey: local.frameKey, id: local.id };
  const raw = JSON.stringify({ schemaVersion: 1, recordCount: 1, decisions: [reordered] });
  expect(importReviewHistory(raw, [local])).toMatchObject({ added: 0, skipped: 1, errors: [] });
 });

 it('rejects oversized review-history JSON before parsing', () => {
  const local: ReviewDecision = { id: 'local', frameKey: 'frame-a', timestampMs: 0, decision: 'not-card', updatedAt: '2026-01-01T00:00:00.000Z' };
  const report = importReviewHistory(' '.repeat(5 * 1024 * 1024 + 1), [local]);
  expect(report.decisions).toEqual([local]);
  expect(report.errors).toContain('İnceleme geçmişi dosyası izin verilen boyut sınırını aşıyor.');
 });
 it('rejects unknown review-history envelope and decision fields atomically', () => {
  const local: ReviewDecision = { id: 'local', frameKey: 'frame-a', timestampMs: 0, decision: 'not-card', updatedAt: '2026-01-01T00:00:00.000Z' };
  const decision = { id: 'remote', frameKey: 'frame-b', timestampMs: 1, decision: 'verified', updatedAt: '2026-01-02T00:00:00.000Z', hiddenApproval: true };
  const badDecision = importReviewHistory(JSON.stringify({ schemaVersion: 1, recordCount: 1, decisions: [decision] }), [local]);
  const badEnvelope = importReviewHistory(JSON.stringify({ schemaVersion: 1, recordCount: 1, decisions: [{ ...decision, hiddenApproval: undefined }], injected: true }), [local]);
  expect(badDecision.errors).toContain('Geçersiz inceleme kaydı: 1');
  expect(badEnvelope.errors).toContain('Desteklenmeyen geçmiş sürümü veya karar listesi eksik.');
  expect(badDecision.decisions).toEqual([local]);
  expect(badEnvelope.decisions).toEqual([local]);
 });
 it('rejects review histories exceeding the record-count limit', () => {
  const local: ReviewDecision = { id: 'local', frameKey: 'frame-a', timestampMs: 0, decision: 'not-card', updatedAt: '2026-01-01T00:00:00.000Z' };
  const raw = JSON.stringify({ schemaVersion: 1, recordCount: 100_001, decisions: Array(100_001).fill({ id: 'r', frameKey: 'f', timestampMs: 0, decision: 'not-card', updatedAt: '2026-01-01T00:00:00.000Z' }) });
  expect(importReviewHistory(raw, [local]).errors).toContain('İnceleme geçmişi kayıt sınırını aşıyor.');
 });


 it('bounds replay-event JSON imports and rejects unexpected event fields', () => {
  const oversized = importReplayEvents(' '.repeat(5 * 1024 * 1024 + 1), new Set([input.sourceId]));
  expect(oversized.events).toEqual([]);
  expect(oversized.errors).toContain('Replay JSON dosyası izin verilen boyut sınırını aşıyor.');

  const event = createVerifiedCardPlayEvent(input);
  const injected = importReplayEvents(JSON.stringify([{ ...event, trainingApproved: true }]), new Set([input.sourceId]));
  expect(injected.events).toEqual([]);
  expect(injected.errors).toContain('Olay kaydı beklenmeyen alanlar içeriyor.');
 });
 it('rejects replay-event imports above the record-count limit', () => {
  const oversized = importReplayEvents(JSON.stringify(Array(100_001).fill(null)), new Set([input.sourceId]));
  expect(oversized.events).toEqual([]);
  expect(oversized.errors).toContain('Replay olay sayısı izin verilen sınırı aşıyor.');
 });

});