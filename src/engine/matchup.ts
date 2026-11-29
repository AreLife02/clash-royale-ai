import type { Card } from './types';
import { DECK_SIZE } from './cycle';

export type Hint = { score: number; reasons: string[] };

/**
 * Bir kartın rakip karta karşı kaba değerlendirmesi. Yalnızca elle verilmiş etiketlere dayanır
 * (cardTraits.ts); rolü bilinmeyen kartlar için olumsuz yargı verilmez. Sezgiseldir, kesin sonuç değildir.
 */
export function counterHint(card: Card, opponent: Card): Hint {
  const reasons: string[] = [];
  let score = 0;
  const classified = card.role !== 'unclassified';

  if (opponent.tags.includes('flying')) {
    if (card.tags.includes('targets-air')) {
      score += 2;
      reasons.push(`${card.name} havadaki ${opponent.name} kartına saldırabilir.`);
    } else if (classified && card.type === 'troop') {
      score -= 1;
      reasons.push(`${card.name} havadaki ${opponent.name} kartına saldıramaz.`);
    }
  }
  if (opponent.role === 'swarm' && card.tags.includes('area')) {
    score += 1;
    reasons.push(`${card.name} alan hasarıyla ${opponent.name} sürüsüne karşı iyi olabilir.`);
  }
  return { score, reasons };
}

export type DeckProfile = {
  size: number;
  averageElixir: number;
  /** En ucuz 4 kartın toplam iksiri (döngü hızı göstergesi). */
  cheapestFourCost: number;
  byType: Record<Card['type'], number>;
  /** Rolü elle sınıflandırılmış kart sayısı. */
  classified: number;
  warnings: string[];
  /** Tank + destek gibi basit sinerji notları (sezgisel). */
  synergies: string[];
};

/** Deste özeti. Uyarılar yalnızca sınıflandırılmış kartlara dayanır ve bunu metinde belirtir. */
export function profileDeck(deck: readonly Card[]): DeckProfile {
  const sorted = deck.map(c => c.elixir).sort((a, b) => a - b);
  const byType: DeckProfile['byType'] = { troop: 0, spell: 0, building: 0 };
  deck.forEach(c => byType[c.type]++);
  const classified = deck.filter(c => c.role !== 'unclassified').length;
  const note = `(${classified}/${deck.length} kart sınıflandırılmış)`;
  const warnings: string[] = [];

  if (deck.length !== DECK_SIZE) warnings.push(`Deste ${DECK_SIZE} kart olmalı, şu an ${deck.length}.`);
  if (!deck.some(c => c.tags.includes('targets-air')))
    warnings.push(`Havaya saldırabildiği bilinen kart yok ${note}.`);
  if (!deck.some(c => c.role === 'win-condition')) warnings.push(`Kule hedefleyen ana kart (win condition) yok ${note}.`);
  if (byType.spell === 0) warnings.push('Destede büyü yok.');

  const synergies: string[] = [];
  const tanks = deck.filter(c => c.tags.includes('tank'));
  const supports = deck.filter(c => c.role === 'support');
  if (tanks.length && supports.length)
    synergies.push(`${tanks.map(c => c.name).join(', ')} önde giderken ${supports.map(c => c.name).join(', ')} arkadan destek verebilir.`);

  return {
    size: deck.length,
    averageElixir: deck.length ? deck.reduce((s, c) => s + c.elixir, 0) / deck.length : 0,
    cheapestFourCost: sorted.slice(0, 4).reduce((s, e) => s + e, 0),
    byType,
    classified,
    warnings,
    synergies
  };
}
