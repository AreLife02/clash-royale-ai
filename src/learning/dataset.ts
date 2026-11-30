import type { ReplayEvent, ReplaySource } from './types';
import type { ReviewDecision } from './review-history';

export type TrainingDatasetSource = {
  sourceId: string;
  sourceVideoId: string;
  title: string;
  url: string;
};

export type TrainingDatasetMatch = {
  id: string;
  sourceId: string;
  sourceVideoId: string;
  videoHash: string;
  matchId: string;
};

export type ReplayTrainingExample = {
  id: string;
  eventId: string;
  sourceId: string;
  sourceVideoId: string;
  videoHash: string;
  matchId: string;
  player: 'blue' | 'red';
  cardKey: string;
  timestampMs: number;
  frameFileName: string;
  frameTimestampMs: number;
  elixirBefore: number;
  annotation: 'human-verified';
};

export type ReplayTrainingDataset = {
  schemaVersion: 1;
  exportedAt: string;
  sources: TrainingDatasetSource[];
  matches: TrainingDatasetMatch[];
  examples: ReplayTrainingExample[];
};

export type TrainingDatasetBuildReport = {
  dataset: ReplayTrainingDataset;
  skipped: number;
  warnings: string[];
};

const VIDEO_HASH = /^[a-f0-9]{64}$/;
const FRAME_FILE = /^frame-\d{6}\.jpg$/;

function matchIdentity(sourceId: string, videoHash: string, matchId: string): string {
  return JSON.stringify([sourceId, videoHash, matchId.trim()]);
}

function exampleIdentity(input: Pick<ReplayTrainingExample, 'sourceId' | 'videoHash' | 'matchId' | 'player' | 'timestampMs' | 'cardKey'>): string {
  return JSON.stringify([input.sourceId, input.videoHash, input.matchId, input.player, input.timestampMs, input.cardKey]);
}

/** Builds examples only when a human-verified event is linked to its verified frame decision and local video hash. */
export function buildReplayTrainingDataset(
  sources: ReplaySource[],
  events: ReplayEvent[],
  decisions: ReviewDecision[],
  exportedAt = new Date().toISOString()
): TrainingDatasetBuildReport {
  const sourceById = new Map(sources.map(source => [source.id, source]));
  const latestDecisionByFrame = new Map<string, ReviewDecision>();
  const frameKeyByEvent = new Map<string, string>();
  for (const decision of decisions) {
    const previous = latestDecisionByFrame.get(decision.frameKey);
    if (!previous || decision.updatedAt >= previous.updatedAt) latestDecisionByFrame.set(decision.frameKey, decision);
    if (decision.eventId) frameKeyByEvent.set(decision.eventId, decision.frameKey);
  }

  const examples: ReplayTrainingExample[] = [];
  const seen = new Set<string>();
  const seenEventIds = new Set<string>();
  const warnings: string[] = [];
  let skipped = 0;

  for (const event of events) {
    if (event.type !== 'card-play' || event.annotation !== 'human-verified') continue;
    if (seenEventIds.has(event.id)) continue;
    seenEventIds.add(event.id);
    const source = sourceById.get(event.sourceId);
    const frameKey = frameKeyByEvent.get(event.id);
    const decision = frameKey ? latestDecisionByFrame.get(frameKey) : undefined;
    if (!source || !decision || decision.decision !== 'verified' || decision.eventId !== event.id ||
        decision.sourceId !== event.sourceId ||
        decision.matchId?.trim() !== event.matchId.trim() ||
        decision.player !== event.player ||
        decision.timestampMs !== event.timestampMs ||
        decision.cardKey !== event.cardKey ||
        decision.elixirBefore !== event.elixirBefore ||
        typeof decision.videoId !== 'string' || !VIDEO_HASH.test(decision.videoId) ||
        typeof decision.fileName !== 'string' || !FRAME_FILE.test(decision.fileName) ||
        !Number.isInteger(event.timestampMs) || event.timestampMs < 0 ||
        typeof event.cardKey !== 'string' || !event.cardKey.trim() ||
        typeof event.elixirBefore !== 'number' || !Number.isFinite(event.elixirBefore) ||
        event.elixirBefore < 0 || event.elixirBefore > 10) {
      skipped += 1;
      warnings.push(`Olay ${event.id}: insan onayı, video özeti veya kare bağlantısı eksik; veri setine eklenmedi.`);
      continue;
    }

    const example: ReplayTrainingExample = {
      id: `training-${encodeURIComponent(exampleIdentity({
        sourceId: event.sourceId, videoHash: decision.videoId!, matchId: event.matchId.trim(),
        player: event.player, timestampMs: event.timestampMs, cardKey: event.cardKey!
      }))}`,
      eventId: event.id,
      sourceId: source.id,
      sourceVideoId: source.videoId,
      videoHash: decision.videoId!,
      matchId: event.matchId.trim(),
      player: event.player,
      cardKey: event.cardKey!,
      timestampMs: event.timestampMs,
      frameFileName: decision.fileName!,
      frameTimestampMs: decision.timestampMs,
      elixirBefore: event.elixirBefore!,
      annotation: 'human-verified'
    };
    const identity = exampleIdentity(example);
    if (seen.has(identity)) continue;
    seen.add(identity);
    examples.push(example);
  }

  examples.sort((a, b) => a.timestampMs - b.timestampMs || a.id.localeCompare(b.id));
  const usedSourceIds = new Set(examples.map(example => example.sourceId));
  const usedMatches = new Map<string, TrainingDatasetMatch>();
  for (const example of examples) {
    const id = matchIdentity(example.sourceId, example.videoHash, example.matchId);
    usedMatches.set(id, { id, sourceId: example.sourceId, sourceVideoId: example.sourceVideoId, videoHash: example.videoHash, matchId: example.matchId });
  }

  return {
    dataset: {
      schemaVersion: 1,
      exportedAt,
      sources: sources.filter(source => usedSourceIds.has(source.id)).map(source => ({
        sourceId: source.id, sourceVideoId: source.videoId, title: source.title, url: source.url
      })),
      matches: [...usedMatches.values()].sort((a, b) => a.id.localeCompare(b.id)),
      examples
    },
    skipped,
    warnings
  };
}

