import { cardsByKey, cards } from '../data/catalog';
import type { Card, MatchState } from '../engine/types';
import type { NormalizedBox, VisionDetection } from './vision';

export type VisionMatchContext = Pick<MatchState,
  'ownElixir' | 'opponentElixir' | 'ownTowerHp' | 'opponentTowerHp' | 'ownDeck' | 'phase' | 'pressure'
> & {
  /** Arena rectangle in full-frame normalized coordinates. */
  arena?: NormalizedBox;
  /** The player's half of the arena; Clash Royale defaults to bottom. */
  ownSide?: 'top' | 'bottom';
};

export type VisionMatchResult = {
  state: MatchState;
  unresolvedCardLabels: string[];
  ignoredDetections: VisionDetection[];
};

function normalizeLabel(label: string): string {
  return label.trim().toLocaleLowerCase('en').replace(/[^a-z0-9]+/g, '');
}

const cardLookup = new Map<string, Card>();
for (const card of cards) {
  for (const alias of [card.key, card.name, card.nameEn]) {
    const normalized = normalizeLabel(alias);
    if (normalized && !cardLookup.has(normalized)) cardLookup.set(normalized, card);
  }
}

function findCard(label: string): Card | undefined {
  const normalized = normalizeLabel(label);
  return cardsByKey.get(label) ?? cardLookup.get(normalized);
}

function isOpponentUnit(detection: VisionDetection, context: VisionMatchContext): boolean {
  if (!context.arena) return false;
  const centerY = detection.box.y + detection.box.height / 2;
  const relativeY = (centerY - context.arena.y) / context.arena.height;
  if (relativeY < 0 || relativeY > 1) return false;
  return (context.ownSide ?? 'bottom') === 'bottom' ? relativeY < 0.5 : relativeY >= 0.5;
}

/**
 * Converts detector labels into the existing strategy-engine state shape.
 * Elixir and tower health are deliberately supplied by context: object boxes
 * alone cannot provide reliable numeric OCR values.
 */
export function visionToMatchState(
  detections: readonly VisionDetection[],
  context: VisionMatchContext
): VisionMatchResult {
  if (!Number.isFinite(context.ownElixir) || context.ownElixir < 0 || context.ownElixir > 10)
    throw new Error('Kendi iksiri 0 ile 10 arasında olmalı.');
  if (context.opponentElixir !== null && (!Number.isFinite(context.opponentElixir) || context.opponentElixir < 0 || context.opponentElixir > 10))
    throw new Error('Rakip iksiri 0 ile 10 arasında olmalı veya bilinmiyor olmalı.');

  const ownHand = new Map<string, Card>();
  const opponentThreats = new Map<string, Card>();
  const unresolved = new Set<string>();
  const ignoredDetections: VisionDetection[] = [];

  for (const detection of detections) {
    if (detection.kind !== 'card' && detection.kind !== 'unit') {
      ignoredDetections.push(detection);
      continue;
    }
    const card = findCard(detection.label);
    if (!card) {
      unresolved.add(detection.label);
      continue;
    }
    if (detection.kind === 'card') ownHand.set(card.key, card);
    else if (context.arena && isOpponentUnit(detection, context)) opponentThreats.set(card.key, card);
    else ignoredDetections.push(detection);
  }

  const threats = [...opponentThreats.values()];
  const state: MatchState = {
    mode: '1v1',
    ownElixir: context.ownElixir,
    opponentElixir: context.opponentElixir,
    ownTowerHp: context.ownTowerHp,
    opponentTowerHp: context.opponentTowerHp,
    ownHand: [...ownHand.values()],
    opponentKnownCards: threats,
    opponentThreats: threats,
    ownDeck: [...context.ownDeck],
    phase: context.phase,
    pressure: context.pressure
  };
  return { state, unresolvedCardLabels: [...unresolved], ignoredDetections };
}