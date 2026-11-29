import { describe, expect, it } from 'vitest';
import { appendVerifiedReplayEvent, createVerifiedCardPlayEvent, hasDuplicateReplayEvent } from '../review';
import { validateReplayEvents } from '../validate';
import { importReplayEvents } from '../import';
const input = { sourceId: 'ian77-hog-26-long-gameplay', matchId: 'match-1', timestampMs: 12500, player: 'blue' as const, cardKey: 'hog-rider', elixirBefore: 8 };
describe('human-reviewed card events', () => {
 it('creates a timestamped human-verified card-play event', () => { expect(createVerifiedCardPlayEvent(input)).toMatchObject({ timestampMs: 12500, type: 'card-play', cardKey: 'hog-rider', annotation: 'human-verified' }); });
 it('rejects missing context and invalid elixir values', () => { expect(() => createVerifiedCardPlayEvent({ ...input, matchId: ' ' })).toThrow(); expect(() => createVerifiedCardPlayEvent({ ...input, elixirBefore: 11 })).toThrow(); });
 it('prevents duplicates by stable id and semantic identity', () => { const event = createVerifiedCardPlayEvent(input); const duplicate = { ...event, id: 'different-id' }; expect(hasDuplicateReplayEvent([event], duplicate)).toBe(true); expect(appendVerifiedReplayEvent([event], duplicate)).toHaveLength(1); });
 it('rejects duplicate semantic event records during import validation', () => { const event = createVerifiedCardPlayEvent(input); expect(validateReplayEvents([event, { ...event, id: 'another-id' }], new Set([input.sourceId]))).toContain('Yinelenen olay kaydı: another-id'); });
 it('does not append machine-proposed events', () => { const proposed = { ...createVerifiedCardPlayEvent(input), annotation: 'machine-proposed' as const }; expect(appendVerifiedReplayEvent([], proposed)).toEqual([]); });
 it('returns a validation error for malformed JSON event entries', () => { expect(() => importReplayEvents('[null]', new Set([input.sourceId]))).not.toThrow(); expect(importReplayEvents('[null]', new Set([input.sourceId])).errors).toContain('Geçersiz olay kaydı.'); });
 it('sorts distinct events by video timestamp', () => { const a = createVerifiedCardPlayEvent(input), b = createVerifiedCardPlayEvent({ ...input, timestampMs: 20000, cardKey: 'knight' }), c = createVerifiedCardPlayEvent({ ...input, timestampMs: 5000, cardKey: 'archers' }); expect(appendVerifiedReplayEvent([a, b], c).map(event => event.timestampMs)).toEqual([5000, 12500, 20000]); });
});
