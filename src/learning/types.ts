export type ReplaySourceKind = 'professional-match' | 'deck-gameplay' | 'multi-archetype';
export type Archetype = 'hog-2.6' | 'log-bait' | 'x-bow' | 'golem' | 'lava-loon' | 'miner-control' | 'graveyard' | 'royal-giant' | 'pekka-bridge-spam' | 'general';
export type ReplaySource = {
  id: string; title: string; url: string; videoId: string; channel: string;
  kind: ReplaySourceKind; players: string[]; archetypes: Archetype[];
  publishedAt: string; durationSeconds?: number; language: string;
  quality: 'official' | 'creator'; notes: string;
};
export type ReplayEventType = 'card-play' | 'tower-damage' | 'tower-destroyed' | 'phase-change' | 'match-result';
export type ReplayEvent = {
  id: string; sourceId: string; matchId: string; timestampMs: number;
  type: ReplayEventType; player: 'blue' | 'red'; cardKey?: string;
  elixirBefore?: number; lane?: 'left' | 'right' | 'middle';
  target?: 'left-tower' | 'right-tower' | 'king-tower'; amount?: number;
  phase?: 'single' | 'double' | 'triple' | 'overtime';
  result?: 'win' | 'loss' | 'draw'; annotation: 'human-verified' | 'machine-proposed';
};
export type ReplayImportReport = { events: ReplayEvent[]; errors: string[]; warnings: string[] };
