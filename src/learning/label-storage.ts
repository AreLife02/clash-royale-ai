import type { ArenaUnitLabel, TowerLabel } from './arena-observations';

export const LABEL_SCHEMA_VERSION = 1;
export type ArenaLabelBundle = {
  schemaVersion: typeof LABEL_SCHEMA_VERSION;
  videoId: string;
  frameTimestampMs: number;
  units: ArenaUnitLabel[];
  towers: TowerLabel;
  savedAt: string;
};

export function serializeArenaLabels(bundle: Omit<ArenaLabelBundle, 'schemaVersion' | 'savedAt'>, now = new Date().toISOString()): string {
  if (!bundle.videoId.trim() || !Number.isSafeInteger(bundle.frameTimestampMs) || bundle.frameTimestampMs < 0) throw new Error('Etiket paketi kimliği veya zaman damgası geçersiz.');
  return JSON.stringify({ ...bundle, schemaVersion: LABEL_SCHEMA_VERSION, savedAt: now }, null, 2);
}

export function parseArenaLabels(serialized: string): ArenaLabelBundle {
  let value: unknown;
  try { value = JSON.parse(serialized); } catch { throw new Error('Etiket JSON dosyası okunamadı.'); }
  if (!value || typeof value !== 'object') throw new Error('Etiket paketi nesne olmalı.');
  const item = value as Partial<ArenaLabelBundle>;
  const frameTimestampMs = item.frameTimestampMs;
  if (item.schemaVersion !== LABEL_SCHEMA_VERSION || typeof item.videoId !== 'string' || !item.videoId.trim() ||
      typeof frameTimestampMs !== 'number' || !Number.isSafeInteger(frameTimestampMs) || frameTimestampMs < 0 || !Array.isArray(item.units) ||
      !item.towers || typeof item.towers !== 'object' || typeof item.savedAt !== 'string') {
    throw new Error('Desteklenmeyen veya eksik arena etiket paketi.');
  }
  return item as ArenaLabelBundle;
}