export function validateReplayTrainingDataset(value: unknown, knownSources: ReplaySource[]): string[] {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return ['Veri seti nesne biçiminde olmalı.'];
  const dataset = value as Record<string, unknown>;
  if (dataset.schemaVersion !== 1 || typeof dataset.exportedAt !== 'string' || !Number.isFinite(Date.parse(dataset.exportedAt))) return ['Veri seti sürümü veya dışa aktarma zamanı geçersiz.'];
  if (!Array.isArray(dataset.sources) || !Array.isArray(dataset.matches) || !Array.isArray(dataset.examples)) return ['Kaynak, maç veya örnek listesi eksik.'];
  const sourceMap = new Map(knownSources.map(source => [source.id, source]));
  const sourceIds = new Set<string>();
  for (const raw of dataset.sources) {
    if (!raw || typeof raw !== 'object') return ['Geçersiz kaynak kaydı.'];
    const source = raw as Record<string, unknown>;
    const known = typeof source.sourceId === 'string' ? sourceMap.get(source.sourceId) : undefined;
    if (!known || source.sourceVideoId !== known.videoId || source.title !== known.title || source.url !== known.url || sourceIds.has(known.id)) return ['Veri setindeki kaynak kayıtlı video havuzuyla eşleşmiyor.'];
    sourceIds.add(known.id);
  }

  const matchIds = new Set<string>();
  for (const raw of dataset.matches) {
    if (!raw || typeof raw !== 'object') return ['Geçersiz maç kaydı.'];
    const match = raw as Record<string, unknown>;
    if (typeof match.id !== 'string' || typeof match.sourceId !== 'string' || typeof match.sourceVideoId !== 'string' ||
        typeof match.videoHash !== 'string' || !VIDEO_HASH.test(match.videoHash) ||
        typeof match.matchId !== 'string' || !match.matchId.trim() || !sourceIds.has(match.sourceId)) return ['Maç kimliği veya video bağlantısı geçersiz.'];
    const source = sourceMap.get(match.sourceId)!;
    if (match.sourceVideoId !== source.videoId || match.id !== matchIdentity(match.sourceId, match.videoHash, match.matchId) || matchIds.has(match.id)) return ['Maç kaydı yinelenmiş veya kaynakla uyuşmuyor.'];
    matchIds.add(match.id);
  }

  const exampleIds = new Set<string>();
  const exampleKeys = new Set<string>();
  for (const raw of dataset.examples) {
    if (!raw || typeof raw !== 'object') return ['Geçersiz eğitim örneği.'];
    const example = raw as Record<string, unknown>;
    if (typeof example.id !== 'string' || typeof example.eventId !== 'string' || !example.eventId ||
        typeof example.sourceId !== 'string' || !sourceIds.has(example.sourceId) ||
        typeof example.sourceVideoId !== 'string' || typeof example.videoHash !== 'string' || !VIDEO_HASH.test(example.videoHash) ||
        typeof example.matchId !== 'string' || !example.matchId.trim() ||
        (example.player !== 'blue' && example.player !== 'red') ||
        typeof example.cardKey !== 'string' || !example.cardKey.trim() ||
        !Number.isInteger(example.timestampMs) || (example.timestampMs as number) < 0 ||
        typeof example.frameFileName !== 'string' || !FRAME_FILE.test(example.frameFileName) ||
        example.frameTimestampMs !== example.timestampMs ||
        typeof example.elixirBefore !== 'number' || !Number.isFinite(example.elixirBefore) || example.elixirBefore < 0 || example.elixirBefore > 10 ||
        example.annotation !== 'human-verified') return ['Eğitim örneği alanları geçersiz veya insan onayı taşımıyor.'];
    const source = sourceMap.get(example.sourceId)!;
    if (example.sourceVideoId !== source.videoId || !matchIds.has(matchIdentity(example.sourceId, example.videoHash, example.matchId))) return ['Eğitim örneği bilinen bir kaynak maçına bağlı değil.'];
    const identity = exampleIdentity(example as ReplayTrainingExample);
    if (example.id !== `training-${encodeURIComponent(identity)}` || exampleIds.has(example.id) || exampleKeys.has(identity)) return ['Eğitim örneği yinelenmiş veya kimliği geçersiz.'];
    exampleIds.add(example.id);
    exampleKeys.add(identity);
  }
  return [];
}

