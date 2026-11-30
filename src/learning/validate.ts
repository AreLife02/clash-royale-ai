import type { ReplayEvent, ReplaySource } from './types';
import { replayEventDeduplicationKey } from './review';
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
  const errors: string[] = [], ids = new Set<string>(), keys = new Set<string>();
  const supportedTypes = new Set(['card-play', 'tower-damage', 'tower-destroyed', 'phase-change', 'match-result']);
  const allowedFields = new Set(['id', 'sourceId', 'matchId', 'timestampMs', 'type', 'player', 'cardKey', 'elixirBefore', 'lane', 'target', 'amount', 'phase', 'result', 'annotation']);
  for (const event of events) {
    if (!event || typeof event !== 'object' || Array.isArray(event)) { errors.push('Geçersiz olay kaydı.'); continue; }
    if (Object.keys(event).some(key => !allowedFields.has(key))) { errors.push('Olay kaydı beklenmeyen alanlar içeriyor.'); continue; }
    if (typeof event.id !== 'string' || !event.id.trim() || event.id.length > 256 || ids.has(event.id)) errors.push(`Boş, uzun veya yinelenen olay kimliği: ${String(event.id)}`);
    if (typeof event.id === 'string') ids.add(event.id);
    if (typeof event.sourceId !== 'string' || !knownSourceIds.has(event.sourceId)) errors.push(`Bilinmeyen video kaynağı: ${String(event.sourceId)}`);
    if (typeof event.matchId !== 'string' || !event.matchId.trim() || event.matchId.length > 256) errors.push(`Maç kimliği eksik veya geçersiz: ${String(event.id)}`);
    if (!Number.isSafeInteger(event.timestampMs) || event.timestampMs < 0) errors.push(`Geçersiz olay zamanı: ${String(event.id)}`);
    if (!supportedTypes.has(event.type)) errors.push(`Geçersiz olay türü: ${String(event.id)}`);
    if (event.player !== 'blue' && event.player !== 'red') errors.push(`Geçersiz oyuncu tarafı: ${String(event.id)}`);
    if (event.annotation !== 'human-verified' && event.annotation !== 'machine-proposed') errors.push(`Geçersiz doğrulama durumu: ${String(event.id)}`);
    if (event.lane !== undefined && !['left', 'right', 'middle'].includes(event.lane)) errors.push(`Geçersiz koridor: ${String(event.id)}`);
    if (event.target !== undefined && !['left-tower', 'right-tower', 'king-tower'].includes(event.target)) errors.push(`Geçersiz hedef: ${String(event.id)}`);
    if (event.phase !== undefined && !['single', 'double', 'triple', 'overtime'].includes(event.phase)) errors.push(`Geçersiz maç aşaması: ${String(event.id)}`);
    if (event.result !== undefined && !['win', 'loss', 'draw'].includes(event.result)) errors.push(`Geçersiz maç sonucu: ${String(event.id)}`);
    if (event.amount !== undefined && (typeof event.amount !== 'number' || !Number.isFinite(event.amount) || event.amount < 0)) errors.push(`Geçersiz hasar miktarı: ${String(event.id)}`);
    if (typeof event.sourceId === 'string' && typeof event.matchId === 'string' && Number.isFinite(event.timestampMs) && typeof event.type === 'string') {
      const key = replayEventDeduplicationKey(event);
      if (keys.has(key)) errors.push(`Yinelenen olay kaydı: ${String(event.id)}`);
      keys.add(key);
    }
    if (event.type === 'card-play') {
      if (typeof event.cardKey !== 'string' || !event.cardKey.trim()) errors.push(`Kart oynama olayında cardKey gerekli: ${String(event.id)}`);
      if (event.elixirBefore === undefined || !Number.isFinite(event.elixirBefore) || event.elixirBefore < 0 || event.elixirBefore > 10) errors.push(`Kart oynama olayında 0-10 arası elixirBefore gerekli: ${String(event.id)}`);
    }
    if (event.type === 'phase-change' && !event.phase) errors.push(`Aşama değişiminde phase gerekli: ${String(event.id)}`);
    if (event.type === 'match-result' && !event.result) errors.push(`Maç sonucunda result gerekli: ${String(event.id)}`);
  }
  return errors;
}
