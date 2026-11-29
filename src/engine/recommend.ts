import type { MatchState, Recommendation, Card } from './types';
import { counterHint } from './matchup';
import { predictFromExamples } from '../learning/imitation';
import type { ReplayExample } from '../learning/types';

function scoreCard(card: Card, state: MatchState): number {
  let score = 0;
  const advantage = state.opponentElixir === null ? null : state.ownElixir - state.opponentElixir;
  if (card.role === 'defense' && state.pressure === 'high') score += 4;
  if (card.role === 'spell' && state.pressure !== 'low') score += 1;
  if (card.role === 'win-condition' && state.pressure === 'low') score += 2;
  if (advantage !== null && card.role === 'support' && advantage >= 2) score += 2;
  if (advantage !== null && card.role === 'tank' && advantage >= 3) score += 2;
  if (card.elixir > state.ownElixir) score -= 100;
  if (state.phase === 'double' || state.phase === 'triple') {
    if (card.role === 'win-condition' || card.role === 'support') score += 1;
  }
  // Deck knowledge is not a live threat; only currently tracked units are scored as threats.
  for (const threat of state.opponentThreats ?? []) {
    score += Math.max(-1, Math.min(2, counterHint(card, threat).score));
  }
  // Cards known to have cycled back into the opponent's hand are weaker evidence than live units.
  for (const possibleCard of state.opponentPossibleCards ?? []) {
    score += Math.max(-0.5, Math.min(1, counterHint(card, possibleCard).score * 0.5));
  }
  return score;
}

/** Transparent baseline heuristic; it is not a trained professional-level model. */
export function recommend(state: MatchState): Recommendation[] {
  const ranked = [...state.ownHand].map(card => ({ card, score: scoreCard(card, state) }))
    .filter(item => item.score > -50).sort((a, b) => b.score - a.score);
  if (!ranked.length) return [{
    title: 'Bekle ve iksir biriktir', confidence: 0.55,
    reasoning: ['Şu anki elde mevcut iksirle oynanabilecek uygun kart yok.'],
    warning: 'Bu öneri basit bir başlangıç kuralıdır; gerçek maç bağlamı olmadan kesin karar vermez.'
  }];

  return ranked.slice(0, 3).map(({ card, score }) => {
    const threatReasons = (state.opponentThreats ?? []).flatMap(threat => counterHint(card, threat).reasons).slice(0, 2);
    const handReasons = (state.opponentPossibleCards ?? []).flatMap(threat => counterHint(card, threat).reasons.map(reason => 'Rakibin elinde olabilecek ' + threat.name + ': ' + reason)).slice(0, 1);
    const elixirReason = state.opponentElixir === null
      ? 'Kendi iksirin: ' + state.ownElixir + '; rakip iksiri bilinmiyor, iksir avantajı puanlanmadı.'
      : 'İksir durumu: biz ' + state.ownElixir + ', rakip ' + state.opponentElixir + ' (fark ' + (state.ownElixir - state.opponentElixir >= 0 ? '+' : '') + (state.ownElixir - state.opponentElixir) + ').';
    return {
      title: card.name + ' (' + card.elixir + ' iksir)',
      confidence: Math.max(0.3, Math.min(0.82, 0.48 + score * 0.06)),
      reasoning: [
        'Kart rolü: ' + card.role + '.',
        elixirReason,
        state.phase === 'unknown' ? 'Maç aşaması bilinmiyor; aşamaya özel bonus uygulanmadı.' : 'Maç aşaması: ' + state.phase + '.',
        ...threatReasons,
        ...handReasons,
        state.pressure === 'high' ? 'Rakip baskısı yüksek: savunma önceliği değerlendirildi.' : 'Baskı seviyesi düşük/orta: tempo ve kaynak dengesi değerlendirildi.'
      ],
      warning: 'Başlangıç sezgiseli: profesyonel oyuncu performansı veya kazanma garantisi değildir.'
    };
  });
}

/** Uses replay-derived labelled decisions only when the replay phase can be compared safely. */
export function recommendWithExamples(state: MatchState, examples: readonly ReplayExample[]): Recommendation[] {
  const baseline = recommend(state);
  if (!examples.length || state.phase === 'unknown') return baseline;
  const learned = predictFromExamples({
    ownElixir: state.ownElixir, opponentElixir: state.opponentElixir, phase: state.phase,
    opponentCards: state.opponentKnownCards.map(card => card.key),
    opponentPlayedCards: state.opponentPlayedCards,
    ownHand: state.ownHand.map(card => card.key)
  }, examples);
  if (!learned) return baseline;
  const card = state.ownHand.find(item => item.key === learned.cardKey && item.elixir <= state.ownElixir);
  if (!card) return baseline;
  const learnedRecommendation: Recommendation = {
    title: 'Öğrenilmiş örnek: ' + card.name + ' (' + card.elixir + ' iksir)',
    confidence: Math.max(0, Math.min(1, learned.confidence)),
    reasoning: [
      learned.explanation,
      'Benzer kararların ortalama yerleşimi: X ' + learned.x + '%, Y ' + learned.y + '%.',
      'Eşleşen etiketli örnek sayısı: ' + learned.neighbors + '.'
    ],
    warning: 'Bu öneri yalnızca içe aktarılan/etiketlenen maç örneklerinden gelir; profesyonel performans garantisi değildir.'
  };
  return [learnedRecommendation, ...baseline.filter(item => !item.title.startsWith(card.name)).slice(0, 2)];
}
