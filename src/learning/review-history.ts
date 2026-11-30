export type ReviewDecision = {
  id: string; frameKey: string; timestampMs: number;
  decision: 'not-card' | 'verified'; updatedAt: string;
  sourceId?: string; matchId?: string; player?: 'blue' | 'red'; fileName?: string; videoId?: string;
  cardKey?: string; suggestedCardKey?: string; eventId?: string; elixirBefore?: number;
};

function compareDecisionTime(left: ReviewDecision, right: ReviewDecision): number {
  const leftTime = Date.parse(left.updatedAt);
  const rightTime = Date.parse(right.updatedAt);
  if (Number.isFinite(leftTime) && Number.isFinite(rightTime) && leftTime !== rightTime) return leftTime - rightTime;
  return left.updatedAt.localeCompare(right.updatedAt);
}

function sameReviewDecision(left: ReviewDecision, right: ReviewDecision): boolean {
  const fields: (keyof ReviewDecision)[] = ['id', 'frameKey', 'timestampMs', 'decision', 'updatedAt', 'sourceId', 'matchId', 'player', 'fileName', 'videoId', 'cardKey', 'suggestedCardKey', 'eventId', 'elixirBefore'];
  return fields.every(field => left[field] === right[field]);
}

export function appendReviewDecision(history: ReviewDecision[], decision: ReviewDecision): ReviewDecision[] {
  if (!decision.id || !decision.frameKey || !Number.isFinite(decision.timestampMs) || decision.timestampMs < 0) throw new Error('İnceleme kaydı için kimlik, kare anahtarı ve geçerli zaman damgası gerekli.');
  if (history.some(item => item.id === decision.id)) return history;
  return [...history, decision].sort((a, b) => compareDecisionTime(a, b) || a.id.localeCompare(b.id));
}

export function latestReviewDecision(history: ReviewDecision[], frameKey: string): ReviewDecision | undefined {
  return history.filter(item => item.frameKey === frameKey).reduce<ReviewDecision | undefined>(
    (latest, item) => !latest || compareDecisionTime(item, latest) >= 0 ? item : latest,
    undefined
  );
}

export function serializeReviewHistory(history: ReviewDecision[], exportedAt = new Date().toISOString()): string {
  return JSON.stringify({ schemaVersion: 1, exportedAt, recordCount: history.length, decisions: history }, null, 2);
}

function csvCell(value: unknown): string {
  let text = value === undefined || value === null ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = "'" + text;
  return '"' + text.replace(/"/g, '""') + '"';
}

export function reviewHistoryToCsv(history: ReviewDecision[]): string {
  const columns: (keyof ReviewDecision)[] = ['id','updatedAt','decision','sourceId','matchId','player','videoId','fileName','timestampMs','cardKey','suggestedCardKey','elixirBefore','eventId','frameKey'];
  return [columns.join(','), ...history.map(item => columns.map(column => csvCell(item[column])).join(','))].join(String.fromCharCode(13, 10));
}

export type ReviewHistoryImportReport = {
  decisions: ReviewDecision[];
  errors: string[];
  added: number;
  skipped: number;
};

const MAX_REVIEW_IMPORT_CHARACTERS = 5 * 1024 * 1024;
const MAX_REVIEW_IMPORT_RECORDS = 100_000;
const REVIEW_DECISION_FIELDS = ['id', 'frameKey', 'timestampMs', 'decision', 'updatedAt', 'sourceId', 'matchId', 'player', 'fileName', 'videoId', 'cardKey', 'suggestedCardKey', 'eventId', 'elixirBefore'] as const;

function hasOnlyReviewFields(value: Record<string, unknown>): boolean {
  return Object.keys(value).every(key => (REVIEW_DECISION_FIELDS as readonly string[]).includes(key));
}

function isOptionalString(value: unknown): boolean {
  return value === undefined || typeof value === 'string';
}

function normalizeImportedDecision(value: unknown, index: number): ReviewDecision | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const item = value as Record<string, unknown>;
  if (!hasOnlyReviewFields(item)) return null;
  if (typeof item.frameKey !== 'string' || !item.frameKey.trim() || item.frameKey.length > 512) return null;
  if (typeof item.timestampMs !== 'number' || !Number.isSafeInteger(item.timestampMs) || item.timestampMs < 0) return null;
  if (item.decision !== 'verified' && item.decision !== 'not-card') return null;
  if (typeof item.updatedAt !== 'string' || !Number.isFinite(Date.parse(item.updatedAt))) return null;
  if (item.id !== undefined && (typeof item.id !== 'string' || !item.id.trim() || item.id.length > 512)) return null;
  if (item.player !== undefined && item.player !== 'blue' && item.player !== 'red') return null;
  for (const key of ['sourceId', 'matchId', 'videoId', 'fileName', 'cardKey', 'suggestedCardKey', 'eventId']) {
    if (!isOptionalString(item[key]) || (typeof item[key] === 'string' && item[key].length > 512)) return null;
  }
  if (item.elixirBefore !== undefined && (typeof item.elixirBefore !== 'number' || !Number.isFinite(item.elixirBefore) || item.elixirBefore < 0 || item.elixirBefore > 10)) return null;
  const legacyId = ['legacy', item.frameKey, item.timestampMs, item.decision, item.updatedAt, index].map(part => encodeURIComponent(String(part))).join('-');
  return {
    id: typeof item.id === 'string' ? item.id : legacyId,
    frameKey: item.frameKey,
    timestampMs: item.timestampMs,
    decision: item.decision,
    updatedAt: item.updatedAt,
    ...(typeof item.sourceId === 'string' ? { sourceId: item.sourceId } : {}),
    ...(typeof item.matchId === 'string' ? { matchId: item.matchId } : {}),
    ...(item.player === 'blue' || item.player === 'red' ? { player: item.player } : {}),
    ...(typeof item.videoId === 'string' ? { videoId: item.videoId } : {}),
    ...(typeof item.fileName === 'string' ? { fileName: item.fileName } : {}),
    ...(typeof item.cardKey === 'string' ? { cardKey: item.cardKey } : {}),
    ...(typeof item.suggestedCardKey === 'string' ? { suggestedCardKey: item.suggestedCardKey } : {}),
    ...(typeof item.eventId === 'string' ? { eventId: item.eventId } : {}),
    ...(typeof item.elixirBefore === 'number' ? { elixirBefore: item.elixirBefore } : {})
  };
}

