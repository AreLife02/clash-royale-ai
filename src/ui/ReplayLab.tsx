import { useEffect, useMemo, useState } from 'react';
import { replaySources } from '../learning/sources';
import { countReviewedCardPlays, summarizeLearningCoverage } from '../learning/metrics';
import { importReplayEvents } from '../learning/import';
import { appendVerifiedReplayEvent } from '../learning/review';
import type { ReplayEvent, ReplaySource } from '../learning/types';
import CardVisionLab from './CardVisionLab';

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
const FRAMES_PER_PAGE = 12;
function duration(seconds?: number): string {
  if (!seconds) return 'Süre doğrulanmadı';
  return seconds >= 3600
    ? `${Math.floor(seconds / 3600)} sa ${Math.floor((seconds % 3600) / 60)} dk`
    : `${Math.floor(seconds / 60)} dk`;
}
function timestampLabel(timestampMs: number): string {
  const totalSeconds = Math.floor(timestampMs / 1000);
  return `${String(Math.floor(totalSeconds / 60)).padStart(2, '0')}:${String(totalSeconds % 60).padStart(2, '0')}`;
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
type FrameImage = { fileName: string; timestampMs: number; dataUrl?: string; error?: string };

export default function ReplayLab() {
  const [eventJson, setEventJson] = useState('[]');
  const [events, setEvents] = useState<ReplayEvent[]>(loadSavedEvents);
  const [importFeedback, setImportFeedback] = useState<string[]>([]);
  const [feedbackIsError, setFeedbackIsError] = useState(false);
  const [frameFeedback, setFrameFeedback] = useState('');
  const [extractingFrames, setExtractingFrames] = useState(false);
  const [frameSession, setFrameSession] = useState('');
  const [videoId, setVideoId] = useState('');
  const [frameCount, setFrameCount] = useState(0);
  const [frameIntervalChoice, setFrameIntervalChoice] = useState<2 | 5 | 10>(5);
  const [frameIntervalSeconds, setFrameIntervalSeconds] = useState<2 | 5 | 10>(5);
  const [framePage, setFramePage] = useState(0);
  const [frameImages, setFrameImages] = useState<FrameImage[]>([]);
  const [selectedFrame, setSelectedFrame] = useState<FrameImage | null>(null);
  const coverage = useMemo(() => summarizeLearningCoverage(replaySources, events), [events]);
  const professional = replaySources.filter(source => source.kind === 'professional-match').length;
  const deckFocused = replaySources.filter(source => source.kind === 'deck-gameplay').length;
  const reviewedPlays = countReviewedCardPlays(events);
  const pageCount = Math.ceil(frameCount / FRAMES_PER_PAGE);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(events));
  }, [events]);

  useEffect(() => {
    if (!frameSession || !window.crReplay) return;
    let cancelled = false;
    const start = framePage * FRAMES_PER_PAGE;
    const frames = Array.from({ length: Math.min(FRAMES_PER_PAGE, frameCount - start) }, (_, index) => {
      const frameIndex = start + index;
      return {
        fileName: `frame-${String(frameIndex + 1).padStart(6, '0')}.jpg`,
        timestampMs: frameIndex * frameIntervalSeconds * 1000
      };
    });
    setFrameImages(frames);
    setSelectedFrame(null);
    Promise.all(frames.map(async frame => {
      const result = await window.crReplay!.getFrame(frameSession, frame.fileName);
      return { ...frame, ...result };
    })).then(loaded => {
      if (!cancelled) setFrameImages(loaded);
    }).catch(error => {
      if (!cancelled) setFrameFeedback(`Kareler yüklenemedi: ${String(error).slice(0, 160)}`);
    });
    return () => { cancelled = true; };
  }, [frameSession, framePage, frameCount, frameIntervalSeconds]);

  async function selectVideoAndExtractFrames() {
    if (!window.crReplay) { setFrameFeedback('Bu işlem yalnızca masaüstü uygulamasında kullanılabilir.'); return; }
    setExtractingFrames(true);
    setFrameFeedback('');
    try {
      const result = await window.crReplay.selectAndExtractFrames(frameIntervalChoice);
      if (result.cancelled) setFrameFeedback('Video seçimi iptal edildi.');
      else if (result.error) setFrameFeedback(result.error);
      else if (result.sessionId && result.frameCount) {
        setFrameSession(result.sessionId);
        setVideoId(result.videoId ?? result.sessionId);
        setFrameCount(result.frameCount);
        const activeInterval = result.intervalSeconds ?? frameIntervalChoice;
        setFrameIntervalSeconds(activeInterval);
        setFramePage(0);
        setSelectedFrame(null);
        setFrameFeedback(`${result.frameCount} kare çıkarıldı (${activeInterval} saniyede bir).${result.frameLimitReached ? ' 900 kare sınırına ulaşıldı; videonun devamı çıkarılmamış olabilir. Daha uzun aralık seçerek yeniden çıkarabilirsin.' : ''} Manifest: ${result.manifestPath}`);
      }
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
        <p>Bilgisayarındaki maç videosundan seçtiğin aralıkla kare çıkarılır. Daha sık aralık daha fazla ayrıntı verir; en fazla 900 kare işlenir. Video internete yüklenmez. FFmpeg bilgisayarda kurulu ve PATH içinde olmalı.</p>
        <label className="frame-interval-control">Kare aralığı
          <select value={frameIntervalChoice} onChange={event => setFrameIntervalChoice(Number(event.target.value) as 2 | 5 | 10)} disabled={extractingFrames}>
            <option value={2}>2 saniye · En ayrıntılı</option>
            <option value={5}>5 saniye · Dengeli (önerilen)</option>
            <option value={10}>10 saniye · Daha az dosya</option>
          </select>
        </label>
        <button type="button" onClick={selectVideoAndExtractFrames} disabled={extractingFrames}>{extractingFrames ? 'Kareler çıkarılıyor...' : 'Video seç ve kareleri çıkar'}</button>
        {frameFeedback && <p className="frame-feedback">{frameFeedback}</p>}
      </div>
      {frameCount > 0 && (
        <div className="frame-gallery">
          <div className="section-title">
            <div><h3>Çıkarılan maç kareleri</h3><p>{frameCount} kare · {frameIntervalSeconds} saniyelik aralık · Her kare videodaki zamanıyla eşleşir</p></div>
            <span className="pill">{framePage + 1}/{pageCount} sayfa</span>
          </div>
          <div className="frame-grid">
            {frameImages.map(frame => (
              <button type="button" className={selectedFrame?.fileName === frame.fileName ? 'frame-card selected' : 'frame-card'} key={frame.fileName} onClick={() => setSelectedFrame(frame)}>
                {frame.dataUrl ? <img src={frame.dataUrl} alt={`Maç karesi ${timestampLabel(frame.timestampMs)}`} loading="lazy" /> : <span className="frame-placeholder">{frame.error || 'Kare yükleniyor...'}</span>}
                <span>{timestampLabel(frame.timestampMs)}</span>
              </button>
            ))}
          </div>
          <div className="frame-pagination">
            <button type="button" onClick={() => setFramePage(page => Math.max(0, page - 1))} disabled={framePage === 0}>Önceki</button>
            <span>{framePage * FRAMES_PER_PAGE + 1}–{Math.min((framePage + 1) * FRAMES_PER_PAGE, frameCount)} / {frameCount}</span>
            <button type="button" onClick={() => setFramePage(page => Math.min(pageCount - 1, page + 1))} disabled={framePage >= pageCount - 1}>Sonraki</button>
          </div>
          {selectedFrame && (
            <div className="frame-detail">
              <div><strong>Seçilen kare</strong><span>Video zamanı: {timestampLabel(selectedFrame.timestampMs)}</span></div>
              {selectedFrame.dataUrl && <img src={selectedFrame.dataUrl} alt="Seçilen maç karesi" />}
            </div>
          )}
        </div>
      )}
      {frameCount > 0 && <CardVisionLab key={frameSession} videoSessionKey={videoId || frameSession} analysisScopeKey={`${frameSession}:${framePage}`} frames={frameImages} selectedFrame={selectedFrame} existingEvents={events} onVerifiedEvent={event => setEvents(previous => appendVerifiedReplayEvent(previous, event))} />}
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
