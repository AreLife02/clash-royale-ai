import { describe, expect, it } from 'vitest';
import { evaluateStrategyOnReviewedCases } from '../strategy-evaluation';
import type { Card, MatchState } from '../types';

const card = (key: string, role: Card['role']): Card => ({
  key, id: 1, nameEn: key, name: key, elixir: 3, type: 'troop', rarity: 'common',
  arena: 0, hasEvolution: false, special: false, role, tags: []
});
const state: MatchState = {
  mode: '1v1', ownElixir: 10, opponentElixir: 5, ownTowerHp: 3000, opponentTowerHp: 3000,
  ownHand: [card('win', 'win-condition'), card('def', 'defense')],
  opponentKnownCards: [], ownDeck: [], phase: 'single', pressure: 'low'
};

describe('strategy evaluation', () => {
  it('reports agreement separately from win rate', () => {
    const report = evaluateStrategyOnReviewedCases([{ state, humanChosenCardKey: 'win' }]);
    expect(report.sampleCount).toBe(1);
    expect(report.top1Agreement).toBe(1);
    expect(report.top3Agreement).toBe(1);
  });
});
