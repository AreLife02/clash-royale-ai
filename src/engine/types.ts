export type CardType = 'troop' | 'spell' | 'building';
export type Rarity = 'common' | 'rare' | 'epic' | 'legendary' | 'champion';
export type CardRole = 'win-condition' | 'tank' | 'support' | 'spell' | 'building' | 'defense' | 'swarm' | 'unclassified';
export type CardTag = 'flying' | 'targets-air' | 'ground' | 'tank' | 'single-target' | 'area' | 'ranged' | 'reset' | 'building' | 'defense' | 'spell';
export type CatalogCard = { key: string; id: number; nameEn: string; elixir: number; type: CardType; rarity: Rarity; arena: number; hasEvolution: boolean; special: boolean };
export type Card = CatalogCard & { name: string; role: CardRole; tags: CardTag[] };
export type CardTraits = { role: CardRole; tags: CardTag[] };
export type MatchState = {
  mode: '1v1';
  ownElixir: number;
  /** Null means not observed; strategy must not invent an estimate. */
  opponentElixir: number | null;
  ownTowerHp: number | null;
  opponentTowerHp: number | null;
  ownHand: Card[];
  opponentKnownCards: Card[];
  /** Confirmed opponent plays in chronological order. */
  opponentPlayedCards?: string[];
  /** Seen cards inferred to have cycled back into the opponent's hand. */
  opponentPossibleCards?: Card[];
  /** Currently tracked opponent units, not merely cards known to be in the deck. */
  opponentThreats?: Card[];
  ownDeck: Card[];
  phase: 'single' | 'double' | 'triple' | 'overtime' | 'unknown';
  pressure: 'low' | 'medium' | 'high';
};
export type Recommendation = { title: string; confidence: number; reasoning: string[]; warning?: string };
