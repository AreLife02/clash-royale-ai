import type { ReplayEvent, ReplaySource } from './types';
const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
export function validateReplaySources(sources: ReplaySource[]): string[] {
  const errors: string[] = [], ids = new Set<string>(), videoIds = new Set<string>();
  for (const source of sources) {
    if (!source.id.trim()) errors.push('Kaynak kimliği boş olamaz.');
    if (ids.has(source.id)) errors.push(`Yinelenen kaynak kimliği: ${source.id}`);
    ids.add(source.id);
    if (!VIDEO_ID.test(source.videoId)) errors.push(`Geçersiz YouTube video kimliği: ${source.id}`);
    if (videoIds.has(source.videoId)) errors.push(`Video birden fazla kez kaydedilmiş: ${source.videoId}`);
    videoIds.add(source.videoId);
    if (source.url !== `https://www.youtube.com/watch?v=${source.videoId}`) errors.push(`Video URL'si kimlikle eşleşmiyor: ${source.id}`);
    if (!DATE.test(source.publishedAt) || Number.isNaN(Date.parse(source.publishedAt))) errors.push(`Geçersiz yayın tarihi: ${source.id}`);
    if (!source.title.trim() || !source.channel.trim()) errors.push(`Başlık/kanal eksik: ${source.id}`);
    if (!source.players.length || !source.archetypes.length) errors.push(`Oyuncu veya arketip etiketi eksik: ${source.id}`);
    if (source.durationSeconds !== undefined && (!Number.isInteger(source.durationSeconds) || source.durationSeconds <= 0)) errors.push(`Geçersiz video süresi: ${source.id}`);
  }
  return errors;
}
export function validateReplayEvents(events: ReplayEvent[], knownSourceIds: Set<string>): string[] {
  const errors: string[] = [], ids = new Set<string>();
  for (const event of events) {
    if (!event.id.trim() || ids.has(event.id)) errors.push(`Boş veya yinelenen olay kimliği: ${event.id}`);
    ids.add(event.id);
    if (!knownSourceIds.has(event.sourceId)) errors.push(`Bilinmeyen video kaynağı: ${event.sourceId}`);
    if (!event.matchId.trim()) errors.push(`Maç kimliği eksik: ${event.id}`);
    if (!Number.isFinite(event.timestampMs) || event.timestampMs < 0) errors.push(`Geçersiz olay zamanı: ${event.id}`);
    if (event.type === 'card-play') {
      if (!event.cardKey) errors.push(`Kart oynama olayında cardKey gerekli: ${event.id}`);
      if (event.elixirBefore === undefined || event.elixirBefore < 0 || event.elixirBefore > 10) errors.push(`Kart oynama olayında 0-10 arası elixirBefore gerekli: ${event.id}`);
    }
    if (event.type === 'phase-change' && !event.phase) errors.push(`Aşama değişiminde phase gerekli: ${event.id}`);
    if (event.type === 'match-result' && !event.result) errors.push(`Maç sonucunda result gerekli: ${event.id}`);
  }
  return errors;
}
