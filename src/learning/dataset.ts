import type { ReplayDataset, ReplayExample } from './types';

export const DATASET_SCHEMA_VERSION = 1;
export const DATASET_STORAGE_KEY = 'clash-royale-ai.replay-dataset.v1';
export const MAX_DATASET_EXAMPLES = 5000;

export function emptyDataset(): ReplayDataset {
  return { schemaVersion: DATASET_SCHEMA_VERSION, examples: [] };
}

export function isReplayExample(value: unknown): value is ReplayExample {
  if (!value || typeof value !== 'object') return false;
  const item = value as Partial<ReplayExample>;
  const observation = item.observation;
  const action = item.action;
  return typeof item.id === 'string'
    && typeof item.sourcePlayer === 'string'
    && typeof item.videoName === 'string'
    && typeof item.timestampSeconds === 'number'
    && Number.isFinite(item.timestampSeconds)
    && !!observation
    && Number.isFinite(observation.ownElixir)
    && Number.isFinite(observation.opponentElixir)
    && Array.isArray(observation.opponentCards)
    && Array.isArray(observation.ownHand)
    && !!action
    && typeof action.cardKey === 'string'
    && Number.isFinite(action.x)
    && Number.isFinite(action.y)
    && typeof item.notes === 'string'
    && typeof item.createdAt === 'string';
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
  return { schemaVersion: DATASET_SCHEMA_VERSION, examples: value.examples };
}

export function saveDataset(dataset: ReplayDataset): void {
  localStorage.setItem(DATASET_STORAGE_KEY, JSON.stringify(dataset));
}

export function loadDataset(): ReplayDataset {
  try {
    const raw = localStorage.getItem(DATASET_STORAGE_KEY);
    return raw ? parseDataset(JSON.parse(raw)) : { schemaVersion: DATASET_SCHEMA_VERSION, examples: [] };
  } catch {
    return { schemaVersion: DATASET_SCHEMA_VERSION, examples: [] };
  }
}
