import { useEffect, useMemo, useRef, useState } from 'react';
import { cards } from '../data/catalog';
import { emptyDataset, loadDataset, mergeExamples, parseDataset, saveDataset } from '../learning/dataset';
import { predictFromExamples } from '../learning/imitation';
import { evaluateReplayDataset } from '../learning/evaluation';
import { runDecisionChains } from '../learning/decisionChain';

import { replayExamplesToMatchObservations } from '../learning/replayMatchAdapter';
import { clearFrameAssets, deleteFrameAsset, loadFrameAsset, saveFrameAsset } from '../learning/frameStore';
import { visionCapability } from '../learning/vision';
import type { MatchPhase, ReplayDataset, ReplayExample, ReplayObservation } from '../learning/types';
import YouTubeReplayPlayer from './YouTubeReplayPlayer';
import { extractYouTubeVideoId } from './youtube';
import VisionAnnotator from './VisionAnnotator';
import MatchStatePanel from './MatchStatePanel';
import ReplayStrategyPanel from './ReplayStrategyPanel';

type CapturedFrame = { id: string; seconds: number; videoId?: string; imageUrl?: string };

const phaseLabels: Record<MatchPhase, string> = {
  single: 'Normal iksir', double: 'Çift iksir', triple: 'Üçlü iksir', overtime: 'Uzatma'
};

