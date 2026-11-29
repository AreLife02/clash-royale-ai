import type { MatchObservation, MatchSnapshot, MatchPhase, TowerSide, TrackedValue, TrackedUnit } from './matchStateTypes';

export const DEFAULT_FRESH_SECONDS = 3;
export const STALE_AFTER_SECONDS = 12;

function tracked<T>(entry: { value: T; observedAt: string; timestampSeconds: number; confidence: number } | undefined, now: number): TrackedValue<T> {
  if (!entry) return { value: null, observedAt: null, ageSeconds: null, freshness: 'unknown', confidence: null };
  const ageSeconds = Math.max(0, now - entry.timestampSeconds);
  return {
    value: entry.value,
    observedAt: entry.observedAt,
    ageSeconds,
    freshness: ageSeconds <= DEFAULT_FRESH_SECONDS ? 'current' : ageSeconds <= STALE_AFTER_SECONDS ? 'aging' : 'stale',
    confidence: entry.confidence
  };
}

function phaseAt(seconds: number | null): MatchPhase {
  if (seconds === null) return 'unknown';
  if (seconds >= 240) return 'triple';
  if (seconds >= 120) return 'double';
  return 'single';
}

/** Combines timestamped observations. Unknown values stay unknown; no opponent-elixir guess is made. */
export function buildMatchSnapshot(input: readonly MatchObservation[], nowSeconds?: number): MatchSnapshot {
  const observations = [...input].sort((a, b) => a.timestampSeconds - b.timestampSeconds);
  const warnings: string[] = [];
  const ids = new Set<string>();
  const valid = observations.filter(item => {
    if (ids.has(item.id)) { warnings.push(`Yinelenen gözlem atlandı: ${item.id}`); return false; }
    ids.add(item.id);
    if (!Number.isFinite(item.timestampSeconds) || item.timestampSeconds < 0) { warnings.push(`Geçersiz zaman damgası: ${item.id}`); return false; }
    if (!Number.isFinite(item.confidence) || item.confidence < 0 || item.confidence > 1) { warnings.push(`Geçersiz güven değeri: ${item.id}`); return false; }
    return true;
  });
  const latest = valid[valid.length - 1];
  const elapsedSeconds = nowSeconds ?? latest?.timestampSeconds ?? null;
  if (elapsedSeconds !== null && latest && elapsedSeconds < latest.timestampSeconds) {
    warnings.push('Şimdiki zaman son gözlemden önce; son gözlem zamanı kullanıldı.');
  }
  const now = elapsedSeconds === null ? 0 : Math.max(elapsedSeconds, latest?.timestampSeconds ?? 0);

  const ownElixirEntry = [...valid].reverse().find(x => x.ownElixir !== undefined && Number.isFinite(x.ownElixir) && x.ownElixir >= 0 && x.ownElixir <= 10);
  const opponentElixirEntry = [...valid].reverse().find(x => x.opponentElixir !== undefined && x.opponentElixir !== null && Number.isFinite(x.opponentElixir) && x.opponentElixir >= 0 && x.opponentElixir <= 10);
  const ownHandEntry = [...valid].reverse().find(x => x.ownHand !== undefined && x.ownHand !== null);

  const ownPlayedCards = valid.flatMap(item => (item.ownPlayedCards ?? []).filter(card => card.trim()));
  const opponentPlayedCards = valid.flatMap(item => (item.opponentPlayedCards ?? []).filter(card => card.trim()));
  const opponentKnownCards = [...new Set([
    ...valid.flatMap(item => item.opponentKnownCards ?? []),
    ...opponentPlayedCards
  ].map(card => card.trim()).filter(Boolean))];
  const phaseEntry = [...valid].reverse().find(x => x.phase && x.phase !== 'unknown');

  const towerLatest = new Map<TowerSide, { value: { hp: number; maxHp: number }; observedAt: string; timestampSeconds: number; confidence: number }>();
  const unitsById = new Map<string, TrackedUnit>();
  for (const observation of valid) {
    for (const tower of observation.towers ?? []) {
      if (!Number.isFinite(tower.hp) || !Number.isFinite(tower.maxHp) || !Number.isFinite(tower.observedAtSeconds) || !Number.isFinite(tower.confidence) || tower.maxHp <= 0 || tower.hp < 0 || tower.hp > tower.maxHp || tower.confidence < 0 || tower.confidence > 1) {
        warnings.push(`Geçersiz kule gözlemi: ${tower.side}`);
        continue;
      }
      towerLatest.set(tower.side, { value: { hp: tower.hp, maxHp: tower.maxHp }, observedAt: observation.observedAt, timestampSeconds: tower.observedAtSeconds, confidence: tower.confidence });
    }
    for (const unit of observation.units ?? []) {
      if (!unit.id.trim() || !unit.cardKey.trim() || !Number.isFinite(unit.x) || !Number.isFinite(unit.y) || !Number.isFinite(unit.observedAtSeconds) || !Number.isFinite(unit.confidence) || unit.x < 0 || unit.x > 100 || unit.y < 0 || unit.y > 100 || unit.confidence < 0 || unit.confidence > 1) {
        warnings.push(`Geçersiz birlik gözlemi: ${unit.id || 'kimliksiz'}`);
        continue;
      }
      const ageSeconds = Math.max(0, now - unit.observedAtSeconds);
      unitsById.set(unit.id, { ...unit, ageSeconds, freshness: ageSeconds <= DEFAULT_FRESH_SECONDS ? 'current' : ageSeconds <= STALE_AFTER_SECONDS ? 'aging' : 'stale' });
    }
  }
  const towerValue = (side: TowerSide) => {
    const item = towerLatest.get(side);
    return tracked(item, now);
  };
  if (valid.length === 0) warnings.push('Henüz geçerli maç gözlemi yok.');

  return {
    elapsedSeconds: latest ? now : null,
    phase: phaseEntry?.phase ?? phaseAt(latest?.timestampSeconds ?? null),
    observationCount: valid.length,
    ownElixir: tracked(ownElixirEntry ? { value: ownElixirEntry.ownElixir!, observedAt: ownElixirEntry.observedAt, timestampSeconds: ownElixirEntry.timestampSeconds, confidence: ownElixirEntry.confidence } : undefined, now),
    opponentElixir: tracked(opponentElixirEntry ? { value: opponentElixirEntry.opponentElixir!, observedAt: opponentElixirEntry.observedAt, timestampSeconds: opponentElixirEntry.timestampSeconds, confidence: opponentElixirEntry.confidence } : undefined, now),
    ownHand: tracked(ownHandEntry ? { value: ownHandEntry.ownHand!, observedAt: ownHandEntry.observedAt, timestampSeconds: ownHandEntry.timestampSeconds, confidence: ownHandEntry.confidence } : undefined, now),
    ownPlayedCards,
    opponentPlayedCards,
    opponentKnownCards,
    opponentUnseenDeckSlots: Math.max(0, 8 - opponentKnownCards.length),
    towers: { own: towerValue('own'), opponent: towerValue('opponent') },
    units: [...unitsById.values()].sort((a, b) => a.id.localeCompare(b.id)),
    warnings
  };
}
