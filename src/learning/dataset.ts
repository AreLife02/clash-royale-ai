import type { ReplayEvent, ReplaySource } from './types';
import type { ReviewDecision } from './review-history';
import { cards } from '../data/catalog';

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
const MAX_IMPORT_CHARACTERS = 10 * 1024 * 1024;
const MAX_DATASET_SOURCES = 1_000;
const MAX_DATASET_MATCHES = 100_000;
const MAX_DATASET_EXAMPLES = 100_000;
const MAX_EXTERNAL_ID_LENGTH = 256;

function hasOnlyKeys(value: Record<string, unknown>, allowed: readonly string[]): boolean {
  return Object.keys(value).every(key => allowed.includes(key));
}

const DEFAULT_KNOWN_CARD_KEYS: ReadonlySet<string> = new Set(cards.map(card => card.key));

/** Compares ISO timestamps by instant; string comparison is wrong across UTC offsets. */
function compareDecisionUpdatedAt(left: string, right: string): number {
  const leftTime = Date.parse(left);
  const rightTime = Date.parse(right);
  if (Number.isFinite(leftTime) && Number.isFinite(rightTime) && leftTime !== rightTime) return leftTime - rightTime;
  return left.localeCompare(right);
}

function isNotOlder(candidate: string, reference: string): boolean {
  return compareDecisionUpdatedAt(candidate, reference) >= 0;
}

const EXAMPLE_FIELDS = ['id', 'eventId', 'sourceId', 'sourceVideoId', 'videoHash', 'matchId', 'player', 'cardKey', 'timestampMs', 'frameFileName', 'frameTimestampMs', 'elixirBefore', 'annotation'] as const;

/** Field-wise equality so key order in imported JSON never causes a false conflict. */
function sameExample(left: ReplayTrainingExample, right: ReplayTrainingExample): boolean {
  return EXAMPLE_FIELDS.every(field => left[field] === right[field]);
}

const SOURCE_FIELDS = ['sourceId', 'sourceVideoId', 'title', 'url'] as const;
function sameSource(left: TrainingDatasetSource, right: TrainingDatasetSource): boolean {
  return SOURCE_FIELDS.every(field => left[field] === right[field]);
}

const MATCH_FIELDS = ['id', 'sourceId', 'sourceVideoId', 'videoHash', 'matchId'] as const;
function sameMatch(left: TrainingDatasetMatch, right: TrainingDatasetMatch): boolean {
  return MATCH_FIELDS.every(field => left[field] === right[field]);
}

const REPLAY_EVENT_FIELDS = ['id', 'sourceId', 'matchId', 'timestampMs', 'type', 'player', 'cardKey', 'elixirBefore', 'lane', 'target', 'amount', 'phase', 'result', 'annotation'] as const;

