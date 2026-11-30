import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import { cards } from '../data/catalog';
import { replaySources } from '../learning/sources';
import { createReviewFrameKey, createVerifiedCardPlayEvent, hasDuplicateReplayEvent } from '../learning/review';
import type { ReplayEvent } from '../learning/types';
import { findHandChangeCandidates, type HandChangeCandidate } from '../learning/temporal-hand-tracking';
import { bestSlotMatch, findHandSlotChangeCandidates, matchesHandSlotSample, matchesWholeHandSample, sameCropRegion, splitHandRegionIntoSlots, type HandSlotChangeCandidate, type HandSlotFeature, type HandSlotIndex } from '../learning/hand-slots';
import { appendCardVisualSample } from '../learning/sample-storage';
import { buildCardImageDataset } from '../learning/image-dataset';
import { appendReviewDecision, importReviewHistory, latestReviewDecision, normalizeStoredReviewHistory, reviewHistoryToCsv, serializeReviewHistory, type ReviewDecision } from '../learning/review-history';
import {
  DEFAULT_VISION_REGIONS, VISION_REGION_LABELS, extractCardFeature, rankCardMatches,
  type CardVisualSample, type CropRegion, type VisionRegionType
} from '../learning/vision';

type Frame = { fileName: string; timestampMs: number; dataUrl?: string; error?: string };
type SlotPrediction = { slotIndex: HandSlotIndex; matches: ReturnType<typeof rankCardMatches> };
type Prediction = { fileName: string; timestampMs: number; matches: ReturnType<typeof rankCardMatches>; slotMatches?: SlotPrediction[]; feature?: number[]; error?: string };
const STORAGE_KEY = 'clash-royale-ai.card-vision-samples.v1';
const REGION_STORAGE_KEY = 'clash-royale-ai.card-vision-regions.v1';
const REVIEW_STORAGE_KEY = 'clash-royale-ai.card-vision-reviews.v1';

