import { describe, expect, it } from 'vitest';
import { cardsByKey } from '../data/catalog';
import type { VisionDetection } from './vision';
import { visionToMatchState } from './visionMatchState';

const context = {
  ownElixir: 6, opponentElixir: null, ownTowerHp: 2800, opponentTowerHp: 2400,
  ownDeck: [cardsByKey.get('knight')!], phase: 'single' as const, pressure: 'medium' as const,
  arena: { x: 0, y: 0, width: 1, height: 1 }, ownSide: 'bottom' as const
};
const detection = (kind: VisionDetection['kind'], label: string, y: number): VisionDetection => ({
  kind, label, confidence: 0.9, box: { x: 0.2, y, width: 0.1, height: 0.1 }
});

describe('vision to match state mapping', () => {
  it('maps recognized hand cards and opponent units without guessing elixir or tower health', () => {
    const result = visionToMatchState([
      detection('card', 'knight', 0.8),
      detection('unit', 'hog-rider', 0.2),
      detection('unit', 'archers', 0.8),
      detection('elixir', 'elixir-bar', 0.1),
      detection('tower', 'princess-tower', 0.2)
    ], context);
    expect(result.state.ownHand.map(card => card.key)).toEqual(['knight']);
    expect(result.state.opponentThreats?.map(card => card.key)).toEqual(['hog-rider']);
    expect(result.state.opponentElixir).toBeNull();
    expect(result.state.ownTowerHp).toBe(2800);
    expect(result.state.opponentTowerHp).toBe(2400);
    expect(result.ignoredDetections).toHaveLength(3);
  });

  it('does not classify units without arena geometry', () => {
    const { arena, ...withoutArena } = context;
    const result = visionToMatchState([detection('unit', 'hog-rider', 0.2)], withoutArena);
    expect(result.state.opponentThreats).toEqual([]);
    expect(result.ignoredDetections).toHaveLength(1);
  });

  it('reports unknown card labels instead of inventing a catalog match', () => {
    const result = visionToMatchState([detection('card', 'unknown-card', 0.8)], context);
    expect(result.unresolvedCardLabels).toEqual(['unknown-card']);
    expect(result.state.ownHand).toEqual([]);
  });

  it('rejects invalid elixir values', () => {
    expect(() => visionToMatchState([], { ...context, ownElixir: 11 })).toThrow('Kendi iksiri');
  });
});