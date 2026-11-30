import { describe, expect, it } from 'vitest';
import {
  convertHandObservationsToSamples,
  createVerifiedHandObservation,
  handObservationToCardVisualSample,
  type HandObservation
} from '../hand-observation-adapter';

const base: HandObservation = {
  id: 'hand-1',
  sourceId: 'source-a',
  matchId: 'match-1',
  timestampMs: 12000,
  player: 'blue',
  cardKey: 'knight',
  fileName: 'frame-000120.jpg',
  observedAt: '2026-11-30T00:00:00.000Z',
  kind: 'hand-presence',
  verification: 'human-verified-hand-presence',
  videoHash: 'a'.repeat(64),
  sessionId: '1764470400000',
  slotIndex: 2,
  crop: { x: 0.5, y: 0.72, width: 0.075, height: 0.2 }
};

describe('HandObservation to CardVisualSample', () => {
  it('converts a complete human-verified observation without changing provenance', () => {
    const result = handObservationToCardVisualSample(base, [0.1, 0.2]);
    expect(result.reason).toBeUndefined();
    expect(result.sample).toMatchObject({
      cardKey: 'knight', sourceId: 'source-a', matchId: 'match-1', player: 'blue',
      sourceFrame: 'frame-000120.jpg', timestampMs: 12000, videoHash: 'a'.repeat(64),
      sessionId: '1764470400000', slotIndex: 2, verification: 'human-verified-hand-presence'
    });
    expect(result.sample?.region).toEqual(base.crop);
  });

  it('rejects legacy observations without guessing missing fields', () => {
    const legacy = { ...base, videoHash: undefined, sessionId: undefined, slotIndex: undefined, crop: undefined, verification: undefined };
    const result = handObservationToCardVisualSample(legacy);
    expect(result.sample).toBeUndefined();
    expect(result.reason).toBe('missing-human-verification');
  });

  it('reports provenance missing after explicit human verification', () => {
    expect(handObservationToCardVisualSample({ ...base, videoHash: undefined }).reason).toBe('missing-video-identity');
    expect(handObservationToCardVisualSample({ ...base, sessionId: undefined }).reason).toBe('missing-session-id');
    expect(handObservationToCardVisualSample({ ...base, slotIndex: undefined }).reason).toBe('missing-slot-index');
    expect(handObservationToCardVisualSample({ ...base, crop: undefined }).reason).toBe('missing-crop');
  });

  it('never promotes machine suggestions to human labels', () => {
    const result = handObservationToCardVisualSample({ ...base, verification: 'machine-proposed' });
    expect(result.sample).toBeUndefined();
    expect(result.reason).toBe('machine-proposed');
    const batch = convertHandObservationsToSamples([{ observation: { ...base, verification: 'machine-proposed' } }]);
    expect(batch.samples).toHaveLength(0);
    expect(batch.rejected[0].reason).toBe('machine-proposed');
  });

  it('rejects non-hand observations and malformed frame names', () => {
    expect(handObservationToCardVisualSample({ ...base, kind: 'card-play' }).reason).toBe('not-hand-presence');
    expect(handObservationToCardVisualSample({ ...base, fileName: 'frame-12.jpg' }).reason).toBe('invalid-frame');
  });

  it('rejects conflicting labels for the same video/session/frame/time/slot', () => {
    const report = convertHandObservationsToSamples([
      { observation: base },
      { observation: { ...base, id: 'hand-2', cardKey: 'archers' } }
    ]);
    expect(report.samples).toHaveLength(1);
    expect(report.rejected).toHaveLength(1);
    expect(report.rejected[0].reason).toBe('conflicting-card-label');
    expect(report.rejected[0].detail).toBe('knight / archers');
  });

  it('requires complete provenance when creating a new observation', () => {
    const { id: _ignoredId, kind: _ignoredKind, verification: _ignoredVerification, ...input } = base;
    const observation = createVerifiedHandObservation(input);
    expect(observation.kind).toBe('hand-presence');
    expect(observation.verification).toBe('human-verified-hand-presence');
    expect(observation.videoHash).toBe(base.videoHash);
    expect(observation.sessionId).toBe(base.sessionId);
    expect(observation.slotIndex).toBe(2);
  });
});
