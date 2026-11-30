import type { ReplayEvent } from './types';

export type ReplayMatchSnapshot = {
  matchId: string;
  timestampMs: number;
  blue: { knownPlayedCards: string[]; lastKnownElixir: number | null; towerDamage: number };
  red: { knownPlayedCards: string[]; lastKnownElixir: number | null; towerDamage: number };
  phase: ReplayEvent['phase'] | null;
  result: ReplayEvent['result'] | null;
  unknowns: string[];
};

/** Reconstructs only fields explicitly present in verified events; never guesses hand or elixir regeneration. */
export function reconstructReplaySnapshot(events: ReplayEvent[], matchId: string, timestampMs: number): ReplayMatchSnapshot {
  const relevant = events
    .filter(event => event.matchId === matchId && event.timestampMs <= timestampMs && event.annotation === 'human-verified')
    .sort((a, b) => a.timestampMs - b.timestampMs);
  const blueCards: string[] = [], redCards: string[] = [];
  let blueElixir: number | null = null, redElixir: number | null = null;
  let blueDamage = 0, redDamage = 0;
  let phase: ReplayEvent['phase'] | null = null, result: ReplayEvent['result'] | null = null;
  for (const event of relevant) {
    if (event.type === 'card-play' && event.cardKey) {
      (event.player === 'blue' ? blueCards : redCards).push(event.cardKey);
      if (event.elixirBefore !== undefined) {
        if (event.player === 'blue') blueElixir = event.elixirBefore;
        else redElixir = event.elixirBefore;
      }
    }
    if (event.type === 'tower-damage' && event.amount !== undefined) {
      if (event.player === 'blue') redDamage += event.amount;
      else blueDamage += event.amount;
    }
    if (event.type === 'phase-change' && event.phase) phase = event.phase;
    if (event.type === 'match-result' && event.result) result = event.result;
  }
  const unknowns = ['Anlık el ve sonraki kart sırası olaylardan tek başına çıkarılamaz.', 'İksir yenilenmesi modellenmediği için son kayıtlı değer güncel iksir değildir.', 'Kule HP başlangıç değeri ve iyileştirme/hasar doğrulaması olmadan bilinmiyor.'];
  if (!relevant.length) unknowns.unshift('Bu zaman damgasına kadar insan tarafından doğrulanmış olay yok.');
  return {
    matchId, timestampMs,
    blue: { knownPlayedCards: blueCards, lastKnownElixir: blueElixir, towerDamage: blueDamage },
    red: { knownPlayedCards: redCards, lastKnownElixir: redElixir, towerDamage: redDamage },
    phase, result, unknowns
  };
}
