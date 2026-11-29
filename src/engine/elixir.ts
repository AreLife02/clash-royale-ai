/**
 * İksir hesapları.
 * Doğrulanan kaynaklar: Clash Royale destek sayfası (süre çizelgesi: 1.–2. dk x1, 3. dk x2,
 * 4. dk (uzatma) x2, 5. dk x3) ve oyun rehberleri (normalde 2,8 sn'de 1 iksir). Üst sınır 10.
 * Başlangıç iksiri sabit değildir; varsayılan 5'tir ve oyunda kontrol edilmelidir.
 */
export const BASE_SECONDS_PER_ELIXIR = 2.8;
export const MAX_ELIXIR = 10;
export const DEFAULT_START_ELIXIR = 5;

/** Maç saniyesine göre iksir çarpanı (0 = maç başı). */
export function multiplierAt(second: number): number {
  if (second < 120) return 1;
  if (second < 240) return 2;
  return 3;
}

/** [from, to] saniyeleri arasında üretilen toplam iksir (üst sınırsız). */
export function generatedBetween(from: number, to: number): number {
  if (to <= from) return 0;
  const bounds = [120, 240];
  let total = 0;
  let t = from;
  while (t < to) {
    const next = Math.min(to, bounds.find(b => b > t) ?? to);
    total += ((next - t) * multiplierAt(t)) / BASE_SECONDS_PER_ELIXIR;
    t = next;
  }
  return total;
}

export type ElixirPlay = { t: number; cost: number };

export type ElixirEstimate = {
  elixir: number;
  /** Toplam harcanan iksir. */
  spent: number;
  /** Tahmin harcamayı karşılamadığı için sıfıra çekilen oynanış sayısı (veri tutarsızlığı işareti). */
  underflows: number;
};

/**
 * Bir oyuncunun iksirini tahmin eder: başlangıçtan itibaren üretim (10'da sınırlı) eksi harcamalar.
 * `plays` zaman sırasına göre olmalıdır. Elixir Collector, Ayna ve iksir veren kartlar hesaba katılmaz.
 */
export function estimateElixir(plays: readonly ElixirPlay[], now: number, start = DEFAULT_START_ELIXIR): ElixirEstimate {
  let elixir = Math.min(MAX_ELIXIR, start);
  let last = 0;
  let spent = 0;
  let underflows = 0;
  for (const p of plays) {
    if (p.t < last) throw new Error('Oynanışlar zaman sırasına göre olmalı.');
    elixir = Math.min(MAX_ELIXIR, elixir + generatedBetween(last, p.t));
    if (p.cost > elixir) underflows++;
    elixir = Math.max(0, elixir - p.cost);
    spent += p.cost;
    last = p.t;
  }
  if (now < last) throw new Error('Şimdiki zaman son oynanıştan önce olamaz.');
  elixir = Math.min(MAX_ELIXIR, elixir + generatedBetween(last, now));
  return { elixir, spent, underflows };
}

/** İksir avantajı: pozitif = bizde fazla. */
export function elixirAdvantage(own: number, opponent: number): number {
  return own - opponent;
}

/** İksir takası: harcadığımız ile rakibin harcadığı fark; pozitif = rakip daha çok harcadı (bizim lehimize). */
export function elixirTrade(ownSpent: number, opponentSpent: number): number {
  return opponentSpent - ownSpent;
}
