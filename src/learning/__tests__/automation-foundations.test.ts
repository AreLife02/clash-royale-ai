import { describe, expect, it } from 'vitest';
import { parseArenaLabels, serializeArenaLabels } from '../label-storage';
import { trackArenaUnits } from '../unit-tracking';
import { compareTowerCrop } from '../tower-observation';
import type { UnitObservation } from '../../engine/live-state';

const unit = (id: string, x: number): UnitObservation => ({
  id, player: 'opponent', cardKey: 'giant', position: { x, y: 0.4 }, hpRatio: null,
  targetId: null, lane: 'right', confidence: { score: 1, source: 'manual', status: 'observed' }, observedAtMs: 0
});

describe('automation data foundations', () => {
  it('round-trips versioned arena labels and rejects malformed bundles', () => {
    const text = serializeArenaLabels({ videoId: 'video-a', frameTimestampMs: 1000, units: [], towers: {} }, '2026-11-30T00:00:00.000Z');
    expect(parseArenaLabels(text)).toMatchObject({ schemaVersion: 1, videoId: 'video-a', frameTimestampMs: 1000 });
    expect(() => parseArenaLabels('{"schemaVersion":99}')).toThrow();
  });
  it('keeps a nearby unit identity across frames and reports disappearance', () => {
    const report = trackArenaUnits([unit('stable', 0.4), unit('gone', 0.2)], [unit('temporary', 0.45)]);
    expect(report.units[0].id).toBe('stable');
    expect(report.disappeared).toEqual(['gone']);
  });
  it('detects visual tower changes without converting them to HP', () => {
    expect(compareTowerCrop([0, 0, 0], [0.5, 0.5, 0.5], 0.1)).toMatchObject({ changed: true, status: 'changed' });
    expect(compareTowerCrop([0, 0], null).status).toBe('unknown');
  });
});
