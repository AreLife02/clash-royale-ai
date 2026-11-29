import { describe, it, expect } from 'vitest';
import { trackOpponent } from '../opponent';

describe('rakip takibi', () => {
  it('4 karttan az oynandıysa sıra bilinmez', () => {
    const t = trackOpponent(['a', 'b', 'c']);
    expect(t.queue).toBeNull();
    expect(t.unseenSlots).toBe(5);
    expect(t.possiblyInHand).toEqual([]);
    expect(t.errors).toHaveLength(0);
  });

  it('son 4 oynanan kart sıradadır, ele gelecek ilk kart en eskisidir', () => {
    const t = trackOpponent(['a', 'b', 'c', 'd', 'e']);
    expect(t.queue).toEqual(['b', 'c', 'd', 'e']);
    expect(t.nextToReturn).toBe('b');
    expect(t.possiblyInHand).toEqual(['a']);
  });

  it('8 kart görüldüyse el kesin bilinir', () => {
    const t = trackOpponent(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']);
    expect(t.unseenSlots).toBe(0);
    expect(t.knownHand).toEqual(['a', 'b', 'c', 'd']);
  });

  it('kart 4 kart oynandıktan sonra tekrar oynanabilir (5. aralık geçerli)', () => {
    const t = trackOpponent(['a', 'b', 'c', 'd', 'e', 'a']);
    expect(t.errors).toHaveLength(0);
    expect(t.seen.find(s => s.key === 'a')?.timesPlayed).toBe(2);
  });

  it('çok erken tekrar oynanan kartı hata olarak bildirir', () => {
    const t = trackOpponent(['a', 'b', 'c', 'd', 'a']);
    expect(t.errors).toHaveLength(1);
  });

  it('8\'den fazla farklı kart hata sayılır', () => {
    const t = trackOpponent(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i']);
    expect(t.errors.length).toBeGreaterThan(0);
  });
});