export type TrainingDatasetImportReport = { dataset: ReplayTrainingDataset | null; errors: string[] };

export function importReplayTrainingDataset(raw: string, knownSources: ReplaySource[]): TrainingDatasetImportReport {
  let parsed: unknown;
  try { parsed = JSON.parse(raw); } catch { return { dataset: null, errors: ['JSON okunamadı.'] }; }
  const errors = validateReplayTrainingDataset(parsed, knownSources);
  return { dataset: errors.length ? null : parsed as ReplayTrainingDataset, errors };
}

export function exportReplayTrainingDataset(dataset: ReplayTrainingDataset): string {
  return JSON.stringify(dataset, null, 2);
}

/** Additive and idempotent merge; conflicting example identities are rejected atomically. */
export function mergeReplayTrainingDatasets(existing: ReplayTrainingDataset, incoming: ReplayTrainingDataset): { dataset: ReplayTrainingDataset; errors: string[]; added: number; skipped: number } {
  const byId = new Map(existing.examples.map(example => [example.id, example]));
  let skipped = 0;
  for (const example of incoming.examples) {
    const previous = byId.get(example.id);
    if (previous && JSON.stringify(previous) !== JSON.stringify(example)) {
      return { dataset: existing, errors: [`Çakışan eğitim örneği kimliği: ${example.id}`], added: 0, skipped: 0 };
    }
    if (previous) skipped += 1;
    else byId.set(example.id, example);
  }
  const examples = [...byId.values()].sort((a, b) => a.timestampMs - b.timestampMs || a.id.localeCompare(b.id));
  const sources = new Map([...existing.sources, ...incoming.sources].map(source => [source.sourceId, source]));
  const matches = new Map([...existing.matches, ...incoming.matches].map(match => [match.id, match]));
  return {
    dataset: { schemaVersion: 1, exportedAt: incoming.exportedAt, sources: [...sources.values()], matches: [...matches.values()], examples },
    errors: [], added: examples.length - existing.examples.length, skipped
  };
}
