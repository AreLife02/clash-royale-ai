import { describe, expect, it } from 'vitest';
import { cardsByKey } from '../data/catalog';
import { decideFromVision } from './liveDecision';
import type { VisionDetection } from './vision';

const context = { ownElixir: 6, opponentElixir: null, ownTowerHp: null, opponentTowerHp: null, ownDeck: [cardsByKey.get('knight')!], phase: 'single' as const, pressure: 'medium' as const, arena: { x: 0, y: 0, width: 1, height: 1 } };
const card: VisionDetection = { kind: 'card', label: 'knight', confidence: 0.96, box: { x: 0.1, y: 0.8, width: 0.1, height: 0.1 } };

describe('live vision decision bridge', () => {
  it('feeds recognized hand cards into the existing strategy engine', () => {
    const result = decideFromVision([card], context);
    expect(result.state.ownHand.map(item => item.key)).toEqual(['knight']);
    expect(result.recommendations[0].title).toContain('Knight');
    expect(result.unresolvedCardLabels).toEqual([]);
  });
  it('keeps unrecognized detections visible as unresolved instead of guessing', () => {
    const result = decideFromVision([{ ...card, label: 'unknown-unit' }], context);
    expect(result.state.ownHand).toEqual([]);
    expect(result.unresolvedCardLabels).toEqual(['unknown-unit']);
  });
});