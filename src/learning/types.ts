export type MatchPhase = 'single' | 'double' | 'triple' | 'overtime';

export type ReplayObservation = {
  ownElixir: number;
  /** Null means the opponent's elixir was not verified in this frame. */
  opponentElixir: number | null;
  phase: MatchPhase;
  /** Cards the annotator has confirmed are visible in the opponent's deck. */
  opponentCards: string[];
  /** Cards the annotator has confirmed are in the player's hand. */
  ownHand: string[];
};

export type ReplayAction = {
  cardKey: string;
  /** Normalized arena coordinates, 0..100. */
  x: number;
  y: number;
};

export type ReplayExample = {
  id: string;
  sourcePlayer: string;
  videoName: string;
  timestampSeconds: number;
  /** Optional IndexedDB key for a locally captured frame image. */
  frameAssetId?: string;
  observation: ReplayObservation;
  action: ReplayAction;
  notes: string;
  createdAt: string;
};

export type ReplayDataset = {
  schemaVersion: 1;
  examples: ReplayExample[];
};

export type LearnedAction = {
  cardKey: string;
  x: number;
  y: number;
  confidence: number;
  neighbors: number;
  explanation: string;
};
