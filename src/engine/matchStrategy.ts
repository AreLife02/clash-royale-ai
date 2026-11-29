import { cardsByKey } from '../data/catalog';
import type { ReplayExample } from '../learning/types';
import { trackOpponent } from './opponent';
import { recommendWithExamples } from './recommend';
import type { OpponentTracking } from './opponent';
import type { MatchSnapshot } from './matchStateTypes';
import type { Card, MatchState, Recommendation } from './types';

export type MatchStrategyAnalysis = {
  recommendations: Recommendation[];
  opponentCycle: OpponentTracking;
  elixirAdvantage: number | null;
  activeThreats: string[];
  possibleOpponentHand: string[];
  warnings: string[];
  ready: boolean;
};

/** Converts a merged match snapshot into strategy inputs without guessing stale or missing values. */
export function analyzeMatchSnapshot(
  snapshot: MatchSnapshot,
  examples: readonly ReplayExample[] = [],
  pressure: MatchState['pressure'] = 'medium'
): MatchStrategyAnalysis {
  const warnings = [...snapshot.warnings];
  const fresh = (value: { freshness: string; value: number | null }) =>
    value.freshness === 'current' || value.freshness === 'aging' ? value.value : null;
  const ownElixir = fresh(snapshot.ownElixir);
  const ownHandKeys = snapshot.ownHand.freshness === 'current' || snapshot.ownHand.freshness === 'aging'
    ? snapshot.ownHand.value : null;
  const opponentElixir = fresh(snapshot.opponentElixir);
  if (ownElixir === null) warnings.push('Güncel kendi iksir verisi yok; hamle önerisi üretilemedi.');
  if (!ownHandKeys) warnings.push('Güncel el bilgisi yok; hamle önerisi üretilemedi.');
  if (snapshot.opponentElixir.value !== null && opponentElixir === null) {
    warnings.push('Rakip iksiri gözlemi eski; iksir avantajı hesaplamasına alınmadı.');
  }

  const opponentCycle = trackOpponent(snapshot.opponentPlayedCards);
  warnings.push(...opponentCycle.errors);
  if (snapshot.opponentPlayedCards.length < 4) warnings.push('Rakip kart döngüsü için en az 4 doğrulanmış oynanış gerekir.');

  const activeThreats = snapshot.units
    .filter(unit => unit.side === 'opponent' && unit.freshness !== 'stale')
    .map(unit => unit.cardKey);
  const ownHand = (ownHandKeys ?? []).map(key => cardsByKey.get(key)).filter((card): card is Card => Boolean(card));
  const opponentKnownCards = snapshot.opponentKnownCards.map(key => cardsByKey.get(key)).filter((card): card is Card => Boolean(card));
  const opponentThreats = [...new Set(activeThreats)].map(key => cardsByKey.get(key)).filter((card): card is Card => Boolean(card));
  const opponentPossibleCards = opponentCycle.possiblyInHand.map(key => cardsByKey.get(key)).filter((card): card is Card => Boolean(card));
  const ready = ownElixir !== null && ownHand.length > 0;
  let recommendations: Recommendation[];
  if (!ready) {
    recommendations = [{
      title: 'Maç verisi bekleniyor', confidence: 0,
      reasoning: ['Güncel iksir ve el bilgisi geldiğinde strateji motoru hamleleri puanlayacak.'],
      warning: 'Eksik veya eski gözlemden hamle uydurulmaz.'
    }];
  } else {
    const state: MatchState = {
      mode: '1v1', ownElixir, opponentElixir,
      ownTowerHp: snapshot.towers.own.value?.hp ?? null,
      opponentTowerHp: snapshot.towers.opponent.value?.hp ?? null,
      ownHand, opponentKnownCards, opponentPlayedCards: snapshot.opponentPlayedCards, opponentPossibleCards, opponentThreats, ownDeck: ownHand,
      phase: snapshot.phase, pressure
    };
    recommendations = recommendWithExamples(state, examples);
  }
  const elixirAdvantage = ownElixir !== null && opponentElixir !== null ? ownElixir - opponentElixir : null;
  return { recommendations, opponentCycle, elixirAdvantage, activeThreats, possibleOpponentHand: opponentCycle.possiblyInHand, warnings, ready };
}
