import type { ReplayDataset, ReplayExample } from './types';

export const DATASET_SCHEMA_VERSION = 1;
export const DATASET_STORAGE_KEY = 'clash-royale-ai.replay-dataset.v1';
export const MAX_DATASET_EXAMPLES = 5000;

const MATCH_PHASES = new Set(['single', 'double', 'triple', 'overtime']);

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isStringArray(value: unknown, maximumLength: number): value is string[] {
  return Array.isArray(value)
    && value.length <= maximumLength
    && value.every(item => typeof item === 'string' && item.trim().length > 0);
}

export function emptyDataset(): ReplayDataset {
  return { schemaVersion: DATASET_SCHEMA_VERSION, examples: [] };
}

export function isReplayExample(value: unknown): value is ReplayExample {
  if (!value || typeof value !== 'object') return false;
  const item = value as Partial<ReplayExample>;
  const observation = item.observation;
  const action = item.action;

  if (
    typeof item.id !== 'string' || !item.id.trim()
    || typeof item.sourcePlayer !== 'string'
    || typeof item.videoName !== 'string' || !item.videoName.trim()
    || !isFiniteNumber(item.timestampSeconds) || item.timestampSeconds < 0
    || typeof item.notes !== 'string'
    || typeof item.createdAt !== 'string' || !Number.isFinite(Date.parse(item.createdAt))
  ) return false;

  if (item.frameAssetId !== undefined && (typeof item.frameAssetId !== 'string' || !item.frameAssetId.trim())) {
    return false;
  }

  if (!observation || typeof observation !== 'object' || !action || typeof action !== 'object') {
    return false;
  }

  const opponentElixirValid = observation.opponentElixir === null
    || (isFiniteNumber(observation.opponentElixir) && observation.opponentElixir >= 0 && observation.opponentElixir <= 10);
  if (
    !isFiniteNumber(observation.ownElixir) || observation.ownElixir < 0 || observation.ownElixir > 10
    || !opponentElixirValid
    || !MATCH_PHASES.has(observation.phase)
    || !isStringArray(observation.opponentCards, 8)
    || !isStringArray(observation.ownHand, 4)
  ) return false;

  return typeof action.cardKey === 'string'
    && action.cardKey.trim().length > 0
    && isFiniteNumber(action.x) && action.x >= 0 && action.x <= 100
    && isFiniteNumber(action.y) && action.y >= 0 && action.y <= 100;
}

export function parseDataset(raw: unknown): ReplayDataset {
  if (!raw || typeof raw !== 'object') throw new Error('Dosya geçerli bir veri kümesi değil.');
  const value = raw as Partial<ReplayDataset>;
  if (value.schemaVersion !== DATASET_SCHEMA_VERSION || !Array.isArray(value.examples)) {
    throw new Error('Desteklenmeyen veri kümesi sürümü.');
  }
  if (value.examples.length > MAX_DATASET_EXAMPLES) {
    throw new Error(`En fazla ${MAX_DATASET_EXAMPLES} örnek içe aktarılabilir.`);
  }
  const invalidIndex = value.examples.findIndex(example => !isReplayExample(example));
  if (invalidIndex !== -1) throw new Error(`${invalidIndex + 1}. örnek hatalı veya eksik.`);

  const ids = value.examples.map(example => (example as ReplayExample).id);
  if (new Set(ids).size !== ids.length) {
    throw new Error('Veri kümesinde yinelenen örnek kimliği var.');
  }

  return { schemaVersion: DATASET_SCHEMA_VERSION, examples: value.examples as ReplayExample[] };
}

export function mergeExamples(
  existing: readonly ReplayExample[],
  incoming: readonly ReplayExample[]
): { examples: ReplayExample[]; added: number; skipped: number } {
  const ids = new Set(existing.map(example => example.id));
  const additions = incoming.filter(example => {
    if (ids.has(example.id)) return false;
    ids.add(example.id);
    return true;
  });
  return {
    examples: [...existing, ...additions],
    added: additions.length,
    skipped: incoming.length - additions.length
  };
}

export function saveDataset(dataset: ReplayDataset): void {
  localStorage.setItem(DATASET_STORAGE_KEY, JSON.stringify(dataset));
}

export function loadDataset(): ReplayDataset {
  try {
    const raw = localStorage.getItem(DATASET_STORAGE_KEY);
    return raw ? parseDataset(JSON.parse(raw)) : emptyDataset();
  } catch {
    return emptyDataset();
  }
}
