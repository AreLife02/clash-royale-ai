export type HandObservation = {
  id: string;
  sourceId: string;
  matchId: string;
  timestampMs: number;
  player: 'blue' | 'red';
  cardKey: string;
  fileName: string;
  observedAt: string;
  kind: 'hand-presence';
};

export type HandObservationInput = Omit<HandObservation, 'id' | 'kind'>;

export function createHandObservation(input: HandObservationInput): HandObservation {
  if (!input.sourceId.trim() || !input.matchId.trim()) throw new Error('Video kaynağı ve maç kimliği gerekli.');
  if (!Number.isInteger(input.timestampMs) || input.timestampMs < 0) throw new Error('Video zaman damgası geçersiz.');
  if (!input.cardKey.trim() || !input.fileName.trim()) throw new Error('Kart ve kare bilgisi gerekli.');
  if (input.player !== 'blue' && input.player !== 'red') throw new Error('Oyuncu bilgisi geçersiz.');
  if (!Number.isFinite(Date.parse(input.observedAt))) throw new Error('Gözlem zamanı geçersiz.');
  const fingerprint = [input.sourceId, input.matchId.trim(), input.timestampMs, input.player, input.cardKey].join('|');
  return { ...input, matchId: input.matchId.trim(), id: `hand-${encodeURIComponent(fingerprint)}`, kind: 'hand-presence' };
}

export function appendHandObservation(history: HandObservation[], observation: HandObservation): HandObservation[] {
  if (observation.kind !== 'hand-presence' || history.some(item => item.id === observation.id)) return history;
  return [...history, observation].sort((a, b) => a.timestampMs - b.timestampMs || a.id.localeCompare(b.id));
}

export function normalizeHandObservations(value: unknown): HandObservation[] {
  if (!Array.isArray(value)) return [];
  const valid: HandObservation[] = [];
  for (const item of value) {
    if (!item || typeof item !== 'object') continue;
    const candidate = item as Record<string, unknown>;
    if (candidate.kind !== 'hand-presence' || typeof candidate.id !== 'string' ||
      typeof candidate.sourceId !== 'string' || !candidate.sourceId.trim() || typeof candidate.matchId !== 'string' || !candidate.matchId.trim() ||
      typeof candidate.timestampMs !== 'number' || !Number.isInteger(candidate.timestampMs) || candidate.timestampMs < 0 ||
      (candidate.player !== 'blue' && candidate.player !== 'red') || typeof candidate.cardKey !== 'string' || !candidate.cardKey.trim() ||
      typeof candidate.fileName !== 'string' || !candidate.fileName.trim() || typeof candidate.observedAt !== 'string' || !Number.isFinite(Date.parse(candidate.observedAt))) continue;
    valid.push(candidate as unknown as HandObservation);
  }
  return valid;
}