export default function ReplayLab({ onExamplesChange }: { onExamplesChange: (examples: ReplayExample[]) => void }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const objectUrlsRef = useRef<string[]>([]);
  const [videoUrl, setVideoUrl] = useState('');
  const [youtubeInput, setYoutubeInput] = useState('');
  const [youtubeVideoId, setYoutubeVideoId] = useState('');
  const [youtubeCurrentTime, setYoutubeCurrentTime] = useState(0);
  const [videoName, setVideoName] = useState('');
  const [videoId, setVideoId] = useState('');
  const [duration, setDuration] = useState(0);
  const [frames, setFrames] = useState<CapturedFrame[]>([]);
  const [selectedFrame, setSelectedFrame] = useState('');
  const [dataset, setDataset] = useState<ReplayDataset>(() => loadDataset());
  const [sourcePlayer, setSourcePlayer] = useState('Bilinmiyor');
  const [ownElixir, setOwnElixir] = useState(5);
  const [opponentElixir, setOpponentElixir] = useState<number | null>(null);
  const [phase, setPhase] = useState<MatchPhase>('single');
  const [cardKey, setCardKey] = useState(cards[0]?.key ?? '');
  const [x, setX] = useState(50);
  const [y, setY] = useState(50);
  const [opponentCardsText, setOpponentCardsText] = useState('');
  const [opponentPlayedCardsText, setOpponentPlayedCardsText] = useState('');
  const [ownHandText, setOwnHandText] = useState('');
  const [notes, setNotes] = useState('');
  const [message, setMessage] = useState('');

  useEffect(() => {
    saveDataset(dataset);
    onExamplesChange(dataset.examples);
  }, [dataset, onExamplesChange]);

  const restoredAssetIdsRef = useRef(new Set<string>());
  useEffect(() => {
    let cancelled = false;
    async function restoreSavedFrames() {
      const saved = dataset.examples.filter(example => example.frameAssetId && !restoredAssetIdsRef.current.has(example.frameAssetId));
      const restored = await Promise.all(saved.map(async example => {
        const assetId = example.frameAssetId!;
        try {
          const blob = await loadFrameAsset(assetId);
          if (!blob || cancelled) return null;
          restoredAssetIdsRef.current.add(assetId);
          return { id: assetId, seconds: example.timestampSeconds, imageUrl: URL.createObjectURL(blob) } satisfies CapturedFrame;
        } catch {
          return null;
        }
      }));
      if (cancelled) {
        restored.forEach(frame => { if (frame?.imageUrl) URL.revokeObjectURL(frame.imageUrl); });
        return;
      }
      const available = restored.filter((frame): frame is { id: string; seconds: number; imageUrl: string } => frame !== null);
      available.forEach(frame => { if (frame.imageUrl) objectUrlsRef.current.push(frame.imageUrl); });
      if (available.length) setFrames(current => [...current.filter(frame => !available.some(item => item.id === frame.id)), ...available]);
    }
    void restoreSavedFrames();
    return () => { cancelled = true; };
  }, [dataset.examples]);

  useEffect(() => () => {
    objectUrlsRef.current.forEach(url => URL.revokeObjectURL(url));
  }, []);

  const activeFrame = frames.find(frame => frame.id === selectedFrame) ?? frames[frames.length - 1];
  const observation: ReplayObservation = useMemo(() => ({
    ownElixir,
    opponentElixir,
    phase,
    opponentCards: splitKeys(opponentCardsText),
    opponentPlayedCards: splitKeys(opponentPlayedCardsText),
    ownHand: splitKeys(ownHandText)
  }), [ownElixir, opponentElixir, phase, opponentCardsText, opponentPlayedCardsText, ownHandText]);
  const learned = useMemo(() => predictFromExamples(observation, dataset.examples), [observation, dataset.examples]);
  const evaluation = useMemo(() => evaluateReplayDataset(dataset.examples), [dataset.examples]);
  const decisionChain = useMemo(() => runDecisionChains(dataset.examples), [dataset.examples]);
  const selectedCard = cards.find(card => card.key === cardKey);

  // Keep different videos as separate match timelines; never merge their clocks.
  const activeVideoName = videoName || dataset.examples[dataset.examples.length - 1]?.videoName || '';
  const activeVideoExamples = useMemo(
    () => dataset.examples.filter(example => example.videoName === activeVideoName),
    [dataset.examples, activeVideoName]
  );
  const replayObservations = useMemo(
    () => replayExamplesToMatchObservations(activeVideoExamples),
    [activeVideoExamples]
  );

  function loadVideo(file?: File) {
    if (!file) return;
    setYoutubeVideoId('');
    setYoutubeCurrentTime(0);
    setDuration(0);
    setFrames([]);
    setSelectedFrame('');
    setVideoName(file.name);
    setVideoId(`local-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
    const nextUrl = URL.createObjectURL(file);
    objectUrlsRef.current.push(nextUrl);
    setVideoUrl(nextUrl);
    setMessage('Video yüklendi. İstediğin anlarda kare yakalayabilirsin.');
  }

  function loadYouTubeVideo() {
    const videoId = extractYouTubeVideoId(youtubeInput);
    if (!videoId) {
      setMessage('Geçerli bir YouTube video bağlantısı gir.');
      return;
    }
    setVideoUrl('');
    setFrames([]);
    setSelectedFrame('');
    setYoutubeVideoId(videoId);
    setYoutubeCurrentTime(0);
    setDuration(0);
    setVideoName(`YouTube · ${videoId}`);
    setVideoId(`youtube-${videoId}`);
    setMessage('YouTube videosu yüklendi. Karar anına geldiğinde saniyeyi işaretleyebilirsin.');
  }

  function markYouTubeMoment() {
    if (!youtubeVideoId) return;
    const marker: CapturedFrame = {
      id: `youtube-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      videoId: `youtube-${youtubeVideoId}`,
      seconds: youtubeCurrentTime
    };
    setFrames(current => [...current, marker]);
    setSelectedFrame(marker.id);
    setMessage(`YouTube zaman işareti ${formatTime(marker.seconds)} kaydedildi. Kart ve konum bilgilerini videoyu izleyerek doğrula.`);
  }

  function captureFrame() {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) {
      setMessage('Önce videoyu başlatıp yakalamak istediğin ana getir.');
      return;
    }
    const canvas = document.createElement('canvas');
    const scale = Math.min(1, 960 / video.videoWidth);
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    const context = canvas.getContext('2d');
    if (!context) {
      setMessage('Video karesi okunamadı.');
      return;
    }
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    const frame: CapturedFrame = {
      id: `frame-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      videoId,
      seconds: video.currentTime,
      imageUrl: canvas.toDataURL('image/jpeg', 0.78)
    };
    setFrames(current => [...current, frame]);
    setSelectedFrame(frame.id);
    setMessage(`Kare ${formatTime(frame.seconds)} zamanında yakalandı. Şimdi kararı etiketleyebilirsin.`);
  }

  async function addExample() {
    if (!activeFrame || !selectedCard) {
      setMessage('Önce videodan bir kare yakala ve oynanan kartı seç.');
      return;
    }
    if (selectedCard.elixir > ownElixir) {
      setMessage(`${selectedCard.name} için ${selectedCard.elixir} iksir gerekir; mevcut iksir ${ownElixir}.`);
      return;
    }
    const exampleId = `example-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    let frameAssetId: string | undefined;
    if (activeFrame.imageUrl) {
      try {
        await saveFrameAsset(activeFrame.id, activeFrame.imageUrl);
        frameAssetId = activeFrame.id;
      } catch (error) {
        setMessage(error instanceof Error ? `Karar eklendi ancak kare kalıcı kaydedilemedi: ${error.message}` : 'Karar eklendi ancak kare kalıcı kaydedilemedi.');
      }
    }
    const example: ReplayExample = {
      id: exampleId,
      sourcePlayer: sourcePlayer.trim() || 'Bilinmiyor',
      videoName,
      timestampSeconds: activeFrame.seconds,
      ...(frameAssetId ? { frameAssetId } : {}),
      observation: {
        ...observation,
        // The played card had to be in hand at the decision moment.
        ownHand: [...new Set([...observation.ownHand, cardKey])]
      },
      action: { cardKey, x, y },
      notes: notes.trim(),
      createdAt: new Date().toISOString()
    };
    setDataset(current => ({ ...current, examples: [...current.examples, example] }));
    setMessage(frameAssetId ? 'Karar ve video karesi kalıcı eğitim verisine eklendi.' : 'Karar eğitim veri kümesine eklendi.');
    setNotes('');
  }

  function exportDataset() {
    const blob = new Blob([JSON.stringify(dataset, null, 2)], { type: 'application/json' });
    downloadBlob(blob, 'clash-royale-ai-replay-dataset.json');
  }

  async function importDataset(file?: File) {
    if (!file) return;
    try {
      const parsed = parseDataset(JSON.parse(await file.text()));
      const merged = mergeExamples(dataset.examples, parsed.examples);
      setDataset(current => ({ ...current, examples: mergeExamples(current.examples, parsed.examples).examples }));
      setMessage(`${merged.added} yeni örnek içe aktarıldı.${merged.skipped ? ` ${merged.skipped} yinelenen örnek atlandı.` : ''}`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Dosya içe aktarılamadı.');
    }
  }

  async function deleteExample(id: string) {
    const target = dataset.examples.find(example => example.id === id);
    if (target?.frameAssetId) {
      const stillReferenced = dataset.examples.some(example => example.id !== id && example.frameAssetId === target.frameAssetId);
      if (!stillReferenced) {
        try { await deleteFrameAsset(target.frameAssetId); } catch { /* Metadata deletion should still proceed. */ }
        restoredAssetIdsRef.current.delete(target.frameAssetId);
        setFrames(current => {
          const removed = current.find(frame => frame.id === target.frameAssetId);
          if (removed?.imageUrl) URL.revokeObjectURL(removed.imageUrl);
          return current.filter(frame => frame.id !== target.frameAssetId);
        });
      }
    }
    setDataset(current => ({ ...current, examples: current.examples.filter(example => example.id !== id) }));
  }

  return (
    <section className="replay-lab">
      <div className="replay-heading">
        <div><p className="eyebrow">AŞAMA 4 · REPLAY LEARNING</p><h2>Maç analizi ve öğrenme laboratuvarı</h2>
          <p>Maç videosundan kare yakala, kararları doğrula ve örneklerden strateji öğren.</p></div>
        <div className="dataset-count"><strong>{dataset.examples.length}</strong><span>etiketli karar</span></div>
      </div>

      <div className="replay-grid">
        <article className="replay-panel">
          <h3>1. Maç videosu</h3>
          <div className="youtube-source">
            <label htmlFor="youtube-video-url">YouTube video bağlantısı</label>
            <div className="youtube-input-row">
              <input id="youtube-video-url" type="url" value={youtubeInput} onChange={event => setYoutubeInput(event.target.value)} placeholder="https://www.youtube.com/watch?v=..." />
              <button onClick={loadYouTubeVideo} disabled={!youtubeInput.trim()}>YouTube videosunu aç</button>
            </div>
          </div>
          {youtubeVideoId ? <>
            <YouTubeReplayPlayer videoId={youtubeVideoId}
              onTimeUpdate={(currentTime, videoDuration) => { setYoutubeCurrentTime(currentTime); setDuration(videoDuration); }}
              onError={setMessage} />
            <div className="video-actions"><span>YouTube · {formatTime(youtubeCurrentTime)} / {formatTime(duration)}</span><button onClick={markYouTubeMoment}>Bu saniyeyi işaretle</button></div>
            <p className="muted tiny">YouTube'un güvenlik kısıtlaması nedeniyle görüntü karesi otomatik kopyalanmaz; zaman damgası kaydedilir, kart ve konum elle doğrulanır.</p>
          </> : videoUrl ? <>
            <video ref={videoRef} src={videoUrl} controls onLoadedMetadata={event => setDuration(event.currentTarget.duration)} />
            <div className="video-actions"><span>{videoName} · {formatTime(duration)}</span><button onClick={captureFrame}>Bu kareyi yakala</button></div>
          </> : <div className="video-empty">YouTube bağlantısı gir veya bilgisayarından yerel maç videosu seç.</div>}
          <label className="file-picker">Yerel video seç<input type="file" accept="video/*" onChange={event => loadVideo(event.target.files?.[0])} /></label>
          {frames.length > 0 && <div className="frame-strip">{frames.map(frame =>
            <button key={frame.id} className={selectedFrame === frame.id ? 'frame-thumb active' : 'frame-thumb'} onClick={() => setSelectedFrame(frame.id)}>
              {frame.imageUrl ? <img src={frame.imageUrl} alt={`Kare ${formatTime(frame.seconds)}`} /> : <span className="frame-timestamp">YouTube</span>}<small>{formatTime(frame.seconds)}</small>
            </button>
          )}</div>}
          {activeFrame && <div className="selected-frame">{activeFrame.imageUrl ? <img src={activeFrame.imageUrl} alt="Seçili maç karesi" /> : <div className="timestamp-only">YouTube zaman işareti</div>}<span>Etiketlenecek an: {formatTime(activeFrame.seconds)}</span></div>}
          {activeFrame && <VisionAnnotator frameId={activeFrame.id} videoId={activeFrame.videoId} imageUrl={activeFrame.imageUrl} timestamp={formatTime(activeFrame.seconds)} />}
        </article>

        <article className="replay-panel">
          <h3>2. Kareyi ve kararı etiketle</h3>
          <label>Oyuncu / veri kaynağı<input value={sourcePlayer} onChange={event => setSourcePlayer(event.target.value)} /></label>
          <label>Kendi iksirin <b>{ownElixir}</b><input type="range" min="0" max="10" value={ownElixir} onChange={event => setOwnElixir(Number(event.target.value))} /></label>
          <label>Rakip iksiri<select value={opponentElixir === null ? '' : String(opponentElixir)} onChange={event => setOpponentElixir(event.target.value === '' ? null : Number(event.target.value))}><option value="">Bilinmiyor</option>{Array.from({ length: 11 }, (_, value) => <option key={value} value={value}>{value}</option>)}</select></label>
          <label>Maç aşaması<select value={phase} onChange={event => setPhase(event.target.value as MatchPhase)}>{Object.entries(phaseLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
          <label>Oynanan kart<select value={cardKey} onChange={event => setCardKey(event.target.value)}>{cards.filter(card => !card.special).map(card => <option key={card.key} value={card.key}>{card.name} · {card.elixir} iksir</option>)}</select></label>
          <label>Rakibin bilinen deste kartları<input value={opponentCardsText} onChange={event => setOpponentCardsText(event.target.value)} placeholder="hog-rider, fireball, log" /></label>
          <label>Rakibin oynadığı kart geçmişi (eskiden yeniye)<input value={opponentPlayedCardsText} onChange={event => setOpponentPlayedCardsText(event.target.value)} placeholder="hog-rider, fireball, ice-spirit, cannon" /></label>
          <label>Elindeki kartlar (virgülle ayır)<input value={ownHandText} onChange={event => setOwnHandText(event.target.value)} placeholder="knight, archers, fireball, giant" /></label>
          <div className="placement-label"><strong>Yerleşim koordinatı</strong><span>X {x}% · Y {y}%</span></div>
          <label>X<input type="range" min="0" max="100" value={x} onChange={event => setX(Number(event.target.value))} /></label>
          <label>Y<input type="range" min="0" max="100" value={y} onChange={event => setY(Number(event.target.value))} /></label>
          <label>Not<input value={notes} onChange={event => setNotes(event.target.value)} placeholder="Örn. rakibin tankına karşı savunma" /></label>
          <button className="primary-action" disabled={!activeFrame} onClick={addExample}>Kararı eğitim verisine ekle</button>
          {message && <p className="replay-message">{message}</p>}
        </article>
      </div>

      <div className="replay-grid lower">
        <article className="replay-panel">
          <h3>3. Görüntü tanıma durumu</h3>
          <p className="muted">Video karelerini çıkarma çalışıyor. Otomatik kart/birlik/kule/iksir tanıma modeli henüz eklenmedi; bu nedenle veriler insan tarafından doğrulanıyor.</p>
          <div className="capability-list">
            <span>Video kareleri <b className="ready">Hazır</b></span>
            <span>Kart tanıma <b>Model gerekli</b></span>
            <span>Birlik ve kule tanıma <b>Model gerekli</b></span>
            <span>İksir tanıma <b>Model gerekli</b></span>
          </div>
          <small className="muted">Durum kodu: {visionCapability.cardRecognition}</small>
        </article>
        <article className="replay-panel">
          <h3>4. Öğrenilmiş örnek eşleştirmesi</h3>
          {learned ? <div className="learned-result"><strong>{cards.find(card => card.key === learned.cardKey)?.name ?? learned.cardKey}</strong>
            <span>Benzer örneklerde ağırlıklı tercih · %{Math.round(learned.confidence * 100)}</span>
            <span>Önerilen yerleşim: X {learned.x}% / Y {learned.y}%</span>
            <small>{learned.explanation} ({learned.neighbors} eşleşme)</small></div>
            : <p className="muted">Henüz etiketli örnek yok. Birkaç farklı maç durumu eklediğinde benzer durumlar karşılaştırılabilir.</p>}
          <div className="dataset-actions">
            <button onClick={exportDataset} disabled={!dataset.examples.length}>JSON dışa aktar</button>
            <label className="file-picker secondary">JSON içe aktar<input type="file" accept="application/json,.json" onChange={event => importDataset(event.target.files?.[0])} /></label>
          </div>
          <p className="muted tiny">Bu, etiketli örneklerle çalışan açıklanabilir bir başlangıç modelidir; derin öğrenme eğitimi değildir.</p>
        </article>
      </div>

      <MatchStatePanel
        observations={replayObservations}
        title="Bu videonun kronolojik maç durumu"
        description={activeVideoName ? `${activeVideoName} · yalnızca doğrulanmış etiketler ve kaydedilmiş hamleler` : 'Önce bir video yükle ve karar anlarını etiketle'}
      />
      <ReplayStrategyPanel observations={replayObservations} examples={activeVideoExamples} />

      <article className="replay-panel">
        <h3>5. Farklı maçlarla çevrimdışı değerlendirme</h3>
        <p className="muted">Her karar, yalnızca başka videolardan gelen örneklerle karşılaştırılır. Aynı videodaki komşu kareler eğitim tarafına sızdırılmaz.</p>
        <div className="capability-list">
          <span>Toplam etiketli karar <b>{evaluation.totalExamples}</b></span>
          <span>Bağımsız test kararı <b>{evaluation.evaluatedExamples}</b></span>
          <span>Öğrenilmiş model kapsaması <b>{Math.round(evaluation.learnedCoverage * 100)}%</b></span>
          <span>Öğrenilmiş Top-1 doğruluğu <b>{evaluation.learnedTop1Accuracy === null ? '—' : Math.round(evaluation.learnedTop1Accuracy * 100) + '%'}</b></span>
          <span>Sezgisel Top-1 doğruluğu <b>{evaluation.heuristicTop1Accuracy === null ? '—' : Math.round(evaluation.heuristicTop1Accuracy * 100) + '%'}</b></span>
          <span>Sezgisel Top-3 kapsaması <b>{evaluation.heuristicTop3Accuracy === null ? '—' : Math.round(evaluation.heuristicTop3Accuracy * 100) + '%'}</b></span>
          <span>Ortalama yerleşim hatası <b>{evaluation.meanPlacementError === null ? '—' : evaluation.meanPlacementError.toFixed(1) + ' puan'}</b></span>
          <span>Test dışı bırakılan karar <b>{evaluation.skippedExamples}</b></span>
        </div>
        <p className="muted tiny">Ölçümler kazanma oranı değildir. Gerçek oyun fiziği ve rakip tepkileri simüle edilmez.</p>
      </article>

      <article className="replay-panel">
        <h3>6. Sıralı karar zinciri denemesi</h3>
        <p className="muted">Etiketli maç kararları zaman sırasıyla işlenir. Her adımda yalnızca diğer videolardaki örnekler öğrenme kaynağı olabilir.</p>
        <div className="capability-list">
          <span>İşlenen maç <b>{decisionChain.videoCount}</b></span>
          <span>Karar adımı <b>{decisionChain.decisionCount}</b></span>
          <span>Yasal hamle oranı <b>{decisionChain.legalMoveRate === null ? '—' : Math.round(decisionChain.legalMoveRate * 100) + '%'}</b></span>
          <span>Top-1 karar uyuşması <b>{decisionChain.top1Agreement === null ? '—' : Math.round(decisionChain.top1Agreement * 100) + '%'}</b></span>
          <span>Top-3 kapsaması <b>{decisionChain.top3Coverage === null ? '—' : Math.round(decisionChain.top3Coverage * 100) + '%'}</b></span>
          <span>AI seçiminin iksir maliyeti <b>{decisionChain.policyElixirSpent}</b></span>
          <span>Etiketli hamlelerin iksir maliyeti <b>{decisionChain.labelledElixirSpent}</b></span>
          <span>En uzun doğru karar serisi <b>{decisionChain.longestCorrectStreak}</b></span>
        </div>
        <p className="muted tiny">Bu, kayıtlı gözlemler üzerinde sıralı karar testidir; AI hamlesinin sonraki oyun durumunu değiştirdiği veya gerçek savaş fiziği simüle edildiği varsayılmaz.</p>
      </article>

      <article className="replay-panel examples-panel">
        <div className="examples-header"><h3>7. Eğitim veri kümesi</h3><button onClick={async () => { if (confirm('Tüm etiketli kararları ve kayıtlı kareleri silmek istiyor musun?')) { try { await clearFrameAssets(); } catch { /* Clear metadata even if the asset store is unavailable. */ } setFrames([]); restoredAssetIdsRef.current.clear(); setDataset(emptyDataset()); } }}>Veri kümesini temizle</button></div>
        {dataset.examples.length ? <div className="example-list">{[...dataset.examples].reverse().slice(0, 30).map(example =>
          <div className="example-row" key={example.id}><div><strong>{cards.find(card => card.key === example.action.cardKey)?.name ?? example.action.cardKey}</strong>
            <span>{example.sourcePlayer} · {example.videoName} · {formatTime(example.timestampSeconds)}</span>
            <small>{phaseLabels[example.observation.phase]} · iksir {example.observation.ownElixir}/{example.observation.opponentElixir ?? 'Bilinmiyor'} · X{example.action.x}/Y{example.action.y}</small></div>
            <button onClick={() => deleteExample(example.id)}>Sil</button></div>
        )}</div> : <p className="muted">Henüz veri yok. İlk örneği eklediğinde burada görünecek.</p>}
      </article>
    </section>
  );
}

function splitKeys(value: string): string[] {
  return [...new Set(value.split(',').map(item => item.trim()).filter(Boolean))];
}

function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds)) return '00:00';
  const safe = Math.max(0, Math.floor(seconds));
  return `${String(Math.floor(safe / 60)).padStart(2, '0')}:${String(safe % 60).padStart(2, '0')}`;
}

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}
