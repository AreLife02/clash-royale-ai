import { replaySources } from '../learning/sources';
import { summarizeLearningCoverage } from '../learning/metrics';
import type { ReplaySource } from '../learning/types';

const kindLabel: Record<ReplaySource['kind'], string> = {
  'professional-match': 'Profesyonel maç',
  'deck-gameplay': 'Deste oynanışı',
  'multi-archetype': 'Çoklu arketip'
};
const archetypeLabel: Record<string, string> = {
  'hog-2.6': '2.6 Hog Cycle', 'log-bait': 'Log Bait', 'x-bow': 'X-Bow',
  golem: 'Golem', 'lava-loon': 'LavaLoon', 'miner-control': 'Miner Control',
  graveyard: 'Graveyard', 'royal-giant': 'Royal Giant', general: 'Genel'
};
function duration(seconds?: number): string {
  if (!seconds) return 'Süre doğrulanmadı';
  return seconds >= 3600
    ? `${Math.floor(seconds / 3600)} sa ${Math.floor((seconds % 3600) / 60)} dk`
    : `${Math.floor(seconds / 60)} dk`;
}
export default function ReplayLab() {
  const coverage = summarizeLearningCoverage(replaySources, []);
  const professional = replaySources.filter(source => source.kind === 'professional-match').length;
  const deckFocused = replaySources.filter(source => source.kind === 'deck-gameplay').length;
  return (
    <section className="panel replay-panel">
      <div className="section-title">
        <div>
          <h2>Replay Learning · Video havuzu</h2>
          <p>Kaynaklar hazır; etiketlenmiş maç olayı henüz içe aktarılmadı.</p>
        </div>
        <span className="pill">{replaySources.length} kaynak</span>
      </div>
      <div className="replay-stats">
        <div><strong>{professional}</strong><span>Profesyonel maç</span></div>
        <div><strong>{deckFocused}</strong><span>Deste oynanışı</span></div>
        <div><strong>0</strong><span>Doğrulanmış olay</span></div>
      </div>
      <div className="replay-list">
        {replaySources.map(source => (
          <article className="replay-source" key={source.id}>
            <div className="replay-source-head">
              <span className="source-kind">{kindLabel[source.kind]}</span>
              <span className="source-duration">{duration(source.durationSeconds)}</span>
            </div>
            <a href={source.url} target="_blank" rel="noreferrer">{source.title}</a>
            <p>{source.channel} · {source.publishedAt}</p>
            <div className="source-tags">
              {source.archetypes.map(tag => <span key={tag}>{archetypeLabel[tag]}</span>)}
            </div>
          </article>
        ))}
      </div>
      <div className="coverage-note">
        <strong>Öğrenme durumu</strong>
        <p>{coverage.length} arketip kaynaklarla eşleştirildi. Video izleme veya kaynak ekleme tek başına eğitim verisi sayılmaz; kart olayları zaman damgası ve iksir bilgisiyle doğrulanmalı.</p>
      </div>
    </section>
  );
}
