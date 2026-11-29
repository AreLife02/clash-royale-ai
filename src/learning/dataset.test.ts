import { describe, expect, it } from 'vitest';
import { isReplayExample, mergeExamples, parseDataset } from './dataset';
import type { ReplayExample } from './types';

const validExample: ReplayExample = {
  id: 'example-1',
  sourcePlayer: 'Mohammed Light',
  videoName: 'match.mp4',
  timestampSeconds: 42.5,
  observation: {
    ownElixir: 6,
    opponentElixir: 4,
    phase: 'single',
    opponentCards: ['hog-rider', 'fireball'],
    ownHand: ['cannon', 'knight', 'log', 'musketeer']
  },
  action: { cardKey: 'cannon', x: 45, y: 55 },
  notes: '',
  createdAt: '2026-11-29T20:00:00.000Z'
};

describe('replay dataset validation', () => {
  it('accepts a valid labelled decision', () => {
    expect(isReplayExample(validExample)).toBe(true);
    expect(parseDataset({ schemaVersion: 1, examples: [validExample] }).examples).toHaveLength(1);
  });

  it('accepts optional confirmed opponent play history', () => {
    const withHistory = { ...validExample, observation: { ...validExample.observation, opponentPlayedCards: ['hog-rider', 'fireball'] } };
    expect(isReplayExample(withHistory)).toBe(true);
    expect(parseDataset({ schemaVersion: 1, examples: [withHistory] }).examples[0].observation.opponentPlayedCards).toEqual(['hog-rider', 'fireball']);
  });

  it('rejects invalid opponent play history', () => {
    const malformed = { ...validExample, observation: { ...validExample.observation, opponentPlayedCards: ['hog-rider', 12] } };
    expect(isReplayExample(malformed)).toBe(false);
  });

  it('accepts an explicitly unknown opponent elixir', () => {
    const unknownElixir = { ...validExample, observation: { ...validExample.observation, opponentElixir: null } };
    expect(isReplayExample(unknownElixir)).toBe(true);
    expect(parseDataset({ schemaVersion: 1, examples: [unknownElixir] }).examples[0].observation.opponentElixir).toBeNull();
  });

  it.each([
    ['negative timestamp', { timestampSeconds: -1 }],
    ['elixir above ten', { observation: { ...validExample.observation, ownElixir: 11 } }],
    ['unknown phase', { observation: { ...validExample.observation, phase: 'sudden-death' } }],
    ['more than four hand cards', { observation: { ...validExample.observation, ownHand: ['a', 'b', 'c', 'd', 'e'] } }],
    ['placement outside arena', { action: { ...validExample.action, x: 101 } }],
    ['empty action card', { action: { ...validExample.action, cardKey: ' ' } }],
    ['invalid creation date', { createdAt: 'not-a-date' }]
  ])('rejects %s', (_label, patch) => {
    const malformed = { ...validExample, ...patch };
    expect(isReplayExample(malformed)).toBe(false);
  });

  it('rejects duplicate example IDs during import', () => {
    expect(() => parseDataset({
      schemaVersion: 1,
      examples: [validExample, { ...validExample, action: { ...validExample.action, x: 50 } }]
    })).toThrow('Veri kümesinde yinelenen örnek kimliği var.');
  });

  it('skips examples already present when merging datasets', () => {
    const duplicate = { ...validExample };
    const newExample = { ...validExample, id: 'example-2' };
    const merged = mergeExamples([validExample], [duplicate, newExample]);
    expect(merged.examples.map(example => example.id)).toEqual(['example-1', 'example-2']);
    expect(merged.added).toBe(1);
    expect(merged.skipped).toBe(1);
  });

  it('rejects an invalid dataset schema', () => {
    expect(() => parseDataset({ schemaVersion: 99, examples: [] })).toThrow('Desteklenmeyen veri kümesi sürümü.');
  });
});