/** Same event ID must always describe the same complete replay event. */
function sameReplayEvent(left: ReplayEvent, right: ReplayEvent): boolean {
  return REPLAY_EVENT_FIELDS.every(field => left[field] === right[field]);
}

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
  exportedAt = new Date().toISOString(),
  knownCardKeys: ReadonlySet<string> = DEFAULT_KNOWN_CARD_KEYS
): TrainingDatasetBuildReport {
  const sourceById = new Map(sources.map(source => [source.id, source]));
  const latestDecisionByFrame = new Map<string, ReviewDecision>();
  for (const decision of decisions) {
    const previousForFrame = latestDecisionByFrame.get(decision.frameKey);
    if (!previousForFrame || compareDecisionUpdatedAt(decision.updatedAt, previousForFrame.updatedAt) > 0 ||
        (compareDecisionUpdatedAt(decision.updatedAt, previousForFrame.updatedAt) === 0 && decision.id.localeCompare(previousForFrame.id) > 0)) {
      latestDecisionByFrame.set(decision.frameKey, decision);
    }
  }
  const latestVerifiedDecisionByEvent = new Map<string, ReviewDecision>();
  for (const decision of decisions) {
    const currentFrameDecision = latestDecisionByFrame.get(decision.frameKey);
    if (decision.decision !== 'verified' || !decision.eventId || currentFrameDecision?.id !== decision.id) continue;
    const previousForEvent = latestVerifiedDecisionByEvent.get(decision.eventId);
    if (!previousForEvent || compareDecisionUpdatedAt(decision.updatedAt, previousForEvent.updatedAt) > 0 ||
        (compareDecisionUpdatedAt(decision.updatedAt, previousForEvent.updatedAt) === 0 && decision.id.localeCompare(previousForEvent.id) > 0)) {
      latestVerifiedDecisionByEvent.set(decision.eventId, decision);
    }
  }

  const eventRecordsById = new Map<string, ReplayEvent[]>();
  for (const event of events) {
    const records = eventRecordsById.get(event.id) ?? [];
    records.push(event);
    eventRecordsById.set(event.id, records);
  }
  const conflictingEventIds = new Set<string>();
  for (const [eventId, records] of eventRecordsById) {
    if (records.some(record => !sameReplayEvent(record, records[0]))) conflictingEventIds.add(eventId);
  }

  const examples: ReplayTrainingExample[] = [];
  const seen = new Set<string>();
  const seenEventIds = new Set<string>();
  const warnings: string[] = [];
  let skipped = 0;

  for (const event of events) {
    if (event.type !== 'card-play' || event.annotation !== 'human-verified') continue;
    if (conflictingEventIds.has(event.id)) {
      skipped += 1;
      if (!seenEventIds.has(event.id)) warnings.push(`Olay ${event.id}: aynı olay kimliği farklı içeriklerle kullanılmış; tüm kayıtlar veri setine eklenmedi.`);
      seenEventIds.add(event.id);
      continue;
    }
    if (seenEventIds.has(event.id)) continue;
    seenEventIds.add(event.id);
    const source = sourceById.get(event.sourceId);
    const linkedDecision = latestVerifiedDecisionByEvent.get(event.id);
    const decision = linkedDecision ? latestDecisionByFrame.get(linkedDecision.frameKey) : undefined;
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
        typeof event.cardKey !== 'string' || !event.cardKey.trim() || !knownCardKeys.has(event.cardKey) ||
        typeof event.elixirBefore !== 'number' || !Number.isFinite(event.elixirBefore) ||
        event.elixirBefore < 0 || event.elixirBefore > 10) {
      skipped += 1;
      warnings.push(`Olay ${event.id}: insan onayı, video özeti, kare bağlantısı veya bilinen kart eksik; veri setine eklenmedi.`);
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
    if (seen.has(identity)) {
      skipped += 1;
      warnings.push(`Olay ${event.id}: aynı video, maç, oyuncu, zaman ve kart için yinelenen örnek atlandı.`);
      continue;
    }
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

export function validateReplayTrainingDataset(
  value: unknown,
  knownSources: ReplaySource[],
  knownCardKeys: ReadonlySet<string> = DEFAULT_KNOWN_CARD_KEYS
): string[] {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return ['Veri seti nesne biçiminde olmalı.'];
  const dataset = value as Record<string, unknown>;
  if (!hasOnlyKeys(dataset, ['schemaVersion', 'exportedAt', 'sources', 'matches', 'examples'])) return ['Veri seti beklenmeyen alanlar içeriyor.'];
  if (dataset.schemaVersion !== 1 || typeof dataset.exportedAt !== 'string' || !Number.isFinite(Date.parse(dataset.exportedAt))) return ['Veri seti sürümü veya dışa aktarma zamanı geçersiz.'];
  if (!Array.isArray(dataset.sources) || !Array.isArray(dataset.matches) || !Array.isArray(dataset.examples)) return ['Kaynak, maç veya örnek listesi eksik.'];
  if (dataset.sources.length > MAX_DATASET_SOURCES || dataset.matches.length > MAX_DATASET_MATCHES || dataset.examples.length > MAX_DATASET_EXAMPLES) return ['Veri seti izin verilen kayıt sınırını aşıyor.'];
  const sourceMap = new Map(knownSources.map(source => [source.id, source]));
  const sourceIds = new Set<string>();
  for (const raw of dataset.sources) {
    if (!raw || typeof raw !== 'object') return ['Geçersiz kaynak kaydı.'];
    if (Array.isArray(raw)) return ['Geçersiz kaynak kaydı.'];
    const source = raw as Record<string, unknown>;
    if (!hasOnlyKeys(source, ['sourceId', 'sourceVideoId', 'title', 'url'])) return ['Kaynak kaydı beklenmeyen alanlar içeriyor.'];
    const known = typeof source.sourceId === 'string' ? sourceMap.get(source.sourceId) : undefined;
    if (!known || source.sourceVideoId !== known.videoId || source.title !== known.title || source.url !== known.url || sourceIds.has(known.id)) return ['Veri setindeki kaynak kayıtlı video havuzuyla eşleşmiyor.'];
    sourceIds.add(known.id);
  }

  const matchIds = new Set<string>();
  const matchSourceIds = new Set<string>();
  for (const raw of dataset.matches) {
    if (!raw || typeof raw !== 'object') return ['Geçersiz maç kaydı.'];
    if (Array.isArray(raw)) return ['Geçersiz maç kaydı.'];
    const match = raw as Record<string, unknown>;
    if (!hasOnlyKeys(match, ['id', 'sourceId', 'sourceVideoId', 'videoHash', 'matchId'])) return ['Maç kaydı beklenmeyen alanlar içeriyor.'];
    if (typeof match.id !== 'string' || typeof match.sourceId !== 'string' || typeof match.sourceVideoId !== 'string' ||
        typeof match.videoHash !== 'string' || !VIDEO_HASH.test(match.videoHash) ||
        typeof match.matchId !== 'string' || !match.matchId.trim() || match.matchId !== match.matchId.trim() || !sourceIds.has(match.sourceId)) return ['Maç kimliği veya video bağlantısı geçersiz.'];
    const source = sourceMap.get(match.sourceId)!;
    if (match.sourceVideoId !== source.videoId || match.id !== matchIdentity(match.sourceId, match.videoHash, match.matchId) || matchIds.has(match.id)) return ['Maç kaydı yinelenmiş veya kaynakla uyuşmuyor.'];
    matchIds.add(match.id);
    matchSourceIds.add(match.sourceId);
  }

  if (matchSourceIds.size !== sourceIds.size || [...sourceIds].some(id => !matchSourceIds.has(id))) return ['Kullanılmayan veya eşleşmeyen kaynak kaydı var.'];

  const exampleIds = new Set<string>();
  const exampleKeys = new Set<string>();
  const eventIds = new Set<string>();
  const usedMatchIds = new Set<string>();
  for (const raw of dataset.examples) {
    if (!raw || typeof raw !== 'object') return ['Geçersiz eğitim örneği.'];
    if (Array.isArray(raw)) return ['Geçersiz eğitim örneği.'];
    const example = raw as Record<string, unknown>;
    if (!hasOnlyKeys(example, [...EXAMPLE_FIELDS])) return ['Eğitim örneği beklenmeyen alanlar içeriyor.'];
    if (typeof example.id !== 'string' || typeof example.eventId !== 'string' || !example.eventId.trim() || example.eventId.length > MAX_EXTERNAL_ID_LENGTH ||
        typeof example.sourceId !== 'string' || !sourceIds.has(example.sourceId) ||
        typeof example.sourceVideoId !== 'string' || typeof example.videoHash !== 'string' || !VIDEO_HASH.test(example.videoHash) ||
        typeof example.matchId !== 'string' || !example.matchId.trim() || example.matchId.length > MAX_EXTERNAL_ID_LENGTH || example.matchId !== example.matchId.trim() ||
        (example.player !== 'blue' && example.player !== 'red') ||
        typeof example.cardKey !== 'string' || !example.cardKey.trim() || !knownCardKeys.has(example.cardKey) ||
        !Number.isSafeInteger(example.timestampMs) || (example.timestampMs as number) < 0 ||
        typeof example.frameFileName !== 'string' || !FRAME_FILE.test(example.frameFileName) ||
        example.frameTimestampMs !== example.timestampMs ||
        typeof example.elixirBefore !== 'number' || !Number.isFinite(example.elixirBefore) || example.elixirBefore < 0 || example.elixirBefore > 10 ||
        example.annotation !== 'human-verified') return ['Eğitim örneği alanları geçersiz veya insan onayı taşımıyor.'];
    const source = sourceMap.get(example.sourceId)!;
    if (example.sourceVideoId !== source.videoId || !matchIds.has(matchIdentity(example.sourceId, example.videoHash, example.matchId))) return ['Eğitim örneği bilinen bir kaynak maçına bağlı değil.'];
    const identity = exampleIdentity(example as ReplayTrainingExample);
    let expectedId: string;
    try { expectedId = `training-${encodeURIComponent(identity)}`; } catch { return ['Eğitim örneği kimliği geçersiz Unicode içeriyor.']; }
    if (example.id !== expectedId || exampleIds.has(example.id) || exampleKeys.has(identity)) return ['Eğitim örneği yinelenmiş veya kimliği geçersiz.'];
    if (eventIds.has(example.eventId as string)) return ['Aynı olaydan birden fazla eğitim örneği var.'];
    eventIds.add(example.eventId as string);
    usedMatchIds.add(matchIdentity(example.sourceId as string, example.videoHash as string, example.matchId as string));
    exampleIds.add(example.id);
    exampleKeys.add(identity);
  }
  if (usedMatchIds.size !== matchIds.size || [...matchIds].some(id => !usedMatchIds.has(id))) return ['Kullanılmayan veya örneklerle eşleşmeyen maç kaydı var.'];
  return [];
}

export type TrainingDatasetImportReport = { dataset: ReplayTrainingDataset | null; errors: string[] };

export function importReplayTrainingDataset(
  raw: string,
  knownSources: ReplaySource[],
  knownEvents: ReplayEvent[],
  reviewDecisions: ReviewDecision[],
  knownCardKeys: ReadonlySet<string> = DEFAULT_KNOWN_CARD_KEYS
): TrainingDatasetImportReport {
  if (typeof raw !== 'string' || raw.length > MAX_IMPORT_CHARACTERS) return { dataset: null, errors: ['JSON dosyası izin verilen boyut sınırını aşıyor.'] };
  let parsed: unknown;
  try { parsed = JSON.parse(raw); } catch { return { dataset: null, errors: ['JSON okunamadı.'] }; }
  const errors = validateReplayTrainingDataset(parsed, knownSources, knownCardKeys);
  if (errors.length) return { dataset: null, errors };

  // The JSON annotation flag is not proof of human review. Rebuild from the local event
  // ledger and append-only review history, then require every imported record to match.
  const imported = parsed as ReplayTrainingDataset;
  const trusted = buildReplayTrainingDataset(knownSources, knownEvents, reviewDecisions, imported.exportedAt, knownCardKeys).dataset;
  const trustedSources = new Map(trusted.sources.map(item => [item.sourceId, item]));
  const trustedMatches = new Map(trusted.matches.map(item => [item.id, item]));
  const trustedExamples = new Map(trusted.examples.map(item => [item.id, item]));
  const provenanceMatches = imported.sources.length === trusted.sources.length &&
    imported.matches.length === trusted.matches.length && imported.examples.length === trusted.examples.length &&
    imported.sources.every(item => { const expected = trustedSources.get(item.sourceId); return Boolean(expected && sameSource(item, expected)); }) &&
    imported.matches.every(item => { const expected = trustedMatches.get(item.id); return Boolean(expected && sameMatch(item, expected)); }) &&
    imported.examples.every(item => { const expected = trustedExamples.get(item.id); return Boolean(expected && sameExample(item, expected)); });
  if (!provenanceMatches) return { dataset: null, errors: ['İçe aktarılan veri seti yerel insan onaylı olay ve inceleme geçmişiyle doğrulanamadı.'] };
  return { dataset: imported, errors: [] };
}

export function exportReplayTrainingDataset(dataset: ReplayTrainingDataset): string {
  return JSON.stringify(dataset, null, 2);
}

/** Additive and idempotent merge; conflicting example identities are rejected atomically. */
export function mergeReplayTrainingDatasets(existing: ReplayTrainingDataset, incoming: ReplayTrainingDataset): { dataset: ReplayTrainingDataset; errors: string[]; added: number; skipped: number } {
  const byId = new Map<string, ReplayTrainingExample>();
  const idByEvent = new Map<string, string>();
  for (const example of existing.examples) {
    const previous = byId.get(example.id);
    if (previous && !sameExample(previous, example)) {
      return { dataset: existing, errors: [`Mevcut veri setinde çakışan eğitim örneği kimliği: ${example.id}`], added: 0, skipped: 0 };
    }
    const eventOwner = idByEvent.get(example.eventId);
    if (eventOwner !== undefined && eventOwner !== example.id) {
      return { dataset: existing, errors: [`Mevcut veri setinde aynı olay farklı örnek kimliklerine bağlı: ${example.eventId}`], added: 0, skipped: 0 };
    }
    byId.set(example.id, example);
    idByEvent.set(example.eventId, example.id);
  }
  const existingExampleCount = byId.size;
  let skipped = 0;
  for (const example of incoming.examples) {
    const previous = byId.get(example.id);
    if (previous && !sameExample(previous, example)) {
      return { dataset: existing, errors: [`Çakışan eğitim örneği kimliği: ${example.id}`], added: 0, skipped: 0 };
    }
    if (previous) { skipped += 1; continue; }
    const eventOwner = idByEvent.get(example.eventId);
    if (eventOwner !== undefined && eventOwner !== example.id) {
      return { dataset: existing, errors: [`Aynı olay farklı eğitim örneği kimliğiyle çakışıyor: ${example.eventId}`], added: 0, skipped: 0 };
    }
    byId.set(example.id, example);
    idByEvent.set(example.eventId, example.id);
  }
  const sources = new Map<string, TrainingDatasetSource>();
  for (const source of [...existing.sources, ...incoming.sources]) {
    const previous = sources.get(source.sourceId);
    if (previous && !sameSource(previous, source)) {
      return { dataset: existing, errors: [`Çakışan kaynak kimliği: ${source.sourceId}`], added: 0, skipped: 0 };
    }
    sources.set(source.sourceId, source);
  }

  const matches = new Map<string, TrainingDatasetMatch>();
  for (const match of [...existing.matches, ...incoming.matches]) {
    const previous = matches.get(match.id);
    if (previous && !sameMatch(previous, match)) {
      return { dataset: existing, errors: [`Çakışan maç kimliği: ${match.id}`], added: 0, skipped: 0 };
    }
    matches.set(match.id, match);
  }

  const examples = [...byId.values()].sort((a, b) => a.timestampMs - b.timestampMs || a.id.localeCompare(b.id));
  return {
    dataset: { schemaVersion: 1, exportedAt: isNotOlder(incoming.exportedAt, existing.exportedAt) ? incoming.exportedAt : existing.exportedAt, sources: [...sources.values()], matches: [...matches.values()], examples },
    errors: [], added: byId.size - existingExampleCount, skipped
  };
}
