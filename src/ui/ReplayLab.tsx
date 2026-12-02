import { useEffect, useMemo, useState } from 'react';
import { replaySources } from '../learning/sources';
import { countReviewedCardPlays, summarizeLearningCoverage } from '../learning/metrics';
import { importReplayEvents } from '../learning/import';
import { appendVerifiedReplayEvent } from '../learning/review';
import type { ReplayEvent, ReplaySource } from '../learning/types';
import { DISCOVERY_QUERIES, mergeDiscoveredSources, type DiscoveredReplaySource } from '../learning/discovery';
import CardVisionLab from './CardVisionLab';

const kindLabel: Record<ReplaySource['kind'], string> = {
  'professional-match': 'Profesyonel maç',
  'deck-gameplay': 'Deste oynanışı',
  'multi-archetype': 'Çoklu arketip'
};
const archetypeLabel: Record<string, string> = {
  'hog-2.6': '2.6 Hog Cycle', 'log-bait': 'Log Bait', 'x-bow': 'X-Bow',
  golem: 'Golem', 'lava-loon': 'LavaLoon', 'miner-control': 'Miner Control',
  graveyard: 'Graveyard', 'royal-giant': 'Royal Giant', 'pekka-bridge-spam': 'Pekka Bridge Spam', general: 'Genel'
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
const DISCOVERY_STORAGE_KEY = 'clash-royale-ai.replay-discovery.v1';
const DISCOVERY_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
function loadDiscoveredSources(): DiscoveredReplaySource[] {
  try {
    const raw = JSON.parse(localStorage.getItem(DISCOVERY_STORAGE_KEY) ?? '[]');
    const cutoff = Date.now() - DISCOVERY_RETENTION_MS;
    return Array.isArray(raw) ? raw.filter(source => source && typeof source.videoId === 'string' && typeof source.discoveredAt === 'string' && Date.parse(source.discoveredAt) >= cutoff) : [];
  } catch { return []; }
}
function loadSavedEvents(sources: readonly ReplaySource[]): ReplayEvent[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const result = importReplayEvents(raw, new Set(sources.map(source => source.id)));
    return result.errors.length ? [] : result.events;
  } catch {
    return [];
  }
}
type FrameImage = { fileName: string; timestampMs: number; dataUrl?: string; error?: string };

