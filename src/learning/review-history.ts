export type ReviewDecision = {
  id: string; frameKey: string; timestampMs: number;
  decision: 'not-card' | 'verified'; updatedAt: string;
  sourceId?: string; matchId?: string; player?: 'blue' | 'red'; fileName?: string;
  cardKey?: string; suggestedCardKey?: string; eventId?: string; elixirBefore?: number;
};

export function appendReviewDecision(history: ReviewDecision[], decision: ReviewDecision): ReviewDecision[] {
  if (!decision.id || !decision.frameKey || !Number.isFinite(decision.timestampMs) || decision.timestampMs < 0) throw new Error('İnceleme kaydı için kimlik, kare anahtarı ve geçerli zaman damgası gerekli.');
  if (history.some(item => item.id === decision.id)) return history;
  return [...history, decision].sort((a, b) => a.updatedAt.localeCompare(b.updatedAt) || a.id.localeCompare(b.id));
}

export function latestReviewDecision(history: ReviewDecision[], frameKey: string): ReviewDecision | undefined {
  for (let index = history.length - 1; index >= 0; index -= 1) if (history[index].frameKey === frameKey) return history[index];
  return undefined;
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
  const columns: (keyof ReviewDecision)[] = ['id','updatedAt','decision','sourceId','matchId','player','fileName','timestampMs','cardKey','suggestedCardKey','elixirBefore','eventId','frameKey'];
  return [columns.join(','), ...history.map(item => columns.map(column => csvCell(item[column])).join(','))].join('\r\n');
}