import { useEffect, useMemo, useState } from 'react';
import { replaySources } from '../learning/sources';
import { countReviewedCardPlays, summarizeLearningCoverage } from '../learning/metrics';
import { importReplayEvents } from '../learning/import';
import type { ReplayEvent, ReplaySource } from '../learning/types';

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
const STORAGE_KEY = 'clash-royale-ai.replay-events.v1';
function loadSavedEvents(): ReplayEvent[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const result = importReplayEvents(raw, new Set(replaySources.map(source => source.id)));
    return result.errors.length ? [] : result.events;
  } catch {
    return [];
  }
}
export default function ReplayLab() {
  const [eventJson, setEventJson] = useState('[]');
  const [events, setEvents] = useState<ReplayEvent[]>(loadSavedEvents);
  const [importFeedback, setImportFeedback] = useState<string[]>([]);
  const [feedbackIsError, setFeedbackIsError] = useState(false);
  const [frameFeedback, setFrameFeedback] = useState('');
  const [extractingFrames, setExtractingFrames] = useState(false);
  const coverage = useMemo(() => summarizeLearningCoverage(replaySources, events), [events]);
  const professional = replaySources.filter(source => source.kind === 'professional-match').length;
  const deckFocused = replaySources.filter(source => source.kind === 'deck-gameplay').length;
  const reviewedPlays = countReviewedCardPlays(events);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(events));
  }, [events]);

  async function selectVideoAndExtractFrames() {
    if (!window.crReplay) { setFrameFeedback('Bu işlem yalnızca masaüstü uygulamasında kullanılabilir.'); return; }
    setExtractingFrames(true);
    setFrameFeedback('');
    try {
      const result = await window.crReplay.selectAndExtractFrames();
      if (result.cancelled) setFrameFeedback('Video seçimi iptal edildi.');
      else if (result.error) setFrameFeedback(result.error);
      else setFrameFeedback(`${result.frameCount} kare çıkarıldı. Kayıt yeri: ${result.outputDirectory} · Zaman damgası listesi: ${result.manifestPath}`);
    } catch (error) {
      setFrameFeedback(`Kare çıkarımı başarısız: ${String(error).slice(0, 180)}`);
    } finally {
      setExtractingFrames(false);
    }
  }

  function validateAndSaveEvents() {
    const report = importReplayEvents(eventJson, new Set(replaySources.map(source => source.id)));
    setImportFeedback([...report.errors, ...report.warnings]);
    setFeedbackIsError(report.errors.length > 0);
    if (!report.errors.length) {
      setEvents(report.events);
      if (!report.warnings.length) setImportFeedback([`${report.events.length} olay doğrulandı ve bu cihazda saklandı.`]);
    }
  }

  return (
    <section className="panel replay-panel">
      <div className="section-title">
        <div>
          <h2>Replay Learning · Video havuzu</h2>
          <p>Kaynaklar ve doğrulanmış maç olayları</p>
        </div>
        <span className="pill">{replaySources.length} kaynak</span>
      </div>
      <div className="replay-stats">
        <div><strong>{professional}</strong><span>Profesyonel maç</span></div>
        <div><strong>{deckFocused}</strong><span>Deste oynanışı</span></div>
        <div><strong>{reviewedPlays}</strong><span>Doğrulanmış kart olayı</span></div>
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
      <div className="replay-import frame-extractor">
        <h3>Yerel videodan kare çıkar</h3>
        <p>Bilgisayarındaki maç videosundan her 10 saniyede bir kare çıkarılır. En fazla 180 kare işlenir; video internete yüklenmez. FFmpeg bilgisayarda kurulu ve PATH içinde olmalı.</p>
        <button type="button" onClick={selectVideoAndExtractFrames} disabled={extractingFrames}>{extractingFrames ? 'Kareler çıkarılıyor...' : 'Video seç ve kareleri çıkar'}</button>
        {frameFeedback && <p className="frame-feedback">{frameFeedback}</p>}
      </div>
      <div className="replay-import">
        <h3>Maç olaylarını içe aktar</h3>
        <p>İnsan tarafından kontrol edilmiş olay JSON dizisini yapıştır. Zaman damgası videonun başlangıcından itibaren milisaniye olmalı.</p>
        <textarea value={eventJson} onChange={event => setEventJson(event.target.value)} spellCheck={false} aria-label="Replay event JSON" />
        <button type="button" onClick={validateAndSaveEvents}>Doğrula ve bu cihaza kaydet</button>
        {importFeedback.length > 0 && (
          <ul className={feedbackIsError ? 'import-feedback error' : 'import-feedback'}>
            {importFeedback.map((message, index) => <li key={index}>{message}</li>)}
          </ul>
        )}
      </div>
      <div className="coverage-note">
        <strong>Öğrenme durumu</strong>
        <p>{coverage.length} arketip kaynaklarla eşleştirildi. Şu an {events.length} olay kaydı saklanıyor; {reviewedPlays} kart oynama olayı insan tarafından doğrulanmış. Kaynak izlemek tek başına eğitim verisi sayılmaz.</p>
      </div>
    </section>
  );
}
