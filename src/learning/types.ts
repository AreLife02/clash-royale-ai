export type MatchPhase = 'single' | 'double' | 'triple' | 'overtime';

export type ReplayObservation = {
  ownElixir: number;
  /** Null means the opponent's elixir was not verified in this frame. */
  opponentElixir: number | null;
  phase: MatchPhase;
  /** Cards confirmed as belonging to the opponent's deck. */
  opponentCards: string[];
  /** Cards explicitly confirmed as played by the opponent, in chronological order. */
  opponentPlayedCards?: string[];
  /** Cards confirmed in the player's hand. */
  ownHand: string[];
};

export type ReplayAction = { cardKey: string; x: number; y: number };
export type ReplayExample = {
  id: string;
  sourcePlayer: string;
  videoName: string;
  timestampSeconds: number;
  frameAssetId?: string;
  observation: ReplayObservation;
  action: ReplayAction;
  notes: string;
  createdAt: string;
};
export type ReplayDataset = { schemaVersion: 1; examples: ReplayExample[] };
export type LearnedAction = {
  cardKey: string;
  x: number;
  y: number;
  confidence: number;
  neighbors: number;
  explanation: string;
};
