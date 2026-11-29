import { cardsByKey } from '../data/catalog';
import { recommend } from '../engine/recommend';
import type { Card, MatchState } from '../engine/types';
import { predictFromExamples } from './imitation';
import type { ReplayExample } from './types';

export type DecisionChainStep = {
  exampleId: string;
  videoName: string;
  timestampSeconds: number;
  expectedCard: string;
  selectedCard: string | null;
  source: 'replay-imitation' | 'baseline' | 'no-legal-move';
  legal: boolean;
  top3: string[];
  elixirCost: number;
  correct: boolean;
};

export type DecisionChainVideo = {
  videoName: string;
  steps: number;
  correct: number;
  legal: number;
  policyElixirSpent: number;
  labelledElixirSpent: number;
  longestCorrectStreak: number;
};

export type DecisionChainReport = {
  videoCount: number;
  decisionCount: number;
  selectedMoveCount: number;
  legalMoveRate: number | null;
  top1Agreement: number | null;
  top3Coverage: number | null;
  policyElixirSpent: number;
  labelledElixirSpent: number;
  elixirSpendDifference: number;
  longestCorrectStreak: number;
  videos: DecisionChainVideo[];
  limitations: string[];
};

/**
 * Replays each annotated video as an ordered chain of decisions. Every frame
 * is evaluated against examples from other videos only. Recorded observations
 * remain authoritative; this runner does not invent the effects of a move on
 * later game state and is not a Clash Royale combat-physics simulator.
 */
export function runDecisionChains(examples: readonly ReplayExample[]): DecisionChainReport {
  const groups = new Map<string, ReplayExample[]>();
  for (const example of examples) {
    const group = groups.get(example.videoName) ?? [];
    group.push(example);
    groups.set(example.videoName, group);
  }

  const videos: DecisionChainVideo[] = [];
  let decisionCount = 0;
  let selectedMoveCount = 0;
  let legalMoveCount = 0;
  let top1Correct = 0;
  let top3Correct = 0;
  let policyElixirSpent = 0;
  let labelledElixirSpent = 0;
  let globalLongestStreak = 0;

  for (const [videoName, unsorted] of groups) {
    const sequence = [...unsorted].sort((a, b) =>
      a.timestampSeconds - b.timestampSeconds || a.id.localeCompare(b.id)
    );
    let correct = 0;
    let legal = 0;
    let videoPolicySpend = 0;
    let videoLabelSpend = 0;
    let streak = 0;
    let longestStreak = 0;
    let videoSteps = 0;

    for (const example of sequence) {
      const expected = cardsByKey.get(example.action.cardKey);
      const hand = example.observation.ownHand
        .map(key => cardsByKey.get(key))
        .filter((card): card is Card => Boolean(card));
      if (!expected || !hand.some(card => card.key === expected.key)) continue;

      const training = examples.filter(candidate => candidate.videoName !== videoName);
      const state: MatchState = {
        mode: '1v1',
        ownElixir: example.observation.ownElixir,
        opponentElixir: example.observation.opponentElixir,
        ownTowerHp: null,
        opponentTowerHp: null,
        ownHand: hand,
        opponentKnownCards: example.observation.opponentCards
          .map(key => cardsByKey.get(key)).filter((card): card is Card => Boolean(card)),
        opponentPlayedCards: example.observation.opponentPlayedCards,
        ownDeck: hand,
        phase: example.observation.phase,
        pressure: 'medium'
      };
      const learned = training.length
        ? predictFromExamples(example.observation, training)
        : null;
      const learnedCard = learned
        ? hand.find(card => card.key === learned.cardKey && card.elixir <= state.ownElixir)
        : undefined;
      const heuristic = recommend(state).map(item =>
        hand.find(card => item.title.startsWith(card.name + ' (') && card.elixir <= state.ownElixir)
      ).filter((card): card is Card => Boolean(card));
      const selected = learnedCard ?? heuristic[0] ?? null;
      const top3 = [...new Set([
        ...(learnedCard ? [learnedCard.key] : []),
        ...heuristic.map(card => card.key)
      ])].slice(0, 3);
      const isCorrect = selected?.key === expected.key;
      const isLegal = Boolean(selected && selected.elixir <= state.ownElixir);

      videoSteps += 1;
      decisionCount += 1;
      if (selected) {
        selectedMoveCount += 1;
        videoPolicySpend += selected.elixir;
        policyElixirSpent += selected.elixir;
      }
      if (isLegal) {
        legal += 1;
        legalMoveCount += 1;
      }
      if (isCorrect) {
        correct += 1;
        top1Correct += 1;
        streak += 1;
        longestStreak = Math.max(longestStreak, streak);
        globalLongestStreak = Math.max(globalLongestStreak, streak);
      } else {
        streak = 0;
      }
      if (top3.includes(expected.key)) top3Correct += 1;
      videoLabelSpend += expected.elixir;
      labelledElixirSpent += expected.elixir;
    }

    videos.push({
      videoName,
      steps: videoSteps,
      correct,
      legal,
      policyElixirSpent: videoPolicySpend,
      labelledElixirSpent: videoLabelSpend,
      longestCorrectStreak: longestStreak
    });
  }

  return {
    videoCount: videos.length,
    decisionCount,
    selectedMoveCount,
    legalMoveRate: decisionCount ? legalMoveCount / decisionCount : null,
    top1Agreement: decisionCount ? top1Correct / decisionCount : null,
    top3Coverage: decisionCount ? top3Correct / decisionCount : null,
    policyElixirSpent,
    labelledElixirSpent,
    elixirSpendDifference: policyElixirSpent - labelledElixirSpent,
    longestCorrectStreak: globalLongestStreak,
    videos,
    limitations: [
      'Karar sırası video zaman damgalarına göre oynatılır; her adımın maç durumu kayıttaki doğrulanmış gözlemden alınır.',
      'AI hamlesinin sonraki karedeki kule, birlik, rakip tepkisi veya iksir değerini değiştirdiği varsayılmaz.',
      'Bu nedenle sonuçlar gerçek savaş simülasyonu, maç kazanma oranı veya canlı oyun performansı değildir.'
    ]
  };
}
