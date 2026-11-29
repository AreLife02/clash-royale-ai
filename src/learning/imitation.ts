import type { LearnedAction, ReplayExample, ReplayObservation } from './types';

const MAX_MATCH_DISTANCE = 0.8;

/**
 * Transparent nearest-neighbour imitation baseline.
 * This retrieves similar labelled decisions; it is not a neural network and
 * does not claim professional-level play. Distant examples are rejected
 * instead of forcing an unrelated action into the recommendation.
 */
export function predictFromExamples(
  observation: ReplayObservation,
  examples: readonly ReplayExample[],
  limit = 5
): LearnedAction | null {
  if (examples.length === 0) return null;

  const scored = examples.map(example => ({
    example,
    distance: stateDistance(observation, example.observation)
  })).sort((a, b) => a.distance - b.distance).slice(0, Math.max(1, limit));

  const nearestDistance = scored[0]?.distance ?? Number.POSITIVE_INFINITY;
  if (nearestDistance > MAX_MATCH_DISTANCE) return null;

  const weights = new Map<string, { weight: number; x: number; y: number; count: number }>();
  for (const item of scored) {
    const key = item.example.action.cardKey;
    const weight = 1 / (0.15 + item.distance);
    const current = weights.get(key) ?? { weight: 0, x: 0, y: 0, count: 0 };
    current.weight += weight;
    current.x += item.example.action.x * weight;
    current.y += item.example.action.y * weight;
    current.count += 1;
    weights.set(key, current);
  }

  const ranked = [...weights.entries()].sort((a, b) => b[1].weight - a[1].weight);
  const [cardKey, best] = ranked[0];
  const totalWeight = ranked.reduce((sum, item) => sum + item[1].weight, 0);
  const consensus = totalWeight > 0 ? best.weight / totalWeight : 0;
  // This is a conservative heuristic score, not a calibrated win probability.
  const support = Math.min(1, Math.sqrt(best.count / 3));
  const similarity = Math.max(0, 1 - nearestDistance / MAX_MATCH_DISTANCE);
  const confidence = consensus * support * (0.5 + 0.5 * similarity);

  return {
    cardKey,
    x: Math.round(best.x / best.weight),
    y: Math.round(best.y / best.weight),
    confidence,
    neighbors: best.count,
    explanation: `${scored.length} etiketli karar karşılaştırıldı; en yakın durum farkı ${nearestDistance.toFixed(2)}. Güven skoru benzerlik ve örnek desteğine göre düşürülür.`
  };
}

function stateDistance(a: ReplayObservation, b: ReplayObservation): number {
  const opponentElixirDistance = a.opponentElixir === null || b.opponentElixir === null
    ? 0
    : Math.abs(a.opponentElixir - b.opponentElixir);
  const elixirDistance = (Math.abs(a.ownElixir - b.ownElixir) + opponentElixirDistance) / 20;
  const phaseDistance = a.phase === b.phase ? 0 : 0.25;
  const opponentDistance = setDistance(a.opponentCards, b.opponentCards) * 0.35;
  const handDistance = setDistance(a.ownHand, b.ownHand) * 0.25;
  const playHistoryDistance = sequenceDistance((a.opponentPlayedCards ?? []).slice(-4), (b.opponentPlayedCards ?? []).slice(-4)) * 0.2;
  return elixirDistance + phaseDistance + opponentDistance + handDistance + playHistoryDistance;
}

function setDistance(left: readonly string[], right: readonly string[]): number {
  const a = new Set(left);
  const b = new Set(right);
  const union = new Set([...a, ...b]);
  if (union.size === 0) return 0;
  let intersection = 0;
  a.forEach(value => { if (b.has(value)) intersection += 1; });
  return 1 - intersection / union.size;
}


function sequenceDistance(left: readonly string[], right: readonly string[]): number {
  const length = Math.max(left.length, right.length);
  if (length === 0) return 0;
  let mismatches = 0;
  for (let index = 0; index < length; index += 1) {
    if (left[index] !== right[index]) mismatches += 1;
  }
  return mismatches / length;
}
