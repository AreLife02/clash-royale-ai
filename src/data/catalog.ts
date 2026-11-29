import type { Card, CardRole, CardTag } from '../engine/types';
import { CARD_CATALOG } from './cards';
import { CARD_TRAITS } from './cardTraits';
import { CARD_NAMES_TR } from './cardNamesTr';
import { validateCatalog } from './validate';

const errors = validateCatalog(CARD_CATALOG, CARD_TRAITS, CARD_NAMES_TR);
if (errors.length) {
  // Hatayı gizleme: veri bozuksa uygulama başlamasın.
  throw new Error(`Kart verisi geçersiz:\n${errors.join('\n')}`);
}

function defaultTraits(type: Card['type']): { role: CardRole; tags: CardTag[] } {
  if (type === 'spell') return { role: 'spell', tags: ['spell'] };
  if (type === 'building') return { role: 'building', tags: ['building'] };
  return { role: 'unclassified', tags: [] };
}

export const cards: readonly Card[] = CARD_CATALOG.map(c => ({
  ...c,
  name: CARD_NAMES_TR[c.key] ?? c.nameEn,
  ...(CARD_TRAITS[c.key] ?? defaultTraits(c.type))
}));

export const cardsByKey: ReadonlyMap<string, Card> = new Map(cards.map(c => [c.key, c]));
