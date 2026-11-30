import { visualFeatureDistance } from './vision';

export type TowerChange = { changed: boolean; distance: number; status: 'changed' | 'unchanged' | 'unknown'; warning?: string };

/** Detects a visual change only; it never converts RGB distance into HP. */
export function compareTowerCrop(previous: number[] | null, current: number[] | null, threshold = 0.08): TowerChange {
  if (!previous?.length || !current?.length || previous.length !== current.length) return { changed: false, distance: 1, status: 'unknown', warning: 'Kule görüntü özellikleri eksik veya boyutları farklı.' };
  if (!Number.isFinite(threshold) || threshold < 0 || threshold > 1) throw new Error('Kule değişim eşiği 0 ile 1 arasında olmalı.');
  const distance = visualFeatureDistance(previous, current);
  return { changed: distance >= threshold, distance, status: distance >= threshold ? 'changed' : 'unchanged', warning: distance >= threshold ? 'Görsel değişim kule HP kaybını kanıtlamaz.' : undefined };
}
