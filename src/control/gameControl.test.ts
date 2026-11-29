import { describe, expect, it } from 'vitest';
import { validateProposedMove, type ControlObservation, type ProposedMove } from './gameControl';

const observation: ControlObservation = {
  observedAtMs: 10_000,
  ownElixir: 6,
  ownHandCardKeys: ['knight', 'log'],
  confidence: 0.95
};
const move: ProposedMove = {
  cardKey: 'knight',
  elixirCost: 3,
  x: 45,
  y: 60,
  confidence: 0.91
};
const armed = { armed: true, emergencyStopped: false };

describe('game control safety gate', () => {
  it('approves a fresh, confident, affordable card that is in hand', () => {
    expect(validateProposedMove(observation, move, armed, 10_500)).toEqual({
      approved: true, move, reason: 'validated'
    });
  });

  it('blocks all moves while disarmed or emergency-stopped', () => {
    expect(validateProposedMove(observation, move, { armed: false, emergencyStopped: false }, 10_500))
      .toMatchObject({ approved: false, reason: 'disarmed' });
    expect(validateProposedMove(observation, move, { armed: true, emergencyStopped: true }, 10_500))
      .toMatchObject({ approved: false, reason: 'emergency-stop' });
  });

  it('rejects missing, stale, future, and invalid-time observations', () => {
    expect(validateProposedMove(null, move, armed, 10_500))
      .toMatchObject({ approved: false, reason: 'missing-observation' });
    expect(validateProposedMove(observation, move, armed, 12_000))
      .toMatchObject({ approved: false, reason: 'stale-observation' });
    expect(validateProposedMove({ ...observation, observedAtMs: 11_000 }, move, armed, 10_500))
      .toMatchObject({ approved: false, reason: 'future-observation' });
    expect(validateProposedMove({ ...observation, observedAtMs: Number.NaN }, move, armed, 10_500))
      .toMatchObject({ approved: false, reason: 'invalid-timestamp' });
  });

  it('rejects low-confidence observations and moves', () => {
    expect(validateProposedMove({ ...observation, confidence: 0.5 }, move, armed, 10_500))
      .toMatchObject({ approved: false, reason: 'low-confidence' });
    expect(validateProposedMove(observation, { ...move, confidence: 0.5 }, armed, 10_500))
      .toMatchObject({ approved: false, reason: 'low-confidence' });
  });

  it('rejects cards outside the verified hand and unaffordable cards', () => {
    expect(validateProposedMove(observation, { ...move, cardKey: 'hog-rider' }, armed, 10_500))
      .toMatchObject({ approved: false, reason: 'card-not-in-hand' });
    expect(validateProposedMove(observation, { ...move, elixirCost: 7 }, armed, 10_500))
      .toMatchObject({ approved: false, reason: 'insufficient-elixir' });
  });

  it('rejects invalid elixir and out-of-arena placements', () => {
    expect(validateProposedMove({ ...observation, ownElixir: 12 }, move, armed, 10_500))
      .toMatchObject({ approved: false, reason: 'invalid-elixir' });
    expect(validateProposedMove(observation, { ...move, x: 120 }, armed, 10_500))
      .toMatchObject({ approved: false, reason: 'invalid-placement' });
  });
});
