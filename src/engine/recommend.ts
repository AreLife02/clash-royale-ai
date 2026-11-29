import type { MatchState, Recommendation, Card } from './types';

function scoreCard(card: Card, state: MatchState): number {
  let score = 0;
  const elixirAdvantage = state.ownElixir - state.opponentElixir;

  if (card.role === 'defense' && state.pressure === 'high') score += 4;
  if (card.role === 'spell' && state.pressure !== 'low') score += 1;
  if (card.role === 'win-condition' && state.pressure === 'low') score += 2;
  if (card.role === 'support' && elixirAdvantage >= 2) score += 2;
  if (card.role === 'tank' && elixirAdvantage >= 3) score += 2;
  if (card.elixir > state.ownElixir) score -= 100;
  if (state.phase === 'double' || state.phase === 'triple') {
    if (card.role === 'win-condition' || card.role === 'support') score += 1;
  }
  if (state.opponentKnownCards.some(c => c.tags.includes('flying')) && card.tags.includes('targets-air')) score += 2;
  return score;
}

/**
 * Baseline heuristic only. It is not a trained professional-level model.
 * Replace/extend with matchup data, verified card stats and replay-derived policies.
 */
export function recommend(state: MatchState): Recommendation[] {
  const ranked = [...state.ownHand]
    .map(card => ({ card, score: scoreCard(card, state) }))
    .filter(x => x.score > -50)
    .sort((a, b) => b.score - a.score);

  if (!ranked.length) {
    return [{
      title: 'Bekle ve iksir biriktir',
      confidence: 0.55,
      reasoning: ['Şu anki elde mevcut iksirle oynanabilecek uygun kart yok.'],
      warning: 'Bu öneri basit bir başlangıç kuralıdır; gerçek maç bağlamı olmadan kesin karar vermez.'
    }];
  }

  return ranked.slice(0, 3).map(({ card, score }) => ({
    title: `${card.name} (${card.elixir} iksir)`,
    confidence: Math.max(0.35, Math.min(0.82, 0.48 + score * 0.06)),
    reasoning: [
      `Kart rolü: ${card.role}.`,
      `Mevcut iksir: ${state.ownElixir}; rakip tahmini: ${state.opponentElixir}.`,
      state.pressure === 'high' ? 'Rakip baskısı yüksek: savunma önceliği değerlendirildi.' : 'Baskı seviyesi düşük/orta: tempo ve kaynak dengesi değerlendirildi.'
    ],
    warning: 'Başlangıç sezgiseli: profesyonel oyuncu performansı veya kazanma garantisi değildir.'
  }));
}
