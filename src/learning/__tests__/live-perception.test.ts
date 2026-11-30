import { describe, expect, it } from 'vitest';
import { DEFAULT_VISION_REGIONS, type CardVisualSample } from '../vision';
import { observeLiveFrame } from '../live-perception';
import { splitHandRegionIntoSlots } from '../hand-slots';

const feature = (value: number): number[] => Array(192).fill(value);
const sampleForSlot = (slotIndex: 0 | 1 | 2 | 3, cardKey: string, values: number[]): CardVisualSample => ({
  id: `${cardKey}-${slotIndex}`,
  cardKey,
  feature: values,
  region: splitHandRegionIntoSlots(DEFAULT_VISION_REGIONS.hand)[slotIndex].region,
  regionType: 'hand',
  slotIndex,
  sourceFrame: 'frame-1.jpg',
  timestampMs: 1000,
  createdAt: '2026-11-30T00:00:00.000Z'
});

describe('live frame perception', () => {
  it('fills only confidently matched hand slots and keeps other state unknown', async () => {
    const state = await observeLiveFrame(
      { dataUrl: 'data:image/png;base64,frame', capturedAtMs: 1000, matchId: 'match-1', elapsedMs: 12_000 },
      {
        samples: [sampleForSlot(0, 'knight', feature(0.2))],
        extractFeature: async () => feature(0.2),
        minimumSimilarity: 70
      }
    );
    expect(state.self.hand[0]).toMatchObject({ cardKey: 'knight', observedAtMs: 1000 });
    expect(state.self.hand[0].confidence).toMatchObject({ score: 1, status: 'inferred', source: 'vision' });
    expect(state.self.hand.slice(1).every(slot => slot.cardKey === null && slot.confidence.status === 'unknown')).toBe(true);
    expect(state.self.elixir.value).toBeNull();
    expect(state.self.tower.kingHp).toBeNull();
    expect(state.units).toEqual([]);
    expect(state.unknowns.some(item => item.includes('İksir'))).toBe(true);
  });

  it('abstains when the best visual match is below the configured threshold', async () => {
    const state = await observeLiveFrame(
      { dataUrl: 'data:image/png;base64,frame', capturedAtMs: 2000 },
      {
        samples: [sampleForSlot(0, 'knight', feature(0))],
        extractFeature: async () => feature(1),
        minimumSimilarity: 70
      }
    );
    expect(state.self.hand[0].cardKey).toBeNull();
    expect(state.self.hand[0].confidence.status).toBe('unknown');
    expect(state.self.hand[0].confidence.score).toBe(0);
    expect(state.unknowns).toContain('4 el kartı yuvası güvenilir biçimde tanınamadı.');
  });

  it('reports feature extraction failures without inventing a card', async () => {
    const state = await observeLiveFrame(
      { dataUrl: 'frame', capturedAtMs: 3000 },
      { extractFeature: async () => { throw new Error('decode failed'); } }
    );
    expect(state.self.hand.every(slot => slot.cardKey === null)).toBe(true);
    expect(state.self.hand.every(slot => slot.observedAtMs === 3000)).toBe(true);
    expect(state.self.hand.every(slot => slot.confidence.status === 'unknown')).toBe(true);
  });
});
