import type { CardTraits } from '../engine/types';

/**
 * Elle verilmiş rol ve etiketler (kaynak veride yok). Yalnızca emin olunan kartlar yazıldı;
 * listede olmayan kartlar için varsayılan: spell/building türü kendi rolünü alır,
 * troop türü 'unclassified' olur. Uydurmamak için eksik bırakmak tercih edildi.
 */
export const CARD_TRAITS: Readonly<Record<string, CardTraits>> = {
  // Mevcut prototipin 8 kartı (davranış korunur)
  knight: { role: 'defense', tags: ['ground', 'single-target'] },
  archers: { role: 'support', tags: ['targets-air', 'ranged'] },
  fireball: { role: 'spell', tags: ['spell', 'area'] },
  giant: { role: 'win-condition', tags: ['ground', 'tank'] },
  cannon: { role: 'building', tags: ['building', 'defense'] },
  minions: { role: 'swarm', tags: ['flying', 'targets-air'] },
  musketeer: { role: 'support', tags: ['targets-air', 'ranged'] },
  zap: { role: 'spell', tags: ['spell', 'reset'] },

  // Bilinen bina hedefleyen kartlar
  'hog-rider': { role: 'win-condition', tags: ['ground'] },
  'royal-giant': { role: 'win-condition', tags: ['ground', 'tank', 'ranged'] },
  balloon: { role: 'win-condition', tags: ['flying'] },
  golem: { role: 'win-condition', tags: ['ground', 'tank'] },
  'lava-hound': { role: 'win-condition', tags: ['flying', 'tank'] },
  miner: { role: 'win-condition', tags: ['ground'] },
  'battle-ram': { role: 'win-condition', tags: ['ground'] },
  'goblin-barrel': { role: 'win-condition', tags: ['spell'] },
  graveyard: { role: 'win-condition', tags: ['spell'] },
  'x-bow': { role: 'win-condition', tags: ['building', 'ranged'] },
  mortar: { role: 'win-condition', tags: ['building', 'ranged', 'area'] },

  // Havaya saldırabilen birimler
  wizard: { role: 'support', tags: ['targets-air', 'ranged', 'area'] },
  princess: { role: 'support', tags: ['targets-air', 'ranged', 'area'] },
  'baby-dragon': { role: 'support', tags: ['flying', 'targets-air', 'area'] },
  'mega-minion': { role: 'support', tags: ['flying', 'targets-air'] },
  'minion-horde': { role: 'swarm', tags: ['flying', 'targets-air'] },
  bats: { role: 'swarm', tags: ['flying', 'targets-air'] },
  'electro-wizard': { role: 'support', tags: ['targets-air', 'ranged'] },
  'spear-goblins': { role: 'swarm', tags: ['targets-air', 'ranged'] },
  'inferno-dragon': { role: 'support', tags: ['flying', 'targets-air'] },

  // Havaya saldırabilen binalar
  'inferno-tower': { role: 'defense', tags: ['building', 'defense', 'targets-air'] },
  tesla: { role: 'defense', tags: ['building', 'defense', 'targets-air'] }
};
