import type { ReplayEvent, ReplayImportReport } from './types';
import { validateReplayEvents } from './validate';
/** Imports reviewed JSON events; raw video is never treated as labelled data. */
export function importReplayEvents(json: string, knownSourceIds: Set<string>): ReplayImportReport {
  let parsed: unknown;
  try { parsed = JSON.parse(json); } catch { return { events: [], errors: ['JSON okunamadı.'], warnings: [] }; }
  if (!Array.isArray(parsed)) return { events: [], errors: ['İçe aktarılan veri bir olay dizisi olmalı.'], warnings: [] };
  const events = parsed as ReplayEvent[];
  const errors = validateReplayEvents(events, knownSourceIds);
  const warnings = events.some(event => event && event.annotation === 'machine-proposed')
    ? ['Makine tarafından önerilen olaylar insan tarafından doğrulanmadan eğitim örneği sayılmamalı.'] : [];
  return { events: errors.length ? [] : events, errors, warnings };
}
