import type { CardVisualSample } from './vision';

function sameCrop(left: CardVisualSample, right: CardVisualSample): boolean {
  return ['x', 'y', 'width', 'height'].every(key => left.region[key as keyof typeof left.region] === right.region[key as keyof typeof right.region]);
}

function sameSampleIdentity(left: CardVisualSample, right: CardVisualSample): boolean {
  return left.id === right.id && left.cardKey === right.cardKey && left.timestampMs === right.timestampMs &&
    left.sourceFrame === right.sourceFrame && left.slotIndex === right.slotIndex && sameCrop(left, right);
}

function collisionId(existing: CardVisualSample[], incoming: CardVisualSample): string {
  const cropKey = encodeURIComponent(JSON.stringify([
    incoming.region.x, incoming.region.y, incoming.region.width, incoming.region.height,
    incoming.slotIndex ?? 'legacy'
  ])).slice(0, 120);
  const base = `${incoming.id}-crop-${cropKey}`;
  if (!existing.some(sample => sample.id === base)) return base;
  let suffix = 2;
  while (existing.some(sample => sample.id === `${base}-${suffix}`)) suffix += 1;
  return `${base}-${suffix}`;
}

/**
 * Appends without silently losing a previous observation. If an old producer
 * reused the same id with a different crop, the incoming sample receives a
 * deterministic collision id and both crops remain available for review/export.
 * The historical limit argument is retained for API compatibility, but it is a
 * warning threshold only: reaching it must never delete older evidence.
 */
export function appendCardVisualSample(
  existing: CardVisualSample[],
  incoming: CardVisualSample,
  limit = 300
): CardVisualSample[] {
  if (!Number.isInteger(limit) || limit < 1) throw new RangeError('Sample limit must be a positive integer.');
  if (existing.some(sample => sameSampleIdentity(sample, incoming))) return existing;
  const idCollision = existing.some(sample => sample.id === incoming.id);
  const next = idCollision ? { ...incoming, id: collisionId(existing, incoming) } : incoming;
  return [...existing, next];
}