export default function ReplayLab() {
  const [eventJson, setEventJson] = useState('[]');
  const [discoveredSources, setDiscoveredSources] = useState<DiscoveredReplaySource[]>(loadDiscoveredSources);
  const [events, setEvents] = useState<ReplayEvent[]>(() => loadSavedEvents([...replaySources, ...discoveredSources]));
  const [importFeedback, setImportFeedback] = useState<string[]>([]);
  const [feedbackIsError, setFeedbackIsError] = useState(false);
  const [frameFeedback, setFrameFeedback] = useState('');
  const [extractingFrames, setExtractingFrames] = useState(false);
  const [frameSession, setFrameSession] = useState('');
  const [videoId, setVideoId] = useState('');
  const [frameCount, setFrameCount] = useState(0);
  const [frameMetadata, setFrameMetadata] = useState<Array<{ fileName: string; timestampMs: number }>>([]);
  const [frameIntervalChoice, setFrameIntervalChoice] = useState<2 | 5 | 10>(5);
  const [frameIntervalSeconds, setFrameIntervalSeconds] = useState<2 | 5 | 10>(5);
  const [framePage, setFramePage] = useState(0);
  const [frameImages, setFrameImages] = useState<FrameImage[]>([]);
  const [selectedFrame, setSelectedFrame] = useState<FrameImage | null>(null);
  const [discoveryApiKey, setDiscoveryApiKey] = useState('');
  const [discoveryQueryIndex, setDiscoveryQueryIndex] = useState(0);
  const [discoveryDays, setDiscoveryDays] = useState(30);
  const [discovering, setDiscovering] = useState(false);
  const [discoveryFeedback, setDiscoveryFeedback] = useState('');
  const availableSources = useMemo(() => [...replaySources, ...discoveredSources], [discoveredSources]);
  const coverage = useMemo(() => summarizeLearningCoverage(availableSources, events), [availableSources, events]);
  const professional = availableSources.filter(source => source.kind === 'professional-match').length;
  const deckFocused = availableSources.filter(source => source.kind === 'deck-gameplay').length;
  const reviewedPlays = countReviewedCardPlays(events);
  const pageCount = Math.ceil(frameCount / FRAMES_PER_PAGE);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(events));
  }, [events]);
  useEffect(() => {
    localStorage.setItem(DISCOVERY_STORAGE_KEY, JSON.stringify(discoveredSources));
  }, [discoveredSources]);

  useEffect(() => {
    if (!frameSession || !window.crReplay) return;
    let cancelled = false;
    const start = framePage * FRAMES_PER_PAGE;
    const frames = frameMetadata.slice(start, start + FRAMES_PER_PAGE);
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
  }, [frameSession, framePage, frameCount, frameMetadata]);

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
        setFrameMetadata(result.frames ?? []);
        const activeInterval = result.intervalSeconds ?? frameIntervalChoice;
        setFrameIntervalSeconds(activeInterval);
        setFramePage(0);
        setSelectedFrame(null);
        setFrameFeedback(`${result.reused ? 'Bu video daha önce işlenmiş; mevcut kare manifesti yeniden kullanıldı.' : `${result.frameCount} kare çıkarıldı`} (${activeInterval} saniyede bir).${result.frameLimitReached ? ' 900 kare sınırına ulaşıldı; videonun devamı çıkarılmamış olabilir.' : ''} Manifest: ${result.manifestPath}`);
      }
    } catch (error) {
      setFrameFeedback(`Kare çıkarımı başarısız: ${String(error).slice(0, 180)}`);
    } finally {
      setExtractingFrames(false);
    }
  }

  async function discoverVideos() {
    if (!window.crDiscovery) { setDiscoveryFeedback('Kaynak keşfi yalnızca masaüstü uygulamasında kullanılabilir.'); return; }
    const query = DISCOVERY_QUERIES[discoveryQueryIndex];
    if (!discoveryApiKey.trim()) { setDiscoveryFeedback('YouTube Data API anahtarını bu oturum için gir. Anahtar yerel depolamaya yazılmaz.'); return; }
    setDiscovering(true);
    setDiscoveryFeedback(`${query.label} için güncel kaynaklar aranıyor...`);
    try {
      const publishedAfter = new Date(Date.now() - discoveryDays * 86400000).toISOString();
      const result = await window.crDiscovery.youtubeSearch(discoveryApiKey, query, publishedAfter);
      if (result.error) { setDiscoveryFeedback(result.error); return; }
      setDiscoveredSources(mergeDiscoveredSources(discoveredSources, result.sources ?? []));
      setDiscoveryFeedback(`${result.sources?.length ?? 0} aday bulundu. Arketipler yalnızca başlık/sorgu ipucudur; kart etiketleri insan tarafından verilecek.`);
    } catch (error) {
      setDiscoveryFeedback(`Kaynak keşfi başarısız: ${String(error).slice(0, 180)}`);
    } finally { setDiscovering(false); }
  }

  function validateAndSaveEvents() {
    const report = importReplayEvents(eventJson, new Set(availableSources.map(source => source.id)));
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
        <span className="pill">{availableSources.length} kaynak</span>
      </div>
      <div className="replay-stats">
        <div><strong>{professional}</strong><span>Profesyonel maç</span></div>
        <div><strong>{deckFocused}</strong><span>Deste oynanışı</span></div>
        <div><strong>{reviewedPlays}</strong><span>Doğrulanmış kart olayı</span></div>
      </div>
      <div className="replay-import source-discovery">
        <h3>Güncel video kaynaklarını keşfet</h3>
        <p>YouTube Data API yalnızca başlık, kanal, URL ve yayın tarihi metadata’sı için kullanılır. Video indirilmez; kullanıcı seçtiği yerel dosyayı mevcut FFmpeg akışıyla işler.</p>
        <label>Geçici API anahtarı
          <input type="password" value={discoveryApiKey} onChange={event => setDiscoveryApiKey(event.target.value)} placeholder="YouTube Data API key" autoComplete="off" />
        </label>
        <label>Arama odağı
          <select value={discoveryQueryIndex} onChange={event => setDiscoveryQueryIndex(Number(event.target.value))} disabled={discovering}>
            {DISCOVERY_QUERIES.map((query, index) => <option key={query.label} value={index}>{query.label}</option>)}
          </select>
        </label>
        <label>Son kaç gün
          <input type="number" min={1} max={30} value={discoveryDays} onChange={event => setDiscoveryDays(Math.max(1, Math.min(30, Number(event.target.value) || 30)))} />
        </label>
        <button type="button" onClick={() => void discoverVideos()} disabled={discovering}>{discovering ? 'Aranıyor...' : 'Güncel videoları bul'}</button>
        {discoveryFeedback && <p className="frame-feedback">{discoveryFeedback}</p>}
        {discoveredSources.length > 0 && <div className="dataset-quality"><strong>Bulunan adaylar ({discoveredSources.length})</strong><ul>{discoveredSources.slice(0, 12).map(source => <li key={source.videoId}><a href={source.url} target="_blank" rel="noreferrer">{source.title}</a> · {source.channel} · {source.publishedAt} · {source.archetypes.map(archetype => archetypeLabel[archetype]).join(', ')} · <em>İnsan incelemesi gerekli</em></li>)}</ul></div>}
      </div>
      <div className="replay-list">
        {availableSources.map(source => (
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
      <CardVisionLab key={frameSession || 'dataset-only'} availableSources={availableSources} videoSessionKey={videoId || frameSession} frameSessionId={frameSession} videoHash={videoId} analysisScopeKey={`${frameSession}:${framePage}`} frames={frameImages} selectedFrame={selectedFrame} existingEvents={events} onVerifiedEvent={event => setEvents(previous => appendVerifiedReplayEvent(previous, event))} />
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