export function normalizeStoredReviewHistory(value: unknown): ReviewDecision[] {
  if (!Array.isArray(value)) return [];
  return value.map((item, index) => normalizeImportedDecision(item, index)).filter((item): item is ReviewDecision => item !== null);
}

export function importReviewHistory(raw: string, existing: ReviewDecision[]): ReviewHistoryImportReport {
  if (typeof raw !== 'string' || raw.length > MAX_REVIEW_IMPORT_CHARACTERS) return { decisions: existing, errors: ['İnceleme geçmişi dosyası izin verilen boyut sınırını aşıyor.'], added: 0, skipped: 0 };
  const errors: string[] = [];
  let payload: unknown;
  try { payload = JSON.parse(raw); } catch { return { decisions: existing, errors: ['İnceleme geçmişi JSON biçiminde değil.'], added: 0, skipped: 0 }; }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return { decisions: existing, errors: ['Geçersiz inceleme geçmişi dosyası.'], added: 0, skipped: 0 };
  }
  const envelope = payload as Record<string, unknown>;
  if (Object.keys(envelope).some(key => !['schemaVersion', 'exportedAt', 'recordCount', 'decisions'].includes(key)) ||
      envelope.schemaVersion !== 1 || !Array.isArray(envelope.decisions)) {
    return { decisions: existing, errors: ['Desteklenmeyen geçmiş sürümü veya karar listesi eksik.'], added: 0, skipped: 0 };
  }
  if (envelope.decisions.length > MAX_REVIEW_IMPORT_RECORDS) return { decisions: existing, errors: ['İnceleme geçmişi kayıt sınırını aşıyor.'], added: 0, skipped: 0 };
  if (envelope.exportedAt !== undefined && (typeof envelope.exportedAt !== 'string' || !Number.isFinite(Date.parse(envelope.exportedAt)))) {
    return { decisions: existing, errors: ['Dışa aktarma zamanı geçersiz.'], added: 0, skipped: 0 };
  }
  if (envelope.recordCount !== undefined && envelope.recordCount !== envelope.decisions.length) {
    return { decisions: existing, errors: ['Kayıt sayısı dosya içeriğiyle eşleşmiyor.'], added: 0, skipped: 0 };
  }
  const normalized: ReviewDecision[] = [];
  envelope.decisions.forEach((value, index) => {
    const item = normalizeImportedDecision(value, index);
    if (!item) errors.push(`Geçersiz inceleme kaydı: ${index + 1}`);
    else normalized.push(item);
  });
  if (errors.length) return { decisions: existing, errors, added: 0, skipped: 0 };

  const normalizedExisting = normalizeStoredReviewHistory(existing);
  const byId = new Map(normalizedExisting.map(item => [item.id, item]));
  const incoming = new Map<string, ReviewDecision>();
  let skipped = 0;
  for (const item of normalized) {
    const previousIncoming = incoming.get(item.id);
    if (previousIncoming) {
      if (!sameReviewDecision(previousIncoming, item)) errors.push(`Dosya içinde çakışan kayıt kimliği: ${item.id}`);
      else skipped += 1;
      continue;
    }
    incoming.set(item.id, item);
    const previous = byId.get(item.id);
    if (previous) {
      if (!sameReviewDecision(previous, item)) errors.push(`Mevcut geçmişle çakışan kayıt kimliği: ${item.id}`);
      else skipped += 1;
    }
  }
  if (errors.length) return { decisions: existing, errors, added: 0, skipped: 0 };
  const additions = [...incoming.values()].filter(item => !byId.has(item.id));
  const decisions = [...normalizedExisting, ...additions].sort((a, b) => compareDecisionTime(a, b) || a.id.localeCompare(b.id));
  return { decisions, errors: [], added: additions.length, skipped };
}
