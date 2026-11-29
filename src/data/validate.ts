import type { CatalogCard, CardTraits, CardType, Rarity, CardRole, CardTag } from '../engine/types';

const TYPES: readonly CardType[] = ['troop', 'spell', 'building'];
const RARITIES: readonly Rarity[] = ['common', 'rare', 'epic', 'legendary', 'champion'];
const ROLES: readonly CardRole[] = [
  'win-condition', 'tank', 'support', 'spell', 'building', 'defense', 'swarm', 'unclassified'
];
const TAGS: readonly CardTag[] = [
  'flying', 'targets-air', 'ground', 'tank', 'single-target', 'area',
  'ranged', 'reset', 'building', 'defense', 'spell'
];

/** Katalogu denetler; bulunan her sorunu metin olarak döndürür (boş liste = geçerli). */
export function validateCatalog(
  catalog: readonly CatalogCard[],
  traits: Readonly<Record<string, CardTraits>>,
  namesTr: Readonly<Record<string, string>>
): string[] {
  const errors: string[] = [];
  const keys = new Set<string>();
  const ids = new Set<number>();

  for (const c of catalog) {
    if (keys.has(c.key)) errors.push(`Yinelenen kart anahtarı: ${c.key}`);
    keys.add(c.key);
    if (ids.has(c.id)) errors.push(`Yinelenen kart kimliği: ${c.id} (${c.key})`);
    ids.add(c.id);
    if (!Number.isInteger(c.elixir) || c.elixir < 1 || c.elixir > 9)
      errors.push(`${c.key}: geçersiz iksir (${c.elixir})`);
    if (!TYPES.includes(c.type)) errors.push(`${c.key}: geçersiz tür (${c.type})`);
    if (!RARITIES.includes(c.rarity)) errors.push(`${c.key}: geçersiz nadirlik (${c.rarity})`);
    if (!c.nameEn.trim()) errors.push(`${c.key}: boş ad`);
  }

  for (const [key, t] of Object.entries(traits)) {
    if (!keys.has(key)) errors.push(`cardTraits: katalogda olmayan kart: ${key}`);
    if (!ROLES.includes(t.role)) errors.push(`cardTraits ${key}: geçersiz rol (${t.role})`);
    for (const tag of t.tags) if (!TAGS.includes(tag)) errors.push(`cardTraits ${key}: geçersiz etiket (${tag})`);
  }
  for (const key of Object.keys(namesTr))
    if (!keys.has(key)) errors.push(`cardNamesTr: katalogda olmayan kart: ${key}`);

  return errors;
}
