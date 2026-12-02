type Query = { label: string; q: string; kind: 'deck-gameplay' | 'professional-match' | 'multi-archetype'; archetype?: string };
type Item = { id?: { videoId?: string }; snippet?: { title?: string; channelTitle?: string; publishedAt?: string } };
const hints: Array<[string, string[]]> = [
  ['hog-2.6', ['2.6 hog', 'hog cycle', 'hog rider']], ['log-bait', ['log bait', 'bait']], ['lava-loon', ['lavaloon', 'lava loon']],
  ['miner-control', ['miner control']], ['x-bow', ['x-bow', 'xbow']], ['golem', ['golem']], ['pekka-bridge-spam', ['pekka bridge spam', 'pekka bs']],
  ['graveyard', ['graveyard']], ['royal-giant', ['royal giant', ' rg']]
];
const players = ['Mohamed Light', 'Pedro', 'Ian77', 'Morten', 'Tensai', 'Surgical Goblin', 'Ryley', 'Anaban'];
export function youtubeSearchUrl(apiKey: string, query: Query, publishedAfter: string): string {
  const params = new URLSearchParams({ key: apiKey, part: 'snippet', q: query.q, type: 'video', order: 'date', maxResults: '25', publishedAfter, safeSearch: 'moderate' });
  return `https://www.googleapis.com/youtube/v3/search?${params.toString()}`;
}
export function normalizeYouTubeItems(items: Item[], query: Query, now = new Date().toISOString()) {
  return items.flatMap(item => {
    const videoId = item.id?.videoId?.trim();
    const title = item.snippet?.title?.trim();
    const channel = item.snippet?.channelTitle?.trim();
    const publishedAt = item.snippet?.publishedAt;
    if (!videoId || !title || !channel || !publishedAt || !Number.isFinite(Date.parse(publishedAt))) return [];
    const text = title.toLocaleLowerCase('en-US');
    const archetypes = new Set<string>(query.archetype ? [query.archetype] : []);
    for (const [key, values] of hints) if (values.some(value => text.includes(value))) archetypes.add(key);
    return [{ id: `youtube-${videoId}`, videoId, title, url: `https://www.youtube.com/watch?v=${videoId}`, channel, kind: query.kind, players: players.filter(player => text.includes(player.toLocaleLowerCase('en-US'))), archetypes: [...archetypes].length ? [...archetypes] : ['general'], publishedAt: publishedAt.slice(0, 10), language: 'en', quality: 'creator', notes: 'Kaynak keşfi sonucudur; arketip ve oyuncu eşleşmeleri yalnızca başlık/sorgu ipucudur, insan doğrulaması değildir.', discoveredAt: now, matchedQueries: [query.label] }];
  });
}
