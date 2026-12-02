import { useEffect, useMemo, useRef, useState, type ChangeEvent, type MouseEvent } from 'react';
import { cards } from '../data/catalog';
import { replaySources } from '../learning/sources';
import { createReviewFrameKey, createVerifiedCardPlayEvent, hasDuplicateReplayEvent } from '../learning/review';
import type { ReplayEvent, ReplaySource } from '../learning/types';
import { findHandChangeCandidates, type HandChangeCandidate } from '../learning/temporal-hand-tracking';
import { bestSlotMatch, findHandSlotChangeCandidates, matchesHandSlotSample, matchesWholeHandSample, sameCropRegion, splitHandRegionIntoSlots, type HandSlotChangeCandidate, type HandSlotFeature, type HandSlotIndex } from '../learning/hand-slots';
import { appendCardVisualSample } from '../learning/sample-storage';
import { deletePersistedSample, loadSamplesWithLegacyMigration, persistSampleList, SampleOperationQueue } from '../learning/sample-persistence';
import { appendReviewDecision, importReviewHistory, latestReviewDecision, normalizeStoredReviewHistory, reviewHistoryToCsv, serializeReviewHistory, type ReviewDecision } from '../learning/review-history';
import {
  DEFAULT_VISION_REGIONS, VISION_REGION_LABELS, extractCardFeature, rankCardMatches,
  type CardVisualSample, type CropRegion, type VisionRegionType
} from '../learning/vision';
import { observeLiveFrame } from '../learning/live-perception';
import type { LiveGameState } from '../engine/live-state';
import { applyManualArenaObservations, type ArenaUnitLabel } from '../learning/arena-observations';
import { createVerifiedHandObservation, handObservationToCardVisualSample } from '../learning/hand-observation-adapter';
import TrainingDatasetPanel from './TrainingDatasetPanel';

type Frame = { fileName: string; timestampMs: number; dataUrl?: string; error?: string };
type SlotPrediction = { slotIndex: HandSlotIndex; matches: ReturnType<typeof rankCardMatches> };
type Prediction = { fileName: string; timestampMs: number; matches: ReturnType<typeof rankCardMatches>; slotMatches?: SlotPrediction[]; feature?: number[]; liveState?: LiveGameState; error?: string };
const STORAGE_KEY = 'clash-royale-ai.card-vision-samples.v1';
const REGION_STORAGE_KEY = 'clash-royale-ai.card-vision-regions.v1';
const REVIEW_STORAGE_KEY = 'clash-royale-ai.card-vision-reviews.v1';
const sampleOperationQueue = new SampleOperationQueue();

function parseSamples(value: unknown): CardVisualSample[] {
  if (!Array.isArray(value)) return [];
  return value.filter((sample): sample is CardVisualSample =>
    sample && typeof sample.id === 'string' && typeof sample.cardKey === 'string' &&
    Array.isArray(sample.feature) && sample.feature.length === 192 &&
    sample.feature.every((part: unknown) => typeof part === 'number' && Number.isFinite(part)) &&
    sample.region && (sample.slotIndex === undefined || sample.slotIndex === 0 || sample.slotIndex === 1 || sample.slotIndex === 2 || sample.slotIndex === 3) && (sample.regionType === undefined || sample.regionType === 'hand' || sample.regionType === 'arena' || sample.regionType === 'towers') && typeof sample.sourceFrame === 'string' && Number.isFinite(sample.timestampMs)
  );
}
function loadSamples(): CardVisualSample[] {
  try {
    return parseSamples(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]'));
  } catch { return []; }
}

async function writeSamples(samples: CardVisualSample[]): Promise<{ saved: boolean; error?: string }> {
  if (window.crDataset?.writeSamples) return persistSampleList(samples, window.crDataset.writeSamples);
  return persistSampleList(samples, async serialized => {
    try {
      localStorage.setItem(STORAGE_KEY, serialized);
      return { saved: true };
    } catch (error) {
      return { error: `Aygıt depolama kotası aşıldı; örnek kaydedilmedi: ${String(error)}` };
    }
  });
}
async function readLatestSamples(): Promise<CardVisualSample[]> {
  if (!window.crDataset?.readSamples) return loadSamples();
  const stored = await window.crDataset.readSamples();
  if (stored.error) throw new Error(stored.error);
  if (stored.json === null || stored.json === undefined) return loadSamples();
  return parseSamples(JSON.parse(stored.json));
}
function loadReviewDecisions(): ReviewDecision[] {
  try {
    const value = JSON.parse(localStorage.getItem(REVIEW_STORAGE_KEY) ?? '[]');
    return normalizeStoredReviewHistory(value);
  } catch { return []; }
}
function percent(value: number): string { return `${value}%`; }
function timestampLabel(timestampMs: number): string {
  const seconds = Math.floor(timestampMs / 1000);
  return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
}

