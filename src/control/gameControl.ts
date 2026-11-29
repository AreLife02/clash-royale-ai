/**
 * Stage 7 control boundary.
 *
 * Validates a proposed move before any future input adapter can receive it.
 * This module deliberately contains no OS/global input implementation.
 */

export type ControlObservation = {
  observedAtMs: number;
  ownElixir: number;
  ownHandCardKeys: readonly string[];
  confidence: number;
};

export type ProposedMove = {
  cardKey: string;
  elixirCost: number;
  x: number;
  y: number;
  confidence: number;
};

export type ControlSafety = {
  armed: boolean;
  emergencyStopped: boolean;
};

export type ControlGateResult =
  | { approved: true; move: ProposedMove; reason: 'validated' }
  | { approved: false; reason: ControlBlockReason };

export type ControlBlockReason =
  | 'disarmed'
  | 'emergency-stop'
  | 'missing-observation'
  | 'invalid-timestamp'
  | 'stale-observation'
  | 'future-observation'
  | 'invalid-elixir'
  | 'invalid-confidence'
  | 'low-confidence'
  | 'card-not-in-hand'
  | 'insufficient-elixir'
  | 'invalid-placement';

export const CONTROL_LIMITS = {
  maxObservationAgeMs: 1_500,
  maxFutureSkewMs: 250,
  minConfidence: 0.8
} as const;

/**
 * Pure safety gate. Pass nowMs explicitly so tests and callers use a single
 * trusted clock. A rejected move must be treated as a no-op.
 */
export function validateProposedMove(
  observation: ControlObservation | null,
  move: ProposedMove,
  safety: ControlSafety,
  nowMs: number
): ControlGateResult {
  if (safety.emergencyStopped) return { approved: false, reason: 'emergency-stop' };
  if (!safety.armed) return { approved: false, reason: 'disarmed' };
  if (!observation) return { approved: false, reason: 'missing-observation' };
  if (!Number.isFinite(nowMs) || !Number.isFinite(observation.observedAtMs)) {
    return { approved: false, reason: 'invalid-timestamp' };
  }

  const ageMs = nowMs - observation.observedAtMs;
  if (ageMs > CONTROL_LIMITS.maxObservationAgeMs) return { approved: false, reason: 'stale-observation' };
  if (ageMs < -CONTROL_LIMITS.maxFutureSkewMs) return { approved: false, reason: 'future-observation' };

  if (!Number.isFinite(observation.ownElixir) || observation.ownElixir < 0 || observation.ownElixir > 10) {
    return { approved: false, reason: 'invalid-elixir' };
  }
  if (!Number.isFinite(observation.confidence) || !Number.isFinite(move.confidence) ||
      observation.confidence < 0 || observation.confidence > 1 || move.confidence < 0 || move.confidence > 1) {
    return { approved: false, reason: 'invalid-confidence' };
  }
  if (observation.confidence < CONTROL_LIMITS.minConfidence || move.confidence < CONTROL_LIMITS.minConfidence) {
    return { approved: false, reason: 'low-confidence' };
  }
  if (!move.cardKey.trim() || !observation.ownHandCardKeys.includes(move.cardKey)) {
    return { approved: false, reason: 'card-not-in-hand' };
  }
  if (!Number.isFinite(move.elixirCost) || move.elixirCost < 1 || move.elixirCost > 10 || move.elixirCost > observation.ownElixir) {
    return { approved: false, reason: 'insufficient-elixir' };
  }
  if (!Number.isFinite(move.x) || !Number.isFinite(move.y) || move.x < 0 || move.x > 100 || move.y < 0 || move.y > 100) {
    return { approved: false, reason: 'invalid-placement' };
  }

  return { approved: true, move, reason: 'validated' };
}

/**
 * Contract for a future, explicitly supplied input adapter.
 * No live-game adapter is included in this stage.
 */
export interface GameInputAdapter {
  playCard(move: ProposedMove): Promise<void>;
  stop(): Promise<void>;
}
