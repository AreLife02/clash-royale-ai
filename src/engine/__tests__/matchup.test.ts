import { describe, it, expect } from 'vitest';
import { cardsByKey } from '../../data/catalog';
import { counterHint, profileDeck } from '../matchup';
import type { Card } from '../types';

const c = (k: string): Card => cardsByKey.get(k)!;

describe('karşı kart ve deste profili', () => {
  it('havaya saldırabilen kart uçan karta karşı puan alır', () => {
    expect(counterHint(c('musketeer'), c('minions')).score).toBe(2);
  });

  it('havaya saldıramayan sınıflandırılmış birim eksi puan alır', () => {
    expect(counterHint(c('knight'), c('minions')).score).toBe(-1);
  });

  it('rolü bilinmeyen karta olumsuz yargı verilmez', () => {
    expect(counterHint(c('pekka'), c('minions')).score).toBe(0);
  });

  it('deste profili ortalama ve en ucuz 4 kartı hesaplar', () => {
    const deck = ['knight', 'archers', 'fireball', 'giant', 'cannon', 'minions', 'musketeer', 'zap'].map(c);
    const p = profileDeck(deck);
    expect(p.size).toBe(8);
    expect(p.averageElixir).toBeCloseTo(27 / 8, 6);
    expect(p.cheapestFourCost).toBe(2 + 3 + 3 + 3);
    expect(p.byType).toEqual({ troop: 5, spell: 2, building: 1 });
    expect(p.warnings).toHaveLength(0);
    expect(p.synergies).toHaveLength(1);
  });

  it('eksik desteyi uyarır', () => {
    const p = profileDeck(['knight', 'giant'].map(c));
    expect(p.warnings.some(w => w.includes('8 kart'))).toBe(true);
    expect(p.warnings.some(w => w.includes('büyü'))).toBe(true);
  });
});
