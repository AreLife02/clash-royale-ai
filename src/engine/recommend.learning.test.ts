import { describe, expect, it } from 'vitest';
import { cardsByKey } from '../data/catalog';
import { recommendWithExamples } from './recommend';
import type { MatchState } from './types';
import type { ReplayExample } from '../learning/types';

const cannon = cardsByKey.get('cannon')!;
const knight = cardsByKey.get('knight')!;

const state: MatchState = {
  mode: '1v1', ownElixir: 6, opponentElixir: 4, ownTowerHp: 3000, opponentTowerHp: 3000,
  ownHand: [cannon, knight], opponentKnownCards: [], ownDeck: [cannon, knight],
  phase: 'single', pressure: 'medium'
};

function sample(id: string, cardKey: string, observation = {\n  ownElixir: 6, opponentElixir: 4, phase: 'single' as const,\n  opponentCards: [], ownHand: ['cannon', 'knight']\n}): ReplayExample {
  return {
    id, sourcePlayer: 'Mohammed Light', videoName: 'match.mp4', timestampSeconds: 20,
    observation: {
      ownElixir: 6, opponentElixir: 4, phase: 'single',
      opponentCards: [], ownHand: ['cannon', 'knight']
    },
    action: { cardKey, x: 45, y: 55 }, notes: '', createdAt: new Date(0).toISOString()
  };
}

describe('recommendWithExamples', () => {
  it('uses the learned action when that card is in the affordable hand', () => {
    const result = recommendWithExamples(state, [sample('a', 'cannon'), sample('b', 'cannon')]);
    expect(result[0].title).toContain('Öğrenilmiş örnek: Top');
  });

  it('falls back to the baseline when the learned card is not in hand', () => {
    const result = recommendWithExamples(state, [sample('a', 'giant')]);
    expect(result[0].title).not.toContain('Öğrenilmiş örnek');
  });

  it('falls back to the baseline when replay examples describe a distant match state', () => {\n    const result = recommendWithExamples(state, [sample('far', 'cannon', {\n      ownElixir: 0, opponentElixir: 10, phase: 'overtime',\n      opponentCards: ['golem', 'lightning'], ownHand: ['lava-hound', 'balloon']\n    })]);\n    expect(result[0].title).not.toContain('Öğrenilmiş örnek');\n  });\n\n  it('keeps baseline recommendations when there are no examples', () => {
    expect(recommendWithExamples(state, [])).toEqual(expect.any(Array));
    expect(recommendWithExamples(state, [])[0].title).not.toContain('Öğrenilmiş örnek');
  });
});
