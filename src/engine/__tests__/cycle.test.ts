import { describe, it, expect } from 'vitest';
import { createCycle, playCard, nextCard, playsUntilInHand, fourCardCycleCost } from '../cycle';

const start = () => createCycle(['a', 'b', 'c', 'd'], ['e', 'f', 'g', 'h']);

describe('kart döngüsü', () => {
  it('oynanan kartın yerine sıranın başı gelir, oynanan kart sona gider', () => {
    const s = playCard(start(), 'b');
    expect(s.hand).toEqual(['a', 'e', 'c', 'd']);
    expect(s.queue).toEqual(['f', 'g', 'h', 'b']);
    expect(nextCard(s)).toBe('f');
  });

  it('oynanan kart 4 kart daha oynandıktan sonra ele döner', () => {
    let s = playCard(start(), 'a');
    expect(playsUntilInHand(s, 'a')).toBe(4);
    s = playCard(s, 'b'); s = playCard(s, 'c'); s = playCard(s, 'd');
    expect(playsUntilInHand(s, 'a')).toBe(1);
    s = playCard(s, 'e');
    expect(s.hand).toContain('a');
    expect(playsUntilInHand(s, 'a')).toBe(0);
  });

  it('elde olmayan kartı oynamaya izin vermez', () => {
    expect(() => playCard(start(), 'e')).toThrow();
  });

  it('geçersiz desteyi reddeder', () => {
    expect(() => createCycle(['a', 'b', 'c'], ['e', 'f', 'g', 'h'])).toThrow();
    expect(() => createCycle(['a', 'b', 'c', 'd'], ['e', 'f', 'g', 'a'])).toThrow();
  });

  it('4 kart döngü maliyeti diğer kartların en ucuz 4\'ü', () => {
    const deck = { a: 1, b: 2, c: 3, d: 4, e: 5, f: 6, g: 7, h: 8 };
    expect(fourCardCycleCost(deck, 'a')).toBe(2 + 3 + 4 + 5);
    expect(fourCardCycleCost(deck, 'h')).toBe(1 + 2 + 3 + 4);
  });
});
