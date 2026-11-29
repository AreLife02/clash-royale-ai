import { DECK_SIZE, HAND_SIZE } from './cycle';

export type OpponentCardInfo = {
  key: string;
  timesPlayed: number;
  /** Bu karttan sonra oynanan kart sayısı. */
  playsSinceLast: number;
};

export type OpponentTracking = {
  /** Toplam oynanan kart sayısı. */
  totalPlays: number;
  /** Görülen farklı kartlar (ilk görülme sırasıyla). */
  seen: OpponentCardInfo[];
  /** Destenin henüz görülmemiş kart sayısı (8 − görülen). */
  unseenSlots: number;
  /**
   * Sıradaki 4 kart (eskiden yeniye): son 4 oynanan kart. En az 4 kart oynandıysa kesindir;
   * bunlar şu an rakibin elinde DEĞİLDİR. Daha az oynandıysa null.
   */
  queue: string[] | null;
  /** Bir sonraki oynanıştan sonra ele gelecek kart (sıranın başı). Bilinmiyorsa null. */
  nextToReturn: string | null;
  /** Rakibin elinde olabilecek görülmüş kartlar (sırada olmayanlar). */
  possiblyInHand: string[];
  /** 8 kartın hepsi görüldüyse elin tam hâli (4 kart), yoksa null. */
  knownHand: string[] | null;
  /** Girişte tespit edilen tutarsızlıklar (ör. bir kart çok erken tekrar oynanmış). */
  errors: string[];
};

/**
 * Rakibin oynadığı kartlardan (sırayla, anahtar listesi) döngüyü çıkarır.
 * Kurallar: bir kart oynandıktan sonra en az 4 başka kart oynanmadan tekrar oynanamaz.
 * Not: Ayna (Mirror) gibi kopyalayan kartlar bu modelde desteklenmez.
 */
export function trackOpponent(plays: readonly string[]): OpponentTracking {
  const errors: string[] = [];
  const lastIndex = new Map<string, number>();
  const counts = new Map<string, number>();

  plays.forEach((key, i) => {
    const prev = lastIndex.get(key);
    if (prev !== undefined && i - prev <= HAND_SIZE)
      errors.push(`"${key}" ${prev + 1}. oynanıştan sonra ${i + 1}. oynanışta tekrar görünüyor; arada en az ${HAND_SIZE} kart oynanmalıydı.`);
    lastIndex.set(key, i);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  });

  const seen: OpponentCardInfo[] = [...lastIndex.entries()]
    .map(([key, last]) => ({ key, timesPlayed: counts.get(key)!, playsSinceLast: plays.length - 1 - last }))
    .sort((a, b) => plays.indexOf(a.key) - plays.indexOf(b.key));

  if (seen.length > DECK_SIZE)
    errors.push(`${seen.length} farklı kart görüldü; bir deste ${DECK_SIZE} karttır.`);

  const queue = plays.length >= HAND_SIZE ? plays.slice(-HAND_SIZE) : null;
  const inQueue = new Set(queue ?? []);
  // Before four plays, every seen card is still cycling back and cannot be in hand.
  const possiblyInHand = plays.length < HAND_SIZE ? [] : seen.map(s => s.key).filter(k => !inQueue.has(k));
  const knownHand = seen.length === DECK_SIZE && queue ? possiblyInHand : null;

  return {
    totalPlays: plays.length,
    seen,
    unseenSlots: Math.max(0, DECK_SIZE - seen.length),
    queue,
    nextToReturn: queue ? queue[0] : null,
    possiblyInHand,
    knownHand,
    errors
  };
}
