import type {
  Confidence, LiveGameState, LivePlayer, Lane, NormalizedPoint, TowerState, UnitObservation
} from '../engine/live-state';
import { isNormalizedPoint } from '../engine/live-state';

export type ArenaUnitLabel = {
  id: string;
  player: LivePlayer;
  cardKey: string | null;
  position: NormalizedPoint;
  lane: Lane;
  hpRatio: number | null;
  targetId?: string | null;
};

export type TowerLabel = Partial<Pick<TowerState, 'leftHp' | 'rightHp' | 'kingHp'>>;

const manualConfidence = (): Confidence => ({ score: 1, source: 'manual', status: 'observed' });

export function createManualUnitObservation(label: ArenaUnitLabel, observedAtMs: number): UnitObservation {
  if (!label.id.trim()) throw new Error('Birlik etiketi kimliği boş olamaz.');
  if (!isNormalizedPoint(label.position)) throw new Error('Birlik konumu 0 ile 1 arasında olmalı.');
  if (label.hpRatio !== null && (!Number.isFinite(label.hpRatio) || label.hpRatio < 0 || label.hpRatio > 1)) {
    throw new Error('Birlik can oranı 0 ile 1 arasında olmalı.');
  }
  if (!Number.isSafeInteger(observedAtMs) || observedAtMs < 0) throw new Error('Gözlem zamanı geçersiz.');
  return {
    id: label.id.trim(),
    player: label.player,
    cardKey: label.cardKey?.trim() || null,
    position: label.position,
    hpRatio: label.hpRatio,
    targetId: label.targetId?.trim() || null,
    lane: label.lane,
    confidence: manualConfidence(),
    observedAtMs
  };
}

export function applyManualArenaObservations(
  state: LiveGameState,
  labels: readonly ArenaUnitLabel[],
  towers: TowerLabel = {}
): LiveGameState {
  const units = labels.map(label => createManualUnitObservation(label, state.capturedAtMs));
  const next: LiveGameState = {
    ...state,
    units,
    self: { ...state.self, tower: applyTowerLabels(state.self.tower, towers, state.capturedAtMs) },
    unknowns: state.unknowns.filter(item =>
      !item.includes('Arena birlikleri') && !item.includes('Kule canları')
    )
  };
  if (!units.length) next.unknowns.push('Arena birlikleri için insan etiketi bulunmuyor.');
  if (towers.leftHp === undefined && towers.rightHp === undefined && towers.kingHp === undefined) {
    next.unknowns.push('Kule canları için insan etiketi bulunmuyor.');
  }
  return next;
}

function applyTowerLabels(current: TowerState, labels: TowerLabel, observedAtMs: number): TowerState {
  const hasAny = labels.leftHp !== undefined || labels.rightHp !== undefined || labels.kingHp !== undefined;
  return {
    ...current,
    leftHp: labels.leftHp ?? current.leftHp,
    rightHp: labels.rightHp ?? current.rightHp,
    kingHp: labels.kingHp ?? current.kingHp,
    confidence: hasAny ? manualConfidence() : current.confidence,
    observedAtMs: hasAny ? observedAtMs : current.observedAtMs
  };
}