function loadSamples(): CardVisualSample[] {
  try {
    const value = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]');
    if (!Array.isArray(value)) return [];
    return value.filter((sample): sample is CardVisualSample =>
      sample && typeof sample.id === 'string' && typeof sample.cardKey === 'string' &&
      Array.isArray(sample.feature) && sample.feature.length === 192 &&
      sample.feature.every((part: unknown) => typeof part === 'number' && Number.isFinite(part)) &&
      sample.region && (sample.slotIndex === undefined || sample.slotIndex === 0 || sample.slotIndex === 1 || sample.slotIndex === 2 || sample.slotIndex === 3) && (sample.regionType === undefined || sample.regionType === 'hand' || sample.regionType === 'arena' || sample.regionType === 'towers') && typeof sample.sourceFrame === 'string' && Number.isFinite(sample.timestampMs)
    );
  } catch { return []; }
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
  frames, allFrames, frameSessionId, selectedFrame, existingEvents, onVerifiedEvent, analysisScopeKey, videoSessionKey
}: {
  frames: Frame[];
  allFrames: Array<{ fileName: string; timestampMs: number }>;
  frameSessionId: string;
  selectedFrame: Frame | null;
  existingEvents: ReplayEvent[];
  onVerifiedEvent: (event: ReplayEvent) => void;
  analysisScopeKey: string;
  videoSessionKey: string;
}) {
  const [samples, setSamples] = useState<CardVisualSample[]>(loadSamples);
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
  const [sourceId, setSourceId] = useState(replaySources[0]?.id ?? '');
  const [matchId, setMatchId] = useState('match-1');
  const [player, setPlayer] = useState<'blue' | 'red'>('blue');
  const [elixirBefore, setElixirBefore] = useState('');
  const [busy, setBusy] = useState(false);
  const [savingSample, setSavingSample] = useState(false);
  const [exportingDataset, setExportingDataset] = useState(false);
  const savingSampleRef = useRef(false);
  const [message, setMessage] = useState('');
  const analysisRunRef = useRef(0);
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

  function updateRegion(field: keyof CropRegion, value: string) {
    const numeric = Number(value);
    if (!Number.isFinite(numeric)) return;
    setRegions(current => {
      const next = { ...current, [activeRegion]: { ...current[activeRegion], [field]: Math.max(0, Math.min(1, numeric / 100)) } };
      localStorage.setItem(REGION_STORAGE_KEY, JSON.stringify(next));
      return next;
    });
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
  async function exportReviewedDataset() {
    if (!window.crReplay?.exportReviewedDataset) {
      setMessage('Veri seti dışa aktarma yalnızca masaüstü uygulamasında kullanılabilir.');
      return;
    }
    if (!frameSessionId || !/^[a-f0-9]{64}$/i.test(videoSessionKey)) {
      setMessage('Bu oturumun yerel video kimliği doğrulanamadı. Videoyu yeniden çıkar.');
      return;
    }
    setExportingDataset(true);
    try {
      const currentVideoDecisions = decisions.filter(decision => {
        if (!decision.sourceId || !decision.matchId || !decision.player || !decision.fileName) return false;
        const key = createReviewFrameKey({
          videoId: videoSessionKey, sourceId: decision.sourceId, matchId: decision.matchId,
          player: decision.player, timestampMs: decision.timestampMs, fileName: decision.fileName
        });
        return decision.frameKey === key && latestReviewDecision(decisions, key) === decision;
      });
      const frameIdentity = (fileName: string, timestampMs: number) => fileName + '::' + timestampMs;
      const duplicateFrames = new Set<string>();
      const decisionByFrame = new Map<string, ReviewDecision>();
      for (const decision of currentVideoDecisions) {
        const key = frameIdentity(decision.fileName!, decision.timestampMs);
        if (decisionByFrame.has(key)) duplicateFrames.add(key);
        else decisionByFrame.set(key, decision);
      }
      for (const key of duplicateFrames) decisionByFrame.delete(key);
      const eligibleDecisions = currentVideoDecisions.filter(decision =>
        !duplicateFrames.has(frameIdentity(decision.fileName!, decision.timestampMs))
      );
      const approvedEvents = existingEvents.filter(event =>
        event.annotation === 'human-verified' && eligibleDecisions.some(decision =>
          decision.decision === 'verified' && decision.eventId === event.id &&
          decision.cardKey === event.cardKey && decision.sourceId === event.sourceId &&
          decision.matchId === event.matchId && decision.player === event.player &&
          decision.timestampMs === event.timestampMs
        )
      );
      const framesForDataset = allFrames.map(frame => {
        const decision = decisionByFrame.get(frameIdentity(frame.fileName, frame.timestampMs));
        return {
          id: videoSessionKey + ':' + frame.fileName,
          sourceId: decision?.sourceId ?? sourceId,
          matchId: decision?.matchId ?? matchId.trim(),
          player: decision?.player ?? player,
          videoId: replaySources.find(source => source.id === (decision?.sourceId ?? sourceId))?.videoId ?? '',
          sourceVideoSha256: videoSessionKey,
          timestampMs: frame.timestampMs,
          imagePath: frame.fileName
        };
      });
      const dataset = buildCardImageDataset(replaySources, approvedEvents, framesForDataset);
      if (!dataset.examples.length) {
        setMessage('Bu videoda dışa aktarılabilecek güncel insan onaylı kart görüntüsü bulunamadı.');
        return;
      }
      const result = await window.crReplay.exportReviewedDataset({
        sessionId: frameSessionId, videoId: videoSessionKey,
        examples: dataset.examples.map(example => ({
          frameId: example.id, fileName: example.imagePath, timestampMs: example.timestampMs,
          sourceId: example.sourceId, matchId: example.matchId, player: example.player,
          videoId: example.videoId, cardKey: example.cardKey, eventId: example.eventId,
          ...(example.elixirBefore === undefined ? {} : { elixirBefore: example.elixirBefore })
        })),
        excluded: dataset.excluded
      });
      if (result.cancelled) setMessage('Veri seti dışa aktarma iptal edildi.');
      else if (result.error) setMessage(result.error);
      else if (result.outputDirectory) {
        const classes = Object.entries(result.classCounts ?? {}).map(([key, count]) => key + ': ' + count).join(', ');
        setMessage((result.exportedCount ?? 0) + ' insan onaylı görüntü dışa aktarıldı. Sınıflar: ' + classes + '. Klasör: ' + result.outputDirectory);
      }
    } catch (error) {
      setMessage('Veri seti dışa aktarılamadı: ' + String(error).slice(0, 180));
    } finally {
      setExportingDataset(false);
    }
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
      const sample: CardVisualSample = {
        id: `sample-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        cardKey, feature, region: sampleRegion, regionType: 'hand', slotIndex: labelledSlot, sourceFrame: selectedFrame.fileName,
        timestampMs: selectedFrame.timestampMs, createdAt: new Date().toISOString()
      };
      // Read the latest persisted list after async extraction; never append to a stale render snapshot.
      const next = appendCardVisualSample(loadSamples(), sample);
      setSamples(next);
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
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
        results.push({
          fileName: frame.fileName, timestampMs: frame.timestampMs, feature,
          matches: feature ? rankCardMatches(feature, handSamples, 3) : [],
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
  function deleteSample(id: string) {
    const next = samples.filter(sample => sample.id !== id);
    setSamples(next);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    setMessage('Etiketli örnek silindi.');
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
      <div className="vision-actions">
        <button type="button" onClick={saveLabelledSample} disabled={busy || savingSample || !selectedFrame?.dataUrl || activeRegion !== 'hand'}>Seçili kareyi bu kart olarak etiketle</button>
        <button type="button" onClick={analyzeFrames} disabled={busy || savingSample || !frames.some(frame => frame.dataUrl)}>Yüklü kareleri karşılaştır</button>
        <button type="button" onClick={exportReviewedDataset} disabled={exportingDataset || busy || !frameSessionId || !allFrames.length}>{exportingDataset ? 'Veri seti hazırlanıyor...' : 'Onaylı görüntü veri setini dışa aktar'}</button>
      </div>
      {message && <p className="vision-message">{message}</p>}
      {samples.length > 0 && (
        <div className="vision-samples">
          <strong>Etiketli örnekler</strong>
          <div>{availableCards.filter(card => samples.some(sample => sample.cardKey === card.key)).map(card => (
            <span key={card.key}>{card.name}: {samples.filter(sample => sample.cardKey === card.key).length}</span>
          ))}</div>
          <button type="button" className="vision-clear" onClick={() => { setSamples([]); localStorage.removeItem(STORAGE_KEY); setPredictions([]); setMessage('Tüm görsel örnekler silindi.'); }} disabled={savingSample}>Örnekleri temizle</button>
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
                {replaySources.map(source => <option key={source.id} value={source.id}>{source.title}</option>)}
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
