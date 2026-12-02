import type { MatchState } from './types';
import { recommend } from './recommend';

export type StrategyEvaluationCase = { state: MatchState; humanChosenCardKey: string };
export type StrategyEvaluationReport = {
  sampleCount: number;
  top1Matches: number;
  top3Matches: number;
  top1Agreement: number;
  top3Agreement: number;
  skippedNoRecommendation: number;
};

/** Offline agreement metric only; it is not a win-rate or proof of strategic quality. */
export function evaluateStrategyOnReviewedCases(cases: StrategyEvaluationCase[]): StrategyEvaluationReport {
  let top1Matches = 0, top3Matches = 0, skippedNoRecommendation = 0, sampleCount = 0;
  for (const item of cases) {
    if (!item.humanChosenCardKey.trim()) continue;
    const ranked = recommend(item.state)
      .map(result => result.title.match(/^(.+?) \(\d+ iksir\)$/)?.[1])
      .filter((name): name is string => Boolean(name));
    const chosen = item.state.ownHand.find(card => card.key === item.humanChosenCardKey);
    if (!chosen) continue;
    sampleCount++;
    if (!ranked.length) { skippedNoRecommendation++; continue; }
    if (ranked[0] === chosen.name) top1Matches++;
    if (ranked.slice(0, 3).includes(chosen.name)) top3Matches++;
  }
  const denominator = sampleCount - skippedNoRecommendation;
  return {
    sampleCount, top1Matches, top3Matches, skippedNoRecommendation,
    top1Agreement: denominator ? top1Matches / denominator : 0,
    top3Agreement: denominator ? top3Matches / denominator : 0
  };
}