export default function CardVisionLab({
  frames, selectedFrame, existingEvents, onVerifiedEvent, analysisScopeKey, videoSessionKey, frameSessionId, videoHash, availableSources = replaySources
}: {
  frames: Frame[];
  selectedFrame: Frame | null;
  existingEvents: ReplayEvent[];
  onVerifiedEvent: (event: ReplayEvent) => void;
  analysisScopeKey: string;
  videoSessionKey: string;
  frameSessionId?: string;
  videoHash?: string;
  availableSources?: ReplaySource[];
}) {
  const [samples, setSamples] = useState<CardVisualSample[]>(loadSamples);
  const [samplesLoaded, setSamplesLoaded] = useState(() => !window.crDataset?.readSamples);
  const [cardKey, setCardKey] = useState(cards.find(card => !card.special)?.key ?? 'knight');
  const [activeRegion, setActiveRegion] = useState<VisionRegionType>('hand');
  const [regions, setRegions] = useState<Record<VisionRegionType, CropRegion>>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(REGION_STORAGE_KEY) ?? 'null');
      return {
        hand: { ...DEFAULT_VISION_REGIONS.hand, ...(saved?.hand ?? {}) },
        arena: { ...DEFAULT_VISION_REGIONS.arena, ...(saved?.arena ?? {}) },
        towers: { ...DEFAULT_VISION_REGIONS.towers, ...(saved?.towers ?? {}) }
      };
    } catch { return DEFAULT_VISION_REGIONS; }
  });
  const region = regions[activeRegion];
  const [predictions, setPredictions] = useState<Prediction[]>([]);
  const [temporalCandidates, setTemporalCandidates] = useState<HandChangeCandidate[]>([]);
  const [slotCandidates, setSlotCandidates] = useState<HandSlotChangeCandidate[]>([]);
  const [labelledSlot, setLabelledSlot] = useState<HandSlotIndex>(0);
  const [selectedCards, setSelectedCards] = useState<Record<string, string>>({});
  const [decisions, setDecisions] = useState<ReviewDecision[]>(loadReviewDecisions);
  const [sourceId, setSourceId] = useState(availableSources[0]?.id ?? '');
  const [matchId, setMatchId] = useState('match-1');
  const [player, setPlayer] = useState<'blue' | 'red'>('blue');
  const [elixirBefore, setElixirBefore] = useState('');
  const [busy, setBusy] = useState(false);
  const [savingSample, setSavingSample] = useState(false);
  const [arenaLabels, setArenaLabels] = useState<ArenaUnitLabel[]>([]);
  const [arenaPoint, setArenaPoint] = useState({ x: 0.5, y: 0.5 });
  const [arenaCardKey, setArenaCardKey] = useState(cards.find(card => !card.special)?.key ?? 'knight');
  const [arenaPlayer, setArenaPlayer] = useState<'self' | 'opponent'>('opponent');
  const [arenaLane, setArenaLane] = useState<'left' | 'right' | 'middle' | 'unknown'>('unknown');
  const [arenaHpRatio, setArenaHpRatio] = useState('');
  const [towerLeftHp, setTowerLeftHp] = useState('');
  const [towerRightHp, setTowerRightHp] = useState('');
  const [towerKingHp, setTowerKingHp] = useState('');
  const savingSampleRef = useRef(false);
  const [message, setMessage] = useState('');
  const analysisRunRef = useRef(0);
  useEffect(() => {
    if (!window.crDataset?.readSamples) return;
    let cancelled = false;
    (async () => {
      try {
        const loaded = await sampleOperationQueue.enqueue(() => loadSamplesWithLegacyMigration(
          window.crDataset!.readSamples,
          () => {
            const legacy = loadSamples();
            return legacy.length ? JSON.stringify(legacy) : null;
          },
          window.crDataset!.writeSamples
        ));
        if (cancelled) return;
        if (loaded.error) { setMessage(loaded.error); return; }
        if (loaded.json !== null) setSamples(parseSamples(JSON.parse(loaded.json)));
      } catch (error) {
        if (!cancelled) setMessage(`Örnekler yüklenemedi: ${String(error)}`);
      } finally {
        if (!cancelled) setSamplesLoaded(true);
      }
    })();
    return () => { cancelled = true; };
  }, []);
  useEffect(() => {
    analysisRunRef.current += 1;
    setPredictions([]);
    setTemporalCandidates([]);
    setSlotCandidates([]);
    setSelectedCards({});
    setBusy(false);
    setMessage('');
  }, [analysisScopeKey]);
  useEffect(() => {
    analysisRunRef.current += 1;
    setPredictions([]);
    setTemporalCandidates([]);
    setSlotCandidates([]);
    setSelectedCards({});
    setBusy(false);
    setMessage('Kart eli görüntü alanı değişti; eski analiz sonuçları temizlendi.');
  }, [regions.hand]);
  const availableCards = useMemo(() => cards.filter(card => !card.special), []);
  const knownCardKeys = useMemo(() => new Set(cards.map(card => card.key)), []);

  function updateRegion(field: keyof CropRegion, value: string) {
    const numeric = Number(value);
    if (!Number.isFinite(numeric)) return;
    setRegions(current => {
      const next = { ...current, [activeRegion]: { ...current[activeRegion], [field]: Math.max(0, Math.min(1, numeric / 100)) } };
      localStorage.setItem(REGION_STORAGE_KEY, JSON.stringify(next));
      return next;
    });
  }
  function chooseArenaPoint(event: MouseEvent<HTMLImageElement>) {
    const bounds = event.currentTarget.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return;
    setArenaPoint({
      x: Math.max(0, Math.min(1, (event.clientX - bounds.left) / bounds.width)),
      y: Math.max(0, Math.min(1, (event.clientY - bounds.top) / bounds.height))
    });
  }
  function addArenaLabel() {
    if (!selectedFrame) { setMessage('Önce arena etiketi için bir kare seç.'); return; }
    const parsedHp = arenaHpRatio === '' ? null : Number(arenaHpRatio);
    if (parsedHp !== null && (!Number.isFinite(parsedHp) || parsedHp < 0 || parsedHp > 1)) {
      setMessage('Birlik can oranı 0 ile 1 arasında olmalı.');
      return;
    }
    const label: ArenaUnitLabel = {
      id: `manual-unit-${selectedFrame.timestampMs}-${arenaLabels.length + 1}`,
      player: arenaPlayer,
      cardKey: arenaCardKey,
      position: arenaPoint,
      lane: arenaLane,
      hpRatio: parsedHp
    };
    setArenaLabels(current => [...current, label]);
    setMessage(`Arena etiketi eklendi: ${label.cardKey ?? 'bilinmeyen birlik'} (${Math.round(label.position.x * 100)}%, ${Math.round(label.position.y * 100)}%).`);
  }
  function numericTower(value: string): number | undefined {
    if (value.trim() === '') return undefined;
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : undefined;
  }
  const selectedTowerLabels = {
    leftHp: numericTower(towerLeftHp),
    rightHp: numericTower(towerRightHp),
    kingHp: numericTower(towerKingHp)
  };
  function clearArenaLabels() {
    setArenaLabels([]);
    setTowerLeftHp('');
    setTowerRightHp('');
    setTowerKingHp('');
    setMessage('Arena ve kule insan etiketleri temizlendi.');
  }
  function saveDecision(decision: ReviewDecision) {
    const next = appendReviewDecision(decisions, decision);
    setDecisions(next);
    localStorage.setItem(REVIEW_STORAGE_KEY, JSON.stringify(next));
  }
  async function importReviewHistoryFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      const report = importReviewHistory(await file.text(), decisions);
      if (report.errors.length) {
        setMessage(`Geçmiş içe aktarılmadı: ${report.errors.join(' ')}`);
      } else {
        setDecisions(report.decisions);
        localStorage.setItem(REVIEW_STORAGE_KEY, JSON.stringify(report.decisions));
        setMessage(`İnceleme geçmişi birleştirildi: ${report.added} yeni kayıt eklendi, ${report.skipped} tekrar atlandı.`);
      }
    } catch (error) {
      setMessage(`Geçmiş dosyası okunamadı: ${String(error)}`);
    } finally {
      event.target.value = '';
    }
  }
  function downloadReviewHistory(format: 'json' | 'csv') {
    const content = format === 'json' ? serializeReviewHistory(decisions) : reviewHistoryToCsv(decisions);
    const blob = new Blob([content], { type: format === 'json' ? 'application/json;charset=utf-8' : 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `clash-royale-review-history.${format}`;
    anchor.click();
    URL.revokeObjectURL(url);
  }
  async function saveLabelledSample() {
    if (savingSampleRef.current) return;
    if (!selectedFrame?.dataUrl) { setMessage('Önce galeriden bir kare seç.'); return; }
    savingSampleRef.current = true;
    setSavingSample(true);
    setBusy(true);
    try {
      if (activeRegion !== 'hand') { setMessage('Kart örnekleri yalnızca Kart eli bölgesinden etiketlenir. Arena ve Kuleler alanları ayrı gözlem bölgeleri olarak ayarlanır.'); return; }
      const selectedSlot = splitHandRegionIntoSlots(regions.hand)[labelledSlot];
      if (!selectedSlot) { setMessage('Kart eli alanı dört ayrı yuvaya bölünemeyecek kadar dar veya ekran dışında. Görüntü alanını düzelt.'); return; }
      const sampleRegion = selectedSlot.region;
      const feature = await extractCardFeature(selectedFrame.dataUrl, sampleRegion);
      const observation = createVerifiedHandObservation({
        sourceId, matchId: matchId.trim(), timestampMs: selectedFrame.timestampMs, player,
        cardKey, fileName: selectedFrame.fileName, observedAt: new Date().toISOString(),
        videoHash: videoHash ?? '', sessionId: frameSessionId ?? '', slotIndex: labelledSlot,
        crop: sampleRegion, feature
      });
      const converted = handObservationToCardVisualSample(observation, feature);
      if (!converted.sample) throw new Error(`İnsan doğrulamalı el gözlemi dönüştürülemedi: ${converted.reason}`);
      const sample: CardVisualSample = converted.sample;
      const result = await sampleOperationQueue.enqueue(async () => {
        const next = appendCardVisualSample(await readLatestSamples(), sample);
        const saved = await writeSamples(next);
        return { next, saved };
      });
      if (!result.saved.saved) { setMessage(result.saved.error ?? 'Örnek kaydedilemedi; ekranda gösterilmedi.'); return; }
      setSamples(result.next);
      setMessage(`${cards.find(card => card.key === cardKey)?.name ?? cardKey} · ${labelledSlot + 1}. yuva için etiketli görüntü örneği kaydedildi.`);
    } catch (error) {
      setMessage(`Örnek kaydedilemedi: ${String(error)}`);
    } finally {
      savingSampleRef.current = false;
      setSavingSample(false);
      setBusy(false);
    }
  }
  async function analyzeFrames() {
    const runId = ++analysisRunRef.current;
    const usable = frames.filter(frame => frame.dataUrl);
    const handSamples = samples.filter(sample => (!sample.regionType || sample.regionType === 'hand') && matchesWholeHandSample(sample, regions.hand));
    const slotRegions = splitHandRegionIntoSlots(regions.hand);
    const slotFeatures: HandSlotFeature[] = [];
    if (slotRegions.length !== 4) { setMessage('Kart eli alanı dört ayrı yuvaya bölünemeyecek kadar dar veya ekran dışında. Görüntü alanını düzelt.'); return; }
    if (!usable.length) { setMessage('Analiz edilecek yüklenmiş kare yok.'); return; }
    setBusy(true);
    setPredictions([]);
    setTemporalCandidates([]);
    setSlotCandidates([]);
    setMessage('Dört kart yuvası ve görüntüler karşılaştırılıyor...');
    try {
      const results: Prediction[] = [];
      for (const frame of usable) {
        let feature: number[] | undefined;
        let error: string | undefined;
        try { feature = await extractCardFeature(frame.dataUrl!, regions.hand); }
        catch (caught) { error = String(caught); }
        const slotMatches: SlotPrediction[] = [];
        for (const slot of slotRegions) {
          try {
            const slotFeature = await extractCardFeature(frame.dataUrl!, slot.region);
            slotFeatures.push({ slotIndex: slot.slotIndex, fileName: frame.fileName, timestampMs: frame.timestampMs, feature: slotFeature });
            const slotSamples = samples.filter(sample => (!sample.regionType || sample.regionType === 'hand') && matchesHandSlotSample(sample, slot.slotIndex, slot.region));
            slotMatches.push({ slotIndex: slot.slotIndex, matches: rankCardMatches(slotFeature, slotSamples, 3) });
          } catch { /* A failed slot crop must not invalidate the other slots or the frame. */ }
        }
        let liveState: LiveGameState | undefined;
        if (frame.dataUrl) {
          try {
            liveState = await observeLiveFrame(
              { dataUrl: frame.dataUrl, capturedAtMs: frame.timestampMs, matchId },
              { regions: { hand: regions.hand }, samples }
            );
            if (selectedFrame?.timestampMs === frame.timestampMs) {
              liveState = applyManualArenaObservations(liveState, arenaLabels, selectedTowerLabels);
            }
          } catch { /* The raw prediction remains useful even when state assembly fails. */ }
        }
        results.push({
          fileName: frame.fileName, timestampMs: frame.timestampMs, feature,
          matches: feature ? rankCardMatches(feature, handSamples, 3) : [], liveState,
          slotMatches, error
        });
      }
      if (runId !== analysisRunRef.current) return;
      setPredictions(results);
      setTemporalCandidates(findHandChangeCandidates(results.filter((item): item is Prediction & { feature: number[] } => Boolean(item.feature)).map(item => ({ fileName: item.fileName, timestampMs: item.timestampMs, feature: item.feature }))));
      setSlotCandidates(findHandSlotChangeCandidates(slotFeatures));
      setMessage(`${results.length} kare ve dört kart yuvası analiz edildi. Değişimler yalnızca belirsiz inceleme önerisidir; olay kaydı oluşturmaz.`);
    } catch (error) {
      if (runId === analysisRunRef.current) setMessage(`Analiz başarısız: ${String(error)}`);
    } finally {
      if (runId === analysisRunRef.current) setBusy(false);
    }
  }
  async function deleteSample(id: string) {
    try {
      const result = await sampleOperationQueue.enqueue(() => deletePersistedSample(id, readLatestSamples, writeSamples));
      if (result.error) { setMessage(result.error); return; }
      setSamples(result.samples);
      setMessage('Etiketli örnek silindi.');
    } catch (error) {
      setMessage(`Örnek silinemedi; mevcut kayıtlar korundu: ${String(error)}`);
    }
  }
  async function clearSamples() {
    const saved = await sampleOperationQueue.enqueue(() => writeSamples([]));
    if (!saved.saved) { setMessage(saved.error ?? 'Örnekler silinemedi.'); return; }
    setSamples([]);
    setPredictions([]);
    setMessage('Tüm görsel örnekler silindi.');
  }
  function reviewKey(prediction: Prediction): string { return createReviewFrameKey({ videoId: videoSessionKey, sourceId, matchId, player, timestampMs: prediction.timestampMs, fileName: prediction.fileName }); }
  function suggestedCardKey(prediction: Prediction): string | undefined {
    return bestSlotMatch(prediction.slotMatches ?? [], prediction.matches)?.cardKey;
  }
  function rejectAsNotCard(prediction: Prediction) {
    saveDecision({ id: `review-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`, frameKey: reviewKey(prediction), timestampMs: prediction.timestampMs, decision: 'not-card', sourceId, matchId: matchId.trim(), player, fileName: prediction.fileName, suggestedCardKey: selectedCards[prediction.fileName] ?? suggestedCardKey(prediction), updatedAt: new Date().toISOString() });
    setMessage(`${timestampLabel(prediction.timestampMs)} karesi kart olayı olarak reddedildi; replay ve eğitim verisine eklenmedi.`);
  }
  function confirmCard(prediction: Prediction) {
    try {
      const confirmedCardKey = selectedCards[prediction.fileName] ?? suggestedCardKey(prediction);
      if (!confirmedCardKey) {
        setMessage('Kart eşleşmesi yok. Olay oluşturmadan önce doğru kartı listeden kendin seç.');
        return;
      }
      const event = createVerifiedCardPlayEvent({
        sourceId, matchId, timestampMs: prediction.timestampMs, player,
        cardKey: selectedCards[prediction.fileName] ?? suggestedCardKey(prediction) ?? '',
        elixirBefore: Number(elixirBefore)
      });
      if (hasDuplicateReplayEvent(existingEvents, event)) {
        setMessage('Bu video zamanı, maç, oyuncu ve kart için aynı olay zaten kayıtlı.');
        return;
      }
      onVerifiedEvent(event);
      saveDecision({ id: `review-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`, frameKey: reviewKey(prediction), timestampMs: prediction.timestampMs, decision: 'verified', sourceId, matchId: matchId.trim(), player, fileName: prediction.fileName, cardKey: event.cardKey, suggestedCardKey: suggestedCardKey(prediction), eventId: event.id, elixirBefore: event.elixirBefore, updatedAt: new Date().toISOString() });
      setMessage(`${timestampLabel(prediction.timestampMs)} zamanındaki ${cards.find(card => card.key === event.cardKey)?.name ?? event.cardKey} olayı insan tarafından doğrulandı ve replay kayıtlarına eklendi.`);
    } catch (error) {
      setMessage(String(error));
    }
  }

  return (
    <div className="card-vision-lab">
      <div className="section-title">
        <div><h3>Kart görüntüsü eşleştirme · Deneysel</h3><p>Etiketlediğin kart kırpıntılarını referans alarak benzer kareleri bulur</p></div>
        <span className="pill">{samples.length} örnek</span>
      </div>
      <p className="vision-disclaimer">Bu sürüm eğitilmiş bir kart tanıyıcı değildir. RGB benzerliği hesaplar; skor olasılık değildir. Eşleşme, kartın gerçekten oynandığını kanıtlamaz. Her kareyi insan incelemelidir.</p>
      <div className="vision-controls">
        <label>Görüntü bölgesi
          <select value={activeRegion} onChange={event => setActiveRegion(event.target.value as VisionRegionType)}>
            {(['hand', 'arena', 'towers'] as const).map(key => <option value={key} key={key}>{VISION_REGION_LABELS[key]}</option>)}
          </select>
        </label>
        <label>Kart etiketi
          <select value={cardKey} onChange={event => setCardKey(event.target.value)}>
            {availableCards.map(card => <option value={card.key} key={card.key}>{card.name}</option>)}
          </select>
        </label>
        <label>Kart yuvası
          <select value={labelledSlot} onChange={event => setLabelledSlot(Number(event.target.value) as HandSlotIndex)}>
            {[0, 1, 2, 3].map(slot => <option value={slot} key={slot}>{slot + 1}. yuva (soldan sağa)</option>)}
          </select>
        </label>
        <div className="vision-region">
          <strong>Görüntü alanı (%)</strong>
          {(['x', 'y', 'width', 'height'] as const).map(field => (
            <label key={field}>{field.toUpperCase()}
              <input type="number" min="1" max="100" step="1" value={Math.round(region[field] * 100)} onChange={event => updateRegion(field, event.target.value)} />
            </label>
          ))}
        </div>
      </div>
      <p className="vision-region-hint">{activeRegion === 'hand' ? 'Kart örnekleri bu alandan alınır ve yalnızca aynı alanın örnekleriyle karşılaştırılır.' : activeRegion === 'arena' ? 'Arena kırpımı ayrı ayarlanır; bu sürüm arena olaylarını henüz otomatik sınıflandırmaz.' : 'Kule kırpımı ayrı ayarlanır; bu sürüm kule canını henüz okumaz.'}</p>
      <div className="arena-labeler">
        <div className="section-title"><div><strong>Arena ve kule insan etiketleri</strong><p>Kare üzerinde birliğin konumuna tıkla. Bu etiketler otomatik algılama sonucu değildir; yalnızca seçili karedeki LiveGameState’i doğrulamak için kullanılır.</p></div><span className="pill">{arenaLabels.length} birlik</span></div>
        {selectedFrame?.dataUrl ? <div className="arena-label-image-wrap">
          <img src={selectedFrame.dataUrl} alt="Arena etiketi için seçili kare" className="arena-label-image" onClick={chooseArenaPoint} />
          <span className="arena-label-crosshair" style={{ left: `${arenaPoint.x * 100}%`, top: `${arenaPoint.y * 100}%` }} />
        </div> : <p>Etiketleme için Replay Lab galeriden bir kare seç.</p>}
        <div className="vision-controls">
          <label>Birlik kartı<select value={arenaCardKey} onChange={event => setArenaCardKey(event.target.value)}>{availableCards.map(card => <option value={card.key} key={card.key}>{card.name}</option>)}</select></label>
          <label>Taraf<select value={arenaPlayer} onChange={event => setArenaPlayer(event.target.value as 'self' | 'opponent')}><option value="self">Benim</option><option value="opponent">Rakip</option></select></label>
          <label>Koridor<select value={arenaLane} onChange={event => setArenaLane(event.target.value as 'left' | 'right' | 'middle' | 'unknown')}><option value="unknown">Bilinmiyor</option><option value="left">Sol</option><option value="middle">Orta</option><option value="right">Sağ</option></select></label>
          <label>Can oranı (0–1)<input value={arenaHpRatio} onChange={event => setArenaHpRatio(event.target.value)} placeholder="bilinmiyor" /></label>
        </div>
        <div className="vision-actions"><button type="button" onClick={addArenaLabel} disabled={!selectedFrame?.dataUrl}>Konumdaki birliği etiketle</button><button type="button" className="vision-clear" onClick={clearArenaLabels} disabled={!arenaLabels.length && !towerLeftHp && !towerRightHp && !towerKingHp}>Etiketleri temizle</button></div>
        <div className="vision-controls">
          <label>Sol kule HP<input value={towerLeftHp} onChange={event => setTowerLeftHp(event.target.value)} placeholder="bilinmiyor" /></label>
          <label>Sağ kule HP<input value={towerRightHp} onChange={event => setTowerRightHp(event.target.value)} placeholder="bilinmiyor" /></label>
          <label>Kral kulesi HP<input value={towerKingHp} onChange={event => setTowerKingHp(event.target.value)} placeholder="bilinmiyor" /></label>
        </div>
        {!!arenaLabels.length && <ul>{arenaLabels.map(label => <li key={label.id}>{label.player === 'self' ? 'Benim' : 'Rakip'} · {cards.find(card => card.key === label.cardKey)?.name ?? label.cardKey} · ({Math.round(label.position.x * 100)}%, {Math.round(label.position.y * 100)}%)</li>)}</ul>}
      </div>
      <div className="vision-actions">
        <button type="button" onClick={saveLabelledSample} disabled={!samplesLoaded || busy || savingSample || !selectedFrame?.dataUrl || activeRegion !== 'hand'}>Seçili kareyi bu kart olarak etiketle</button>
        <button type="button" onClick={analyzeFrames} disabled={!samplesLoaded || busy || savingSample || !frames.some(frame => frame.dataUrl)}>Yüklü kareleri karşılaştır</button>
      </div>
      {message && <p className="vision-message">{message}</p>}
      {samples.length > 0 && (
        <div className="vision-samples">
          <strong>Etiketli örnekler</strong>
          <div>{availableCards.filter(card => samples.some(sample => sample.cardKey === card.key)).map(card => (
            <span key={card.key}>{card.name}: {samples.filter(sample => sample.cardKey === card.key).length}</span>
          ))}</div>
          <button type="button" className="vision-clear" onClick={() => void clearSamples()} disabled={savingSample}>Örnekleri temizle</button>
          <div className="vision-sample-list">{samples.map(sample => (
            <div key={sample.id}><span>{cards.find(card => card.key === sample.cardKey)?.name ?? sample.cardKey} · {timestampLabel(sample.timestampMs)} · {sample.slotIndex === undefined ? 'Tam el (eski örnek)' : `${sample.slotIndex + 1}. yuva`} · {VISION_REGION_LABELS[sample.regionType ?? 'hand']}</span><button type="button" onClick={() => deleteSample(sample.id)} disabled={savingSample}>Sil</button></div>
          ))}</div>
        </div>
      )}
      <div className="review-audit">
        <div className="review-audit-head">
          <div><strong>İnceleme geçmişi</strong><span>{decisions.length} kayıt · {decisions.filter(item => item.decision === 'verified').length} onay · {decisions.filter(item => item.decision === 'not-card').length} ret</span></div>
          <div className="vision-actions"><label className="review-import-button">JSON içe aktar<input type="file" accept=".json,application/json" onChange={importReviewHistoryFile} /></label><button type="button" onClick={() => downloadReviewHistory('json')} disabled={!decisions.length}>JSON dışa aktar</button><button type="button" onClick={() => downloadReviewHistory('csv')} disabled={!decisions.length}>CSV dışa aktar</button></div>
        </div>
        {decisions.length > 0 ? <ol>{decisions.slice(-8).reverse().map((item, index) => <li key={item.id ?? `${item.frameKey}-${index}`}><span>{item.decision === 'verified' ? 'Onaylandı' : 'Kart değil'} · {item.fileName ?? item.frameKey} · {timestampLabel(item.timestampMs)} · {item.cardKey ?? item.suggestedCardKey ?? 'Kart belirtilmedi'}</span><small>{new Date(item.updatedAt).toLocaleString()}</small></li>)}</ol> : <p>Henüz insan inceleme kararı kaydedilmedi.</p>}
        <p>Geçmiş kayıtları silinmez veya üzerine yazılmaz. JSON tam kayıtları, CSV ise tablo analizini dışa aktarır.</p>
      </div>
      <TrainingDatasetPanel samples={samples} knownCardKeys={knownCardKeys} availableSources={availableSources} />
      {predictions.length > 0 && (
        <div className="slot-review">
          <strong>Dört kart yuvası · Bağımsız takip</strong>
          <p>El bölgesi soldan sağa dört eşit yuvaya ayrılır. Her yuva yalnızca önceki karedeki aynı yuvayla karşılaştırılır. Kart eşleşmeleri yalnızca aynı yuvaya ait etiketli görüntü örnekleriyle yapılır.</p>
          {slotCandidates.length ? (
            <ol>
              {slotCandidates.map((candidate, index) => {
                const slotRegion = splitHandRegionIntoSlots(regions.hand)[candidate.slotIndex]?.region;
                if (!slotRegion) return null;
                const slotSamples = samples.filter(sample => (!sample.regionType || sample.regionType === 'hand') && matchesHandSlotSample(sample, candidate.slotIndex, slotRegion));
                const matches = rankCardMatches(candidate.afterFeature, slotSamples, 3);
                return (
                  <li key={`${candidate.slotIndex}-${candidate.beforeFileName}-${candidate.afterFileName}-${index}`}>
                    <span>{candidate.slotIndex + 1}. yuva · {timestampLabel(candidate.fromTimestampMs)} → {timestampLabel(candidate.toTimestampMs)}</span>
                    <small>{candidate.beforeFileName} → {candidate.afterFileName} · RGB farkı: {(candidate.changeScore * 100).toFixed(1)}% · Belirsiz</small>
                    <small>{matches.length ? `Yuva içi görsel benzerlik: ${matches.map(match => `${cards.find(card => card.key === match.cardKey)?.name ?? match.cardKey} (${percent(match.similarity)})`).join(' / ')}` : 'Bu yuva için eşleşen etiketli örnek yok; kart tanımlanamadı.'}</small>
                  </li>
                );
              })}
            </ol>
          ) : <p>Bu karelerde dört yuvadan hiçbirinde eşik üstü değişim bulunmadı.</p>}
          <p className="slot-footnote">Yuva değişimi kartın kaybolduğunu veya oynandığını kanıtlamaz. Benzerlik puanı olasılık değildir. İnsan onayı olmadan ReplayEvent veya öğrenme verisi oluşturulmaz.</p>
        </div>
      )}
      {predictions.length > 0 && (
        <div className="temporal-review">
          <strong>Ardışık kare değişimleri · İnceleme önerileri</strong>
          <p>Kart eli görüntüsü ardışık kareler arasında belirgin değiştiğinde işaretlenir. Bu, kartın oynandığını veya hangi kartın kaybolduğunu kanıtlamaz. Kareler 10 saniye arayla çıkarıldığı için aradaki hamleler kaçabilir.</p>
          {temporalCandidates.length ? (
            <ol>
              {temporalCandidates.map((candidate, index) => (
                <li key={`${candidate.beforeFileName}-${candidate.afterFileName}-${index}`}>
                  <span>{timestampLabel(candidate.fromTimestampMs)} → {timestampLabel(candidate.toTimestampMs)}</span>
                  <small>{candidate.beforeFileName} → {candidate.afterFileName} · RGB görüntü farkı: {(candidate.changeScore * 100).toFixed(1)}%</small>
                </li>
              ))}
            </ol>
          ) : <p>Bu sayfadaki ardışık karelerde eşik üstü bir görüntü değişimi bulunmadı.</p>}
          <p className="temporal-footnote">Fark yüzdesi olasılık veya güven skoru değildir. Bu işaretler ReplayEvent oluşturmaz ve öğrenme metriklerine girmez.</p>
        </div>
      )}
      {predictions.length > 0 && (
        <div className="vision-review">
          <strong>İnsan incelemesi ve olay kaydı</strong>
          <p>Yalnızca eşleşen kartı gerçekten oynanmış olarak doğruladığında olaya ekle. Yanlış kartı listeden düzeltebilir veya kareyi kart değil diye reddedebilirsin.</p>
          <div className="review-context">
            <label>Kaynak video
              <select value={sourceId} onChange={event => setSourceId(event.target.value)}>
                {availableSources.map(source => <option key={source.id} value={source.id}>{source.title}</option>)}
              </select>
            </label>
            <label>Maç kimliği<input value={matchId} onChange={event => setMatchId(event.target.value)} placeholder="match-1" /></label>
            <label>Oyuncu
              <select value={player} onChange={event => setPlayer(event.target.value as 'blue' | 'red')}>
                <option value="blue">Mavi</option><option value="red">Kırmızı</option>
              </select>
            </label>
            <label>Oynama öncesi iksir
              <input type="number" min="0" max="10" step="0.5" value={elixirBefore} onChange={event => setElixirBefore(event.target.value)} placeholder="0–10" />
            </label>
          </div>
          {predictions.map(prediction => {
            const decision = latestReviewDecision(decisions, reviewKey(prediction));
            const selectedCard = selectedCards[prediction.fileName] ?? suggestedCardKey(prediction) ?? '';
            return (
              <article className="vision-review-item" key={prediction.fileName}>
                <div><b>{prediction.fileName}</b><span>{timestampLabel(prediction.timestampMs)} · {prediction.error ? 'Görüntü hatası' : [...(prediction.slotMatches ?? []).flatMap(slot => slot.matches.map(item => `${slot.slotIndex + 1}. yuva: ${cards.find(card => card.key === item.cardKey)?.name ?? item.cardKey} (${percent(item.similarity)})`)), ...prediction.matches.map(item => `Tam el: ${cards.find(card => card.key === item.cardKey)?.name ?? item.cardKey} (${percent(item.similarity)})`)].join(' / ') || 'Öneri yok'}</span></div>
                {prediction.liveState && <small>Canlı durum: {prediction.liveState.self.hand.filter(slot => slot.cardKey).length}/4 el kartı eşleşti · İksir: bilinmiyor · Kuleler: bilinmiyor · Arena birlikleri: henüz algılanmadı</small>}
                {decision ? <p className="review-status">{decision.decision === 'verified' ? `Doğrulandı: ${cards.find(card => card.key === decision.cardKey)?.name ?? decision.cardKey}` : 'Kart değil olarak reddedildi'}</p> : (
                  <>
                    <label>Doğru kartı seç / öneriyi düzelt
                      <select value={selectedCard} onChange={event => setSelectedCards(current => ({ ...current, [prediction.fileName]: event.target.value }))}>
                        {!selectedCard && <option value="" disabled>Etiket yok — kartı kendin seç</option>}
                        {(prediction.slotMatches ?? []).filter(slot => slot.matches.length).map(slot => <optgroup key={slot.slotIndex} label={`${slot.slotIndex + 1}. yuva önerileri`}>{slot.matches.map(match => <option key={`${slot.slotIndex}-${match.cardKey}`} value={match.cardKey}>{cards.find(card => card.key === match.cardKey)?.name ?? match.cardKey} ({percent(match.similarity)})</option>)}</optgroup>)}
                        {prediction.matches.length > 0 && <optgroup label="Eski tam el örnekleri">{prediction.matches.map(match => <option key={`whole-${match.cardKey}`} value={match.cardKey}>{cards.find(card => card.key === match.cardKey)?.name ?? match.cardKey} ({percent(match.similarity)})</option>)}</optgroup>}
                        <optgroup label="Kartı elle seç">{availableCards.map(card => <option key={`manual-${card.key}`} value={card.key}>{card.name}</option>)}</optgroup>
                      </select>
                    </label>
                    <div className="vision-actions">
                      <button type="button" onClick={() => confirmCard(prediction)} disabled={!selectedCard || !sourceId || !matchId.trim() || elixirBefore === '' || !Number.isFinite(Number(elixirBefore)) || Number(elixirBefore) < 0 || Number(elixirBefore) > 10}>Kartı doğrula ve olaya ekle</button>
                      <button type="button" className="vision-clear" onClick={() => rejectAsNotCard(prediction)}>Kart değil, reddet</button>
                    </div>
                  </>
                )}
              </article>
            );
          })}
          <p className="vision-review-footnote">Doğrulanan kayıtlar zaman damgası ve kart bilgisiyle insan onaylı replay olaylarına aktarılır. Reddedilen kareler ve onaylanmamış öneriler öğrenme metriklerine girmez.</p>
        </div>
      )}
    </div>
  );
}
