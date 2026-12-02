import type { ReplaySource } from './types';
import type { DatasetImageRecord } from './dataset-schema';

export type DatasetVideoMetadata = {
  videoHash: string;
  sourceId: string;
  /** All source IDs represented by records for this video hash. */
  sourceIds?: string[];
  sourceTitle?: string;
  sourceUrl?: string;
  channel?: string;
  publishedAt?: string;
  matchIds: string[];
  players: Array<'blue' | 'red'>;
  recordCount: number;
};

/** Builds a manifest-friendly source summary from the immutable record provenance. */
export function buildDatasetVideoMetadata(
  records: DatasetImageRecord[],
  sources: readonly ReplaySource[] = []
): DatasetVideoMetadata[] {
  const sourceById = new Map(sources.map(source => [source.id, source]));
  const grouped = new Map<string, DatasetVideoMetadata>();
  for (const record of records) {
    const key = record.videoHash;
    const source = sourceById.get(record.sourceId);
    const current = grouped.get(key) ?? {
      videoHash: record.videoHash,
      sourceId: record.sourceId,
      sourceIds: [record.sourceId],
      ...(source ? {
        sourceTitle: source.title,
        sourceUrl: source.url,
        channel: source.channel,
        publishedAt: source.publishedAt
      } : {}),
      matchIds: [],
      players: [],
      recordCount: 0
    };
    if (!current.sourceIds) current.sourceIds = [current.sourceId];
    if (!current.sourceIds.includes(record.sourceId)) current.sourceIds.push(record.sourceId);
    if (!current.matchIds.includes(record.matchId)) current.matchIds.push(record.matchId);
    if (!current.players.includes(record.player)) current.players.push(record.player);
    current.recordCount += 1;
    grouped.set(key, current);
  }
  return [...grouped.values()].map(item => ({
    ...item,
    sourceIds: item.sourceIds?.slice().sort() ?? [item.sourceId],
    matchIds: item.matchIds.sort(),
    players: item.players.sort()
  })).sort((left, right) => left.videoHash.localeCompare(right.videoHash));
}

export function validateDatasetVideoMetadata(value: unknown): string[] {
  if (!Array.isArray(value)) return ['Video metadata listesi eksik.'];
  const errors: string[] = [];
  const hashes = new Set<string>();
  for (const [index, item] of value.entries()) {
    if (!item || typeof item !== 'object') { errors.push(`Video metadata ${index + 1} nesne değil.`); continue; }
    const metadata = item as Record<string, unknown>;
    if (typeof metadata.videoHash !== 'string' || !/^[a-f0-9]{64}$/.test(metadata.videoHash)) errors.push(`Video metadata ${index + 1} kimliği geçersiz.`);
    if (hashes.has(String(metadata.videoHash))) errors.push(`Video metadata tekrar ediyor: ${metadata.videoHash}`);
    hashes.add(String(metadata.videoHash));
    if (typeof metadata.sourceId !== 'string' || !metadata.sourceId.trim()) errors.push(`Video metadata ${index + 1} kaynak kimliği eksik.`);
    if (metadata.sourceIds !== undefined && (!Array.isArray(metadata.sourceIds) || !metadata.sourceIds.length || metadata.sourceIds.some(sourceId => typeof sourceId !== 'string' || !sourceId.trim()) || !metadata.sourceIds.includes(metadata.sourceId))) errors.push(`Video metadata ${index + 1} kaynak kimlikleri geçersiz.`);
    if (!Array.isArray(metadata.matchIds) || metadata.matchIds.some(match => typeof match !== 'string' || !match.trim())) errors.push(`Video metadata ${index + 1} maç listesi geçersiz.`);
    if (!Array.isArray(metadata.players) || metadata.players.some(player => player !== 'blue' && player !== 'red')) errors.push(`Video metadata ${index + 1} oyuncu tarafı geçersiz.`);
    if (typeof metadata.recordCount !== 'number' || !Number.isSafeInteger(metadata.recordCount) || metadata.recordCount < 0) errors.push(`Video metadata ${index + 1} kayıt sayısı geçersiz.`);
    for (const key of ['sourceTitle', 'sourceUrl', 'channel', 'publishedAt']) {
      if (metadata[key] !== undefined && typeof metadata[key] !== 'string') errors.push(`Video metadata ${index + 1} ${key} alanı geçersiz.`);
    }
  }
  return errors;
}
