export type CardType = 'troop' | 'spell' | 'building';
export type Rarity = 'common' | 'rare' | 'epic' | 'legendary' | 'champion';

/** Elle verilmiş strateji rolü. 'unclassified' = henüz doğrulanmış rol yok. */
export type CardRole =
  | 'win-condition' | 'tank' | 'support' | 'spell' | 'building' | 'defense' | 'swarm'
  | 'unclassified';

/**
 * 'flying'      : kart havada hareket eder.
 * 'targets-air' : kart havadaki hedefe saldırabilir.
 */
export type CardTag =
  | 'flying' | 'targets-air' | 'ground' | 'tank' | 'single-target' | 'area'
  | 'ranged' | 'reset' | 'building' | 'defense' | 'spell';

/** Kaynak veriden (RoyaleAPI cr-api-data) gelen alanlar. */
export type CatalogCard = {
  key: string;
  id: number;
  nameEn: string;
  elixir: number;
  type: CardType;
  rarity: Rarity;
  arena: number;
  hasEvolution: boolean;
  special: boolean;
};

/** Katalog kartı + gösterim adı + elle verilmiş rol ve etiketler. */
export type Card = CatalogCard & {
  name: string;
  role: CardRole;
  tags: CardTag[];
};

export type CardTraits = { role: CardRole; tags: CardTag[] };

export type MatchState = {
  mode: '1v1';
  ownElixir: number;
  opponentElixir: number;
  ownTowerHp: number;
  opponentTowerHp: number;
  ownHand: Card[];
  opponentKnownCards: Card[];
  ownDeck: Card[];
  phase: 'single' | 'double' | 'triple' | 'overtime';
  pressure: 'low' | 'medium' | 'high';
};

export type Recommendation = {
  title: string;
  confidence: number;
  reasoning: string[];
  warning?: string;
};
