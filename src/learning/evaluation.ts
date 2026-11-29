import { cardsByKey } from '../data/catalog';
import { predictFromExamples } from './imitation';
import type { ReplayExample } from './types';
import { recommend } from '../engine/recommend';
import type { Card, MatchState } from '../engine/types';

export type ReplayEvaluationPrediction = {
  exampleId: string;
  videoName: string;
  expectedCard: string;
  learnedCard: string | null;
  heuristicTopCards: string[];
  top1Correct: boolean;
  top3Correct: boolean;
  placementError: number | null;
};

export type ReplayEvaluationReport = {
  totalExamples: number;
  evaluatedExamples: number;
  skippedWithoutOtherVideo: number;
  learnedCoverage: number;
  learnedTop1Accuracy: number | null;
  heuristicTop1Accuracy: number | null;
  heuristicTop3Accuracy: number | null;
  meanPlacementError: number | null;
  predictions: ReplayEvaluationPrediction[];
  limitations: string[];
};

/**
 * Offline holdout evaluation. Each decision is tested only against examples
 * from other videos, preventing adjacent frames from the same replay leaking
 * into both training and evaluation. This is a dataset benchmark, not a game
 * simulator or a win-rate estimate.
 */
export function evaluateReplayDataset(examples: readonly ReplayExample[]): ReplayEvaluationReport {
  const predictions: ReplayEvaluationPrediction[] = [];
  let skippedWithoutOtherVideo = 0;
  let learnedCorrect = 0;
  let heuristicCorrect = 0;
  let heuristicTop3Correct = 0;
  let learnedCoverage = 0;
  let placementErrorTotal = 0;
  let placementErrorCount = 0;

  for (const example of examples) {
    const training = examples.filter(candidate => candidate.videoName !== example.videoName);
    if (!training.length) {
      skippedWithoutOtherVideo += 1;
      continue;
    }

    const ownHand = example.observation.ownHand
      .map(key => cardsByKey.get(key))
      .filter((card): card is Card => Boolean(card));
    const expected = cardsByKey.get(example.action.cardKey);
    if (!expected || !ownHand.some(card => card.key === expected.key)) {
      skippedWithoutOtherVideo += 1;
      continue;
    }

    const state: MatchState = {
      mode: '1v1',
      ownElixir: example.observation.ownElixir,
      opponentElixir: example.observation.opponentElixir,
      ownTowerHp: null,
      opponentTowerHp: null,
      ownHand,
      opponentKnownCards: example.observation.opponentCards
        .map(key => cardsByKey.get(key)).filter((card): card is Card => Boolean(card)),
      opponentPlayedCards: example.observation.opponentPlayedCards,
      ownDeck: ownHand,
      phase: example.observation.phase,
      pressure: 'medium'
    };
    const learned = predictFromExamples(example.observation, training);
    const heuristic = recommend(state).map(item => {
      const match = ownHand.find(card => item.title.startsWith(card.name + ' ('));
      return match?.key;
    }).filter((key): key is string => Boolean(key)).slice(0, 3);
    const learnedCard = learned?.cardKey ?? null;
    const top1Correct = learnedCard === example.action.cardKey;
    const top3Correct = heuristic.includes(example.action.cardKey);

    if (learnedCard) learnedCoverage += 1;
    if (top1Correct) learnedCorrect += 1;
    if (heuristic[0] === example.action.cardKey) heuristicCorrect += 1;
    if (top3Correct) heuristicTop3Correct += 1;
    const placementError = learned
      ? (Math.abs(learned.x - example.action.x) + Math.abs(learned.y - example.action.y)) / 2
      : null;
    if (placementError !== null) {
      placementErrorTotal += placementError;
      placementErrorCount += 1;
    }
    predictions.push({
      exampleId: example.id,
      videoName: example.videoName,
      expectedCard: example.action.cardKey,
      learnedCard,
      heuristicTopCards: heuristic,
      top1Correct,
      top3Correct,
      placementError
    });
  }

  const count = predictions.length;
  return {
    totalExamples: examples.length,
    evaluatedExamples: count,
    skippedWithoutOtherVideo,
    learnedCoverage: count ? learnedCoverage / count : 0,
    learnedTop1Accuracy: count ? learnedCorrect / count : null,
    heuristicTop1Accuracy: count ? heuristicCorrect / count : null,
    heuristicTop3Accuracy: count ? heuristicTop3Correct / count : null,
    meanPlacementError: placementErrorCount ? placementErrorTotal / placementErrorCount : null,
    predictions,
    limitations: [
      'Aynı videodaki örnekler eğitimden çıkarılır; değerlendirme yalnızca farklı videolar arasında yapılır.',
      'Bu ölçüm etiketli kart seçimi ve yaklaşık yerleşim benzerliğidir; maç sonucu veya kazanma oranı değildir.',
      'Gerçek oyun fiziği, rakip tepkisi, kule hasarı ve zaman içindeki karar zinciri simüle edilmez.'
    ]
  };
}
