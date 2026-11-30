import type { Card } from './types';

export const LIVE_GAME_STATE_SCHEMA_VERSION = 1;
export const HAND_SIZE = 4;

export type LivePlayer = 'self' | 'opponent';
export type ObservationStatus = 'observed' | 'inferred' | 'unknown';
export type ObservationSource = 'vision' | 'replay-event' | 'manual' | 'derived';
export type LivePhase = 'single' | 'double' | 'triple' | 'overtime' | 'unknown';
export type Lane = 'left' | 'right' | 'middle' | 'unknown';

export type Confidence = {
  score: number;
  source: ObservationSource;
  status: ObservationStatus;
};

export type NormalizedPoint = {
  /** Arena coordinates normalized to 0..1; origin is the top-left of the game board. */
  x: number;
  y: number;
};

export type ResourceEstimate = Confidence & {
  value: number | null;
  observedAtMs: number | null;
};

export type HandSlot = {
  slotIndex: 0 | 1 | 2 | 3;
  cardKey: string | null;
  confidence: Confidence;
  observedAtMs: number | null;
};

export type CardPlayObservation = {
  id: string;
  player: LivePlayer;
  cardKey: string | null;
  timestampMs: number;
  position: NormalizedPoint | null;
  lane: Lane;
  confidence: Confidence;
};

export type CycleState = {
  knownCardKeys: string[];
  recentPlays: CardPlayObservation[];
  nextCardKey: string | null;
  possiblyInHand: string[];
  unseenSlots: number;
  errors: string[];
};

export type TowerState = {
  leftHp: number | null;
  rightHp: number | null;
  kingHp: number | null;
  confidence: Confidence;
  observedAtMs: number | null;
};

export type UnitObservation = {
  id: string;
  player: LivePlayer;
  cardKey: string | null;
  position: NormalizedPoint | null;
  hpRatio: number | null;
  targetId: string | null;
  lane: Lane;
  confidence: Confidence;
  observedAtMs: number;
};

export type LivePlayerState = {
  hand: HandSlot[];
  elixir: ResourceEstimate;
  tower: TowerState;
  cycle: CycleState;
  deckCardKeys: string[];
};

export type LiveGameState = {
  schemaVersion: typeof LIVE_GAME_STATE_SCHEMA_VERSION;
  matchId: string | null;
  capturedAtMs: number;
  elapsedMs: number | null;
  phase: LivePhase;
  self: LivePlayerState;
  opponent: LivePlayerState;
  units: UnitObservation[];
  recentPlays: CardPlayObservation[];
  lastAction: CardPlayObservation | null;
  unknowns: string[];
};

const unknownConfidence = (): Confidence => ({ score: 0, source: 'derived', status: 'unknown' });

const unknownResource = (): ResourceEstimate => ({
  ...unknownConfidence(),
  value: null,
  observedAtMs: null
});

const unknownTower = (): TowerState => ({
  leftHp: null,
  rightHp: null,
  kingHp: null,
  confidence: unknownConfidence(),
  observedAtMs: null
});

const emptyCycle = (): CycleState => ({
  knownCardKeys: [],
  recentPlays: [],
  nextCardKey: null,
  possiblyInHand: [],
  unseenSlots: 8,
  errors: []
});

const unknownPlayer = (): LivePlayerState => ({
  hand: Array.from({ length: HAND_SIZE }, (_, slotIndex) => ({
    slotIndex: slotIndex as 0 | 1 | 2 | 3,
    cardKey: null,
    confidence: unknownConfidence(),
    observedAtMs: null
  })),
  elixir: unknownResource(),
  tower: unknownTower(),
  cycle: emptyCycle(),
  deckCardKeys: []
});

/** Creates an honest initial state; unknown fields are never filled with guesses. */
export function createUnknownLiveGameState(matchId: string | null = null, capturedAtMs = 0): LiveGameState {
  if (!Number.isSafeInteger(capturedAtMs) || capturedAtMs < 0) {
    throw new Error('capturedAtMs sıfır veya pozitif güvenli bir tam sayı olmalı.');
  }
  return {
    schemaVersion: LIVE_GAME_STATE_SCHEMA_VERSION,
    matchId,
    capturedAtMs,
    elapsedMs: null,
    phase: 'unknown',
    self: unknownPlayer(),
    opponent: unknownPlayer(),
    units: [],
    recentPlays: [],
    lastAction: null,
    unknowns: [
      'Maç ekranı henüz analiz edilmedi.',
      'El, deste, iksir, birlikler ve kule canları görüntüden doğrulanmadı.'
    ]
  };
}

/** Runtime guard for normalized arena coordinates used by vision and control layers. */
export function isNormalizedPoint(point: NormalizedPoint | null): point is NormalizedPoint {
  return point !== null && Number.isFinite(point.x) && Number.isFinite(point.y) &&
    point.x >= 0 && point.x <= 1 && point.y >= 0 && point.y <= 1;
}

/** Validates only invariants owned by this state model; it does not claim the state is complete. */
export function validateLiveGameState(state: LiveGameState): string[] {
  const errors: string[] = [];
  if (state.schemaVersion !== LIVE_GAME_STATE_SCHEMA_VERSION) errors.push('Desteklenmeyen canlı durum şema sürümü.');
  if (!Number.isSafeInteger(state.capturedAtMs) || state.capturedAtMs < 0) errors.push('capturedAtMs geçersiz.');
  if (state.elapsedMs !== null && (!Number.isFinite(state.elapsedMs) || state.elapsedMs < 0)) errors.push('elapsedMs geçersiz.');
  for (const player of [state.self, state.opponent]) {
    if (player.hand.length !== HAND_SIZE) errors.push('Oyuncu eli tam olarak dört slot içermeli.');
    if (player.elixir.value !== null && (!Number.isFinite(player.elixir.value) || player.elixir.value < 0 || player.elixir.value > 10)) {
      errors.push('İksir değeri 0 ile 10 arasında olmalı.');
    }
  }
  for (const unit of state.units) {
    if (unit.position !== null && !isNormalizedPoint(unit.position)) errors.push(`Birlik konumu geçersiz: ${unit.id}`);
    if (unit.hpRatio !== null && (!Number.isFinite(unit.hpRatio) || unit.hpRatio < 0 || unit.hpRatio > 1)) errors.push(`Birlik can oranı geçersiz: ${unit.id}`);
  }
  return errors;
}

/** Narrows a catalog card list to known cards in a live hand without inventing unknown slots. */
export function resolveKnownHand(slots: readonly HandSlot[], cards: readonly Card[]): Card[] {
  const byKey = new Map(cards.map(card => [card.key, card]));
  return slots.flatMap(slot => slot.cardKey ? [byKey.get(slot.cardKey)].filter((card): card is Card => Boolean(card)) : []);
}
