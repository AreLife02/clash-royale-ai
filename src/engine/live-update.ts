import { estimateElixir, type ElixirPlay } from './elixir';
import type { CardPlayObservation, LiveGameState, LivePlayer } from './live-state';
import { trackOpponent } from './opponent';

export type LiveUpdateOptions = { initialElixir?: number; elixirCostByCard?: Readonly<Record<string, number>>; deckCardKeys?: string[] };

export function applyCardPlayObservation(state: LiveGameState, play: CardPlayObservation, options: LiveUpdateOptions = {}): LiveGameState {
  const next = { ...state, capturedAtMs: play.timestampMs, recentPlays: [...state.recentPlays, play].sort((a, b) => a.timestampMs - b.timestampMs), lastAction: play };
  const player: LivePlayer = play.player === 'self' ? 'self' : 'opponent';
  const target = next[player];
  const known = [...target.cycle.knownCardKeys, ...(play.cardKey ? [play.cardKey] : [])];
  const plays = next.recentPlays.filter(item => item.player === player && item.cardKey).map(item => item.cardKey!);
  const tracking = trackOpponent(plays);
  target.cycle = { knownCardKeys: [...new Set(known)], recentPlays: next.recentPlays.filter(item => item.player === player), nextCardKey: tracking.nextToReturn, possiblyInHand: tracking.possiblyInHand, unseenSlots: tracking.unseenSlots, errors: tracking.errors };
  if (options.deckCardKeys) target.deckCardKeys = [...options.deckCardKeys];
  if (player === 'self' && options.initialElixir !== undefined && options.elixirCostByCard && next.elapsedMs !== null) {
    const costs = options.elixirCostByCard;
    const elixirPlays: ElixirPlay[] = next.recentPlays.filter(item => item.player === 'self' && item.cardKey && costs[item.cardKey] !== undefined).map(item => ({ t: item.timestampMs / 1000, cost: costs[item.cardKey!] }));
    const estimate = estimateElixir(elixirPlays, next.elapsedMs / 1000, options.initialElixir);
    target.elixir = { ...target.elixir, value: estimate.elixir, source: 'derived', status: 'inferred', score: 0.35, observedAtMs: play.timestampMs };
  }
  next.unknowns = next.unknowns.filter(item => !item.includes('kart döngüsü'));
  if (tracking.errors.length) next.unknowns.push('Kart döngüsünde tutarsızlık bulundu; rakip eli kesin değil.');
  return next;
}
