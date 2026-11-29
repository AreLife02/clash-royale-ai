import { describe, it, expect } from 'vitest';
import { generatedBetween, estimateElixir, multiplierAt, elixirAdvantage, elixirTrade } from '../elixir';

describe('iksir', () => {
  it('çarpanlar süre çizelgesine uyar', () => {
    expect(multiplierAt(0)).toBe(1);
    expect(multiplierAt(119)).toBe(1);
    expect(multiplierAt(120)).toBe(2);
    expect(multiplierAt(239)).toBe(2);
    expect(multiplierAt(240)).toBe(3);
  });

  it('normalde 2,8 saniyede 1 iksir üretilir', () => {
    expect(generatedBetween(0, 28)).toBeCloseTo(10, 6);
  });

  it('çift iksirde üretim iki katıdır, sınırlar arası doğru toplanır', () => {
    expect(generatedBetween(120, 148)).toBeCloseTo(20, 6);
    // 110-130: 10 sn x1 + 10 sn x2
    expect(generatedBetween(110, 130)).toBeCloseTo(10 / 2.8 + 20 / 2.8, 6);
  });

  it('üst sınır 10\'dur', () => {
    expect(estimateElixir([], 100, 5).elixir).toBe(10);
  });

  it('harcama düşülür, sonra yeniden üretilir', () => {
    const e = estimateElixir([{ t: 0, cost: 5 }], 14, 5);
    expect(e.elixir).toBeCloseTo(0 + 14 / 2.8, 6);
    expect(e.spent).toBe(5);
    expect(e.underflows).toBe(0);
  });

  it('karşılanamayan harcamayı tutarsızlık olarak sayar', () => {
    const e = estimateElixir([{ t: 0, cost: 8 }], 0, 5);
    expect(e.underflows).toBe(1);
    expect(e.elixir).toBe(0);
  });

  it('zamanı geriye giden girişi reddeder', () => {
    expect(() => estimateElixir([{ t: 10, cost: 1 }, { t: 5, cost: 1 }], 20)).toThrow();
  });

  it('avantaj ve takas işareti doğru', () => {
    expect(elixirAdvantage(6, 4)).toBe(2);
    expect(elixirTrade(3, 5)).toBe(2);
  });
});
