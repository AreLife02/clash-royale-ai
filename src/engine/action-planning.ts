import type { Card } from './types';
import type { LiveGameState, NormalizedPoint } from './live-state';

export type PlannedAction = { kind: 'play-card' | 'wait'; cardKey: string | null; position: NormalizedPoint | null; confidence: number; reasoning: string[]; executable: boolean };

export function planFirstSafeAction(state: LiveGameState, cards: readonly Card[], minimumConfidence = 0.75): PlannedAction {
  const known = new Map(cards.map(card => [card.key, card]));
  const candidates = state.self.hand.filter(slot => slot.cardKey && known.has(slot.cardKey) && slot.confidence.score >= minimumConfidence);
  const selected = candidates[0];
  if (!selected || state.self.elixir.value === null || state.self.elixir.value < known.get(selected.cardKey!)!.elixir) {
    return { kind: 'wait', cardKey: null, position: null, confidence: 0.9, reasoning: ['El veya iksir güvenilir değil; otomatik hamle üretilmedi.'], executable: false };
  }
  const card = known.get(selected.cardKey!)!;
  return { kind: 'play-card', cardKey: card.key, position: { x: 0.5, y: 0.62 }, confidence: Math.min(selected.confidence.score, 0.8), reasoning: ['İlk güvenli karar prototipi: bilinen eldeki oynanabilir kart seçildi.', 'Koordinat stratejik yerleşim modeli değildir; yalnızca simülasyon içindir.'], executable: false };
}
