import type { NormalizedPoint, UnitObservation } from '../engine/live-state';

export type UnitTrackingReport = { units: UnitObservation[]; appeared: string[]; disappeared: string[] };
const distance = (a: NormalizedPoint | null, b: NormalizedPoint | null): number => a && b ? Math.hypot(a.x - b.x, a.y - b.y) : Number.POSITIVE_INFINITY;

/** Assigns stable IDs to observations when the same side/card remains nearby between frames. */
export function trackArenaUnits(previous: readonly UnitObservation[], current: readonly UnitObservation[], maxDistance = 0.12): UnitTrackingReport {
  if (!Number.isFinite(maxDistance) || maxDistance < 0) throw new Error('maxDistance geçersiz.');
  const used = new Set<string>();
  const units = current.map((unit, index) => {
    if (previous.some(item => item.id === unit.id)) { used.add(unit.id); return unit; }
    const candidate = previous
      .filter(item => item.player === unit.player && item.cardKey === unit.cardKey && !used.has(item.id))
      .map(item => ({ item, d: distance(item.position, unit.position) }))
      .filter(item => item.d <= maxDistance)
      .sort((a, b) => a.d - b.d)[0];
    if (!candidate) return { ...unit, id: `${unit.player}-unit-${index + 1}` };
    used.add(candidate.item.id);
    return { ...unit, id: candidate.item.id };
  });
  const currentIds = new Set(units.map(unit => unit.id));
  return {
    units,
    appeared: units.filter(unit => !previous.some(item => item.id === unit.id)).map(unit => unit.id),
    disappeared: previous.filter(unit => !currentIds.has(unit.id)).map(unit => unit.id)
  };
}
