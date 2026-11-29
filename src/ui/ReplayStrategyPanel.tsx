import { useMemo, useState } from 'react';
import { analyzeMatchSnapshot } from '../engine/matchStrategy';
import { buildMatchSnapshot } from '../engine/matchState';
import type { MatchObservation } from '../engine/matchStateTypes';
import type { ReplayExample } from '../learning/types';

type Props = { observations: MatchObservation[]; examples?: ReplayExample[] };

export default function ReplayStrategyPanel({ observations, examples = [] }: Props) {
  const [pressure, setPressure] = useState<'low' | 'medium' | 'high'>('medium');
  const snapshot = useMemo(() => buildMatchSnapshot(observations), [observations]);
  const analysis = useMemo(() => analyzeMatchSnapshot(snapshot, examples, pressure), [snapshot, examples, pressure]);
  const cycle = analysis.opponentCycle;
  return <section className="panel replay-strategy-panel">
    <div className="section-title"><div><h2>Maçtan strateji üret</h2><p>Maç durumu → kart döngüsü → hamle puanlaması</p></div><span className="pill">{analysis.ready ? 'Analiz hazır' : 'Veri bekleniyor'}</span></div>
    <label>Rakip baskısı<select value={pressure} onChange={event => setPressure(event.target.value as 'low' | 'medium' | 'high')}>
      <option value="low">Düşük</option><option value="medium">Orta</option><option value="high">Yüksek</option>
    </select></label>
    <div className="state-grid">
      <article><small>İksir avantajı</small><strong>{analysis.elixirAdvantage === null ? 'Bilinmiyor' : (analysis.elixirAdvantage > 0 ? '+' : '') + analysis.elixirAdvantage}</strong><small>Yalnızca güncel iki değer varsa</small></article>
      <article><small>Rakibin oynadığı kart</small><strong>{cycle.totalPlays}</strong><small>Doğrulanmış hamle</small></article>
      <article><small>Henüz oynanıp görülmeyen kart</small><strong>{cycle.unseenSlots}/8</strong><small>Oynanış geçmişine göre</small></article>
      <article><small>Sonraki döngü kartı</small><strong>{cycle.nextToReturn ?? 'Bilinmiyor'}</strong><small>{cycle.queue ? cycle.queue.join(' → ') : '4 oynanış gerekli'}</small></article>
    </div>
    <h3>Rakibin olası eli</h3>
    <p>{cycle.knownHand ? cycle.knownHand.join(' · ') : cycle.possiblyInHand.length ? 'Görülmüş ve son 4 kartlık sırada olmayanlar: ' + cycle.possiblyInHand.join(' · ') + ' (tam el değil)' : 'Yeterli doğrulanmış kart geçmişi yok.'}</p>
    <h3>Aktif rakip birlikleri</h3>
    <p>{analysis.activeThreats.length ? analysis.activeThreats.join(' · ') : 'Güncel birlik konumu doğrulanmadı.'}</p>
    <h3>Hamle değerlendirmesi</h3>
    {analysis.recommendations.map((item, index) => <article className="suggestion" key={item.title + '-' + index}>
      <div className="suggestion-top"><span className="rank">0{index + 1}</span><h3>{item.title}</h3><span className="confidence">%{Math.round(item.confidence * 100)}</span></div>
      <ul>{item.reasoning.map((reason, i) => <li key={i + '-' + reason}>{reason}</li>)}</ul>
      {item.warning && <p className="warning">{item.warning}</p>}
    </article>)}
    {analysis.warnings.map((warning, index) => <p className="hint" key={index + '-' + warning}>{warning}</p>)}
    <p className="hint">Bu motor doğrulanmış etiketleri ve mevcut başlangıç sezgisellerini kullanır. Otomatik görüntü tanıma veya canlı oyun kontrolü değildir.</p>
  </section>;
}
