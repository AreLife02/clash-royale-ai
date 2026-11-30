import type { CardVisualSample } from './vision';

/** Append to the latest persisted sample list without replacing earlier completed saves. */
export function appendCardVisualSample(
  existing: CardVisualSample[],
  incoming: CardVisualSample,
  limit = 300
): CardVisualSample[] {
  if (!Number.isInteger(limit) || limit < 1) throw new RangeError('Sample limit must be a positive integer.');
  if (existing.some(sample => sample.id === incoming.id)) return existing;
  return [...existing, incoming].slice(-limit);
}
