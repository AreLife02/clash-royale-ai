import { useMemo, useState } from 'react';
import { buildMatchSnapshot } from '../engine/matchState';
import type { MatchObservation } from '../engine/matchStateTypes';

const demo: MatchObservation[] = [
  { id: 'frame-1', observedAt: '2026-11-30T00:00:00.000Z', timestampSeconds: 42, source: 'manual', confidence: 1, ownElixir: 6, ownHand: ['knight', 'log', 'fireball', 'musketeer'], opponentPlayedCards: ['hog-rider', 'fireball'], towers: [{ side: 'own', hp: 2780, maxHp: 3000, observedAtSeconds: 42, confidence: 1 }] },
  { id: 'frame-2', observedAt: '2026-11-30T00:00:03.000Z', timestampSeconds: 45, source: 'manual', confidence: 1, ownElixir: 5, opponentPlayedCards: ['ice-spirit'], units: [{ id: 'enemy-hog-1', cardKey: 'hog-rider', side: 'opponent', x: 44, y: 68, observedAtSeconds: 45, confidence: 1 }] }
];

function valueLabel(value: number | null, suffix = '') {
  return value === null ? 'Bilinmiyor' : `${value}${suffix}`;
}
function freshnessLabel(value: string) {
  return value === 'current' ? 'Güncel' : value === 'aging' ? 'Eskimekte' : value === 'stale' ? 'Eski gözlem' : 'Veri yok';
}

type Props = { observations?: MatchObservation[]; title?: string; description?: string };

export default function MatchStatePanel({ observations: suppliedObservations, title, description }: Props) {
  const [observations, setObservations] = useState<MatchObservation[]>(demo);
  const [json, setJson] = useState('');
  const [error, setError] = useState('');
  const activeObservations = suppliedObservations ?? observations;
  const snapshot = useMemo(() => buildMatchSnapshot(activeObservations), [activeObservations]);
  function addObservation() {
    try {
      const parsed = JSON.parse(json) as MatchObservation;
      if (!parsed || typeof parsed !== 'object' || typeof parsed.id !== 'string') throw new Error('Gözlem JSON biçimi geçersiz.');
      setObservations(current => [...current, parsed]);
      setJson('');
      setError('');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Gözlem eklenemedi.');
    }
  }
  return <section className="panel match-state-panel">
    <div className="section-title"><div><h2>{title ?? 'Birleştirilmiş maç durumu'}</h2><p>{description ?? 'Manuel / sentetik gözlemler · gerçek görüntü modeli bağlı değil'}</p></div><span className="pill">{snapshot.observationCount} gözlem</span></div>
    <div className="state-grid">
      <article><small>Kendi iksirin</small><strong>{valueLabel(snapshot.ownElixir.value)}</strong><small>{freshnessLabel(snapshot.ownElixir.freshness)}</small></article>
      <article><small>Rakip iksiri</small><strong>{valueLabel(snapshot.opponentElixir.value)}</strong><small>{freshnessLabel(snapshot.opponentElixir.freshness)}</small></article>
      <article><small>Maç süresi</small><strong>{snapshot.elapsedSeconds === null ? 'Bilinmiyor' : `${Math.floor(snapshot.elapsedSeconds / 60)}:${String(Math.floor(snapshot.elapsedSeconds % 60)).padStart(2, '0')}`}</strong><small>{snapshot.phase}</small></article>
      <article><small>Oyuncunun eli</small><strong>{snapshot.ownHand.value?.join(', ') ?? 'Bilinmiyor'}</strong><small>{freshnessLabel(snapshot.ownHand.freshness)}</small></article>
    </div>
    <h3>Kuleler</h3>
    <div className="state-grid">
      {(['own', 'opponent'] as const).map(side => <article key={side}><small>{side === 'own' ? 'Kendi kulen' : 'Rakip kule'}</small><strong>{snapshot.towers[side].value ? `${snapshot.towers[side].value!.hp} / ${snapshot.towers[side].value!.maxHp}` : 'Bilinmiyor'}</strong><small>{freshnessLabel(snapshot.towers[side].freshness)}</small></article>)}
    </div>
    <h3>Kart geçmişi</h3>
    <p>Kendi oynadıkların: {snapshot.ownPlayedCards.length ? snapshot.ownPlayedCards.join(' · ') : 'Henüz yok'}</p>
    <p>Rakibin bilinen kartları: {snapshot.opponentKnownCards.length ? snapshot.opponentKnownCards.join(' · ') : 'Henüz yok'} · Bilinmeyen deste yuvası: {snapshot.opponentUnseenDeckSlots}</p>
    <h3>Rakibin oynadığı kartlar (doğrulanmış)</h3>
    <p>{snapshot.opponentPlayedCards.length ? snapshot.opponentPlayedCards.join(' · ') : 'Oynanan kart geçmişi henüz doğrulanmadı'}</p>
    <h3>Arenadaki birlikler</h3>
    {snapshot.units.length ? <ul>{snapshot.units.map(unit => <li key={unit.id}>{unit.cardKey} ({unit.side}) · X {unit.x.toFixed(1)} / Y {unit.y.toFixed(1)} · {freshnessLabel(unit.freshness)} · güven %{Math.round(unit.confidence * 100)}</li>)}</ul> : <p>Birlik konumu bilinmiyor.</p>}
    {snapshot.warnings.map((warning, index) => <p className="warning" key={index}>{warning}</p>)}
    {suppliedObservations === undefined && <details><summary>Yeni gözlem ekle (geliştirici / etiket verisi)</summary>
      <p className="hint">Tek bir kareye ait JSON gözlemini ekle. Alanlar eksik bırakılabilir; rakip iksiri gibi bilinmeyen değerleri null veya hiç gönderme.</p>
      <textarea rows={9} value={json} onChange={event => setJson(event.target.value)} placeholder={'{"id":"frame-3","observedAt":"2026-11-30T00:00:06.000Z","timestampSeconds":48,"source":"manual","confidence":1,"ownElixir":4,"opponentPlayedCards":["log"]}'} />
      <button onClick={addObservation}>Gözlemi birleştir</button>
      {error && <p className="warning">{error}</p>}
    </details>}
  </section>;
}
