/**
 * Kart döngüsü. Kural (Clash Royale destek sayfası): oynanan kart, 4 kart daha oynanana kadar ele dönmez.
 * Model: elde 4 kart, sırada 4 kart. Oynanan kartın yerine sıranın başındaki kart gelir,
 * oynanan kart sıranın sonuna gider.
 */
export const HAND_SIZE = 4;
export const DECK_SIZE = 8;

export type CycleState = {
  /** Eldeki 4 kart (anahtarlar). */
  readonly hand: readonly string[];
  /** Sıradaki 4 kart; ilk eleman, bir sonraki oynanışta ele gelir. */
  readonly queue: readonly string[];
};

/** Geçerli bir döngü durumu oluşturur; 4+4 farklı kart yoksa hata fırlatır. */
export function createCycle(hand: readonly string[], queue: readonly string[]): CycleState {
  if (hand.length !== HAND_SIZE) throw new Error(`El ${HAND_SIZE} kart olmalı (${hand.length} verildi).`);
  if (queue.length !== DECK_SIZE - HAND_SIZE)
    throw new Error(`Sıra ${DECK_SIZE - HAND_SIZE} kart olmalı (${queue.length} verildi).`);
  if (new Set([...hand, ...queue]).size !== DECK_SIZE) throw new Error('Destedeki 8 kart birbirinden farklı olmalı.');
  return { hand: [...hand], queue: [...queue] };
}

/** Eldeki bir kartı oynar; yeni durumu döndürür. Kart elde değilse hata fırlatır. */
export function playCard(state: CycleState, key: string): CycleState {
  const i = state.hand.indexOf(key);
  if (i < 0) throw new Error(`"${key}" elde değil, oynanamaz.`);
  const [incoming, ...rest] = state.queue;
  const hand = [...state.hand];
  hand[i] = incoming;
  return { hand, queue: [...rest, key] };
}

/** Sıradaki ilk kart (bir sonraki oynanışta ele gelecek kart). */
export function nextCard(state: CycleState): string {
  return state.queue[0];
}

/** Kartın tekrar oynanabilmesi için kaç kart daha oynanması gerekir (elde ise 0). Destede değilse null. */
export function playsUntilInHand(state: CycleState, key: string): number | null {
  if (state.hand.includes(key)) return 0;
  const i = state.queue.indexOf(key);
  return i < 0 ? null : i + 1;
}

/** Kartın tekrar oynanabilmesi için en ucuz yoldan döngü maliyeti: diğer kartlardan en ucuz 4'ünün toplamı. */
export function fourCardCycleCost(deckElixir: Readonly<Record<string, number>>, key: string): number {
  const others = Object.entries(deckElixir).filter(([k]) => k !== key).map(([, e]) => e).sort((a, b) => a - b);
  if (others.length < HAND_SIZE) throw new Error('Döngü maliyeti için destede en az 5 kart olmalı.');
  return others.slice(0, HAND_SIZE).reduce((s, e) => s + e, 0);
}
