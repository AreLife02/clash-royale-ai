import type { Archetype, ReplaySource, ReplaySourceKind } from './types';

export type DiscoveryQuery = {
  label: string;
  q: string;
  archetype?: Archetype;
  kind: ReplaySourceKind;
  channelId?: string;
};

export type DiscoveredReplaySource = ReplaySource & { discoveredAt: string; matchedQueries: string[] };

export const DISCOVERY_QUERIES: DiscoveryQuery[] = [
  { label: '2.6 Hog Cycle', q: 'Clash Royale 2.6 Hog Cycle gameplay', archetype: 'hog-2.6', kind: 'deck-gameplay' },
  { label: 'Log Bait', q: 'Clash Royale Log Bait gameplay', archetype: 'log-bait', kind: 'deck-gameplay' },
  { label: 'Lavaloon', q: 'Clash Royale Lavaloon gameplay', archetype: 'lava-loon', kind: 'deck-gameplay' },
  { label: 'Miner Control', q: 'Clash Royale Miner Control gameplay', archetype: 'miner-control', kind: 'deck-gameplay' },
  { label: 'X-Bow', q: 'Clash Royale X-Bow gameplay', archetype: 'x-bow', kind: 'deck-gameplay' },
  { label: 'Golem', q: 'Clash Royale Golem gameplay', archetype: 'golem', kind: 'deck-gameplay' },
  { label: 'Pekka Bridge Spam', q: 'Clash Royale Pekka Bridge Spam gameplay', archetype: 'pekka-bridge-spam', kind: 'deck-gameplay' },
  { label: 'CRL professional', q: 'Clash Royale League professional match', kind: 'professional-match' },
  { label: 'Mohamed Light / Pedro', q: 'Clash Royale Mohamed Light Pedro match', kind: 'professional-match' }
];

const playerHints = ['Mohamed Light', 'Pedro', 'Ian77', 'Morten', 'Talan', 'Tensai', 'Surgical Goblin', 'Ryley', 'Anaban'];
const archetypeHints: Array<[Archetype, string[]]> = [
  ['hog-2.6', ['2.6 hog', 'hog cycle', 'hog rider']], ['log-bait', ['log bait', 'bait']],
  ['lava-loon', ['lavaloon', 'lava loon']], ['miner-control', ['miner control']],
  ['x-bow', ['x-bow', 'xbow']], ['golem', ['golem']], ['pekka-bridge-spam', ['pekka bridge spam', 'pekka bs']],
  ['graveyard', ['graveyard']], ['royal-giant', ['royal giant', 'rg']]
];

export type YouTubeSearchItem = {
  id?: { videoId?: string };
  snippet?: { title?: string; channelTitle?: string; channelId?: string; publishedAt?: string };
};

export function classifyDiscoveryText(title: string, query?: DiscoveryQuery): { archetypes: Archetype[]; players: string[] } {
  const text = title.toLocaleLowerCase('en-US');
  const archetypes = new Set<Archetype>();
  if (query?.archetype) archetypes.add(query.archetype);
  for (const [archetype, hints] of archetypeHints) if (hints.some(hint => text.includes(hint))) archetypes.add(archetype);
  const players = playerHints.filter(player => text.includes(player.toLocaleLowerCase('en-US')));
  return { archetypes: [...archetypes], players };
}

export function normalizeYouTubeResults(
  items: YouTubeSearchItem[],
  query: DiscoveryQuery,
  now = new Date().toISOString()
): DiscoveredReplaySource[] {
  const results: DiscoveredReplaySource[] = [];
  for (const item of items) {
    const videoId = item.id?.videoId?.trim();
    const title = item.snippet?.title?.trim();
    const channel = item.snippet?.channelTitle?.trim();
    const publishedAt = item.snippet?.publishedAt;
    if (!videoId || !title || !channel || !publishedAt || !Number.isFinite(Date.parse(publishedAt))) continue;
    const classified = classifyDiscoveryText(title, query);
    results.push({
      id: `youtube-${videoId}`,
      videoId,
      title,
      url: `https://www.youtube.com/watch?v=${videoId}`,
      channel,
      kind: query.kind,
      players: classified.players,
      archetypes: classified.archetypes.length ? classified.archetypes : ['general'],
      publishedAt: publishedAt.slice(0, 10),
      language: 'en',
      quality: 'creator',
      notes: 'Kaynak keşfi sonucudur; arketip ve oyuncu eşleşmeleri yalnızca başlık/sorgu ipucudur, insan doğrulaması değildir.',
      discoveredAt: now,
      matchedQueries: [query.label]
    });
  }
  return results;
}

export function mergeDiscoveredSources(
  existing: readonly DiscoveredReplaySource[],
  incoming: readonly DiscoveredReplaySource[],
  processedVideoIds: ReadonlySet<string> = new Set()
): DiscoveredReplaySource[] {
  const byVideo = new Map<string, DiscoveredReplaySource>();
  for (const source of existing) byVideo.set(source.videoId, source);
  for (const source of incoming) {
    if (processedVideoIds.has(source.videoId)) continue;
    const previous = byVideo.get(source.videoId);
    if (!previous) byVideo.set(source.videoId, source);
    else byVideo.set(source.videoId, {
      ...previous,
      matchedQueries: [...new Set([...previous.matchedQueries, ...source.matchedQueries])],
      archetypes: [...new Set([...previous.archetypes, ...source.archetypes])],
      players: [...new Set([...previous.players, ...source.players])]
    });
  }
  return [...byVideo.values()].sort((left, right) => right.publishedAt.localeCompare(left.publishedAt) || left.title.localeCompare(right.title));
}

export function discoveryRequestUrl(apiKey: string, query: DiscoveryQuery, publishedAfter: string, pageToken?: string): string {
  const params = new URLSearchParams({
    key: apiKey, part: 'snippet', q: query.q, type: 'video', order: 'date', maxResults: '25',
    publishedAfter, safeSearch: 'moderate'
  });
  if (query.channelId) params.set('channelId', query.channelId);
  if (pageToken) params.set('pageToken', pageToken);
  return `https://www.googleapis.com/youtube/v3/search?${params.toString()}`;
}
