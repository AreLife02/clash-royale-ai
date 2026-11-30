import type { ReplayEvent, ReplayImportReport } from './types';
import { validateReplayEvents } from './validate';

const MAX_REPLAY_IMPORT_CHARACTERS = 5 * 1024 * 1024;
const MAX_REPLAY_IMPORT_EVENTS = 100_000;
/** Imports reviewed JSON events; raw video is never treated as labelled data. */
export function importReplayEvents(json: string, knownSourceIds: Set<string>): ReplayImportReport {
  if (typeof json !== 'string' || json.length > MAX_REPLAY_IMPORT_CHARACTERS) return { events: [], errors: ['Replay JSON dosyası izin verilen boyut sınırını aşıyor.'], warnings: [] };
  let parsed: unknown;
  try { parsed = JSON.parse(json); } catch { return { events: [], errors: ['JSON okunamadı.'], warnings: [] }; }
  if (!Array.isArray(parsed)) return { events: [], errors: ['İçe aktarılan veri bir olay dizisi olmalı.'], warnings: [] };
  if (parsed.length > MAX_REPLAY_IMPORT_EVENTS) return { events: [], errors: ['Replay olay sayısı izin verilen sınırı aşıyor.'], warnings: [] };
  const events = parsed as ReplayEvent[];
  const errors = validateReplayEvents(events, knownSourceIds);
  const warnings = events.some(event => event && event.annotation === 'machine-proposed')
    ? ['Makine tarafından önerilen olaylar insan tarafından doğrulanmadan eğitim örneği sayılmamalı.'] : [];
  return { events: errors.length ? [] : events, errors, warnings };
}
