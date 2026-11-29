export type ObservationSource = 'manual' | 'vision';
export type MatchPhase = 'single' | 'double' | 'triple' | 'overtime' | 'unknown';
export type TowerSide = 'own' | 'opponent';
export type UnitObservation = {
  id: string;
  cardKey: string;
  side: TowerSide;
  x: number;
  y: number;
  observedAtSeconds: number;
  confidence: number;
};
export type TowerObservation = {
  side: TowerSide;
  hp: number;
  maxHp: number;
  observedAtSeconds: number;
  confidence: number;
};
export type MatchObservation = {
  id: string;
  observedAt: string;
  timestampSeconds: number;
  source: ObservationSource;
  confidence: number;
  ownElixir?: number;
  opponentElixir?: number | null;
  ownHand?: string[] | null;
  ownPlayedCards?: string[];
  opponentPlayedCards?: string[];
  /** Cards confirmed as belonging to the opponent's deck, even if not yet played. */
  opponentKnownCards?: string[];
  towers?: TowerObservation[];
  units?: UnitObservation[];
  phase?: MatchPhase;
};
export type TrackedValue<T> = {
  value: T | null;
  observedAt: string | null;
  ageSeconds: number | null;
  freshness: 'current' | 'aging' | 'stale' | 'unknown';
  confidence: number | null;
};
export type TrackedUnit = UnitObservation & { ageSeconds: number; freshness: 'current' | 'aging' | 'stale' };
export type MatchSnapshot = {
  elapsedSeconds: number | null;
  phase: MatchPhase;
  observationCount: number;
  ownElixir: TrackedValue<number>;
  opponentElixir: TrackedValue<number>;
  ownHand: TrackedValue<string[]>;
  ownPlayedCards: string[];
  opponentPlayedCards: string[];
  opponentKnownCards: string[];
  opponentUnseenDeckSlots: number;
  towers: Record<TowerSide, TrackedValue<{ hp: number; maxHp: number }>>;
  units: TrackedUnit[];
  warnings: string[];
};
