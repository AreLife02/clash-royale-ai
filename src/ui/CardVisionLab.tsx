import { useMemo, useState, type ChangeEvent } from 'react';
import { cards } from '../data/catalog';
import { replaySources } from '../learning/sources';
import { createVerifiedCardPlayEvent, hasDuplicateReplayEvent } from '../learning/review';
import { appendHandObservation, createHandObservation, normalizeHandObservations, type HandObservation } from '../learning/hand-observations';
import type { ReplayEvent } from '../learning/types';
import { appendReviewDecision, importReviewHistory, latestReviewDecision, normalizeStoredReviewHistory, reviewHistoryToCsv, serializeReviewHistory, type ReviewDecision } from '../learning/review-history';
import {
  DEFAULT_VISION_REGIONS, VISION_REGION_LABELS, extractCardFeature, rankCardMatches,
  type CardVisualSample, type CropRegion, type VisionRegionType
} from '../learning/vision';

type Frame = { fileName: string; timestampMs: number; dataUrl?: string; error?: string };
type Prediction = { fileName: string; timestampMs: number; matches: ReturnType<typeof rankCardMatches>; error?: string };
const STORAGE_KEY = 'clash-royale-ai.card-vision-samples.v1';
const REGION_STORAGE_KEY = 'clash-royale-ai.card-vision-regions.v1';
const HAND_OBSERVATIONS_STORAGE_KEY = 'clash-royale-ai.hand-observations.v1';
const REVIEW_STORAGE_KEY = 'clash-royale-ai.card-vision-reviews.v1';

function loadSamples(): CardVisualSample[] {
  try {
    const value = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]');
    if (!Array.isArray(value)) return [];
    return value.filter((sample): sample is CardVisualSample =>
      sample && typeof sample.id === 'string' && typeof sample.cardKey === 'string' &&
      Array.isArray(sample.feature) && sample.feature.length === 192 &&
      sample.feature.every((part: unknown) => typeof part === 'number' && Number.isFinite(part)) &&
      sample.region && (sample.regionType === undefined || sample.regionType === 'hand' || sample.regionType === 'arena' || sample.regionType === 'towers') && typeof sample.sourceFrame === 'string' && Number.isFinite(sample.timestampMs)
    );
  } catch { return []; }
}
function loadHandObservations(): HandObservation[] {
  try { return normalizeHandObservations(JSON.parse(localStorage.getItem(HAND_OBSERVATIONS_STORAGE_KEY) ?? '[]')); }
  catch { return []; }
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
  frames, selectedFrame, existingEvents, onVerifiedEvent
}: {
  frames: Frame[];
  selectedFrame: Frame | null;
  existingEvents: ReplayEvent[];
  onVerifiedEvent: (event: ReplayEvent) => void;
}) {
  const [samples, setSamples] = useState<CardVisualSample[]>(loadSamples);
  const [handObservations, setHandObservations] = useState<HandObservation[]>(loadHandObservations);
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
  const [selectedCards, setSelectedCards] = useState<Record<string, string>>({});
  const [decisions, setDecisions] = useState<ReviewDecision[]>(loadReviewDecisions);
  const [sourceId, setSourceId] = useState(replaySources[0]?.id ?? '');
  const [matchId, setMatchId] = useState('match-1');
  const [player, setPlayer] = useState<'blue' | 'red'>('blue');
  const [elixirBefore, setElixirBefore] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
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
  async function saveLabelledSample() {
    if (!selectedFrame?.dataUrl) { setMessage('Önce galeriden bir kare seç.'); return; }
    setBusy(true);
    try {
      if (activeRegion !== 'hand') { setMessage('Kart örnekleri yalnızca Kart eli bölgesinden etiketlenir. Arena ve Kuleler alanları ayrı gözlem bölgeleri olarak ayarlanır.'); return; }
      const feature = await extractCardFeature(selectedFrame.dataUrl, region);
      const sample: CardVisualSample = {
        id: `sample-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        cardKey, feature, region, regionType: activeRegion, sourceFrame: selectedFrame.fileName,
        timestampMs: selectedFrame.timestampMs, createdAt: new Date().toISOString()
      };
      const next = [...samples, sample].slice(-300);
      setSamples(next);
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      setMessage(`${cards.find(card => card.key === cardKey)?.name ?? cardKey} için etiketli görüntü örneği kaydedildi.`);
    } catch (error) {
      setMessage(`Örnek kaydedilemedi: ${String(error)}`);
    } finally { setBusy(false); }
  }
  async function analyzeFrames() {
    const usable = frames.filter(frame => frame.dataUrl);
    const handSamples = samples.filter(sample => !sample.regionType || sample.regionType === 'hand');
    if (!handSamples.length) { setMessage('Kart eli bölgesi için önce en az bir etiketli kart örneği eklemelisin.'); return; }
    if (!usable.length) { setMessage('Analiz edilecek yüklenmiş kare yok.'); return; }
    setBusy(true);
    setPredictions([]);
    setMessage('Görüntüler karşılaştırılıyor...');
    try {
      const results: Prediction[] = [];
      for (const frame of usable) {
        try {
          const feature = await extractCardFeature(frame.dataUrl!, regions.hand);
          results.push({ fileName: frame.fileName, timestampMs: frame.timestampMs, matches: rankCardMatches(feature, handSamples, 3) });
        } catch (error) {
          results.push({ fileName: frame.fileName, timestampMs: frame.timestampMs, matches: [], error: String(error) });
        }
      }
      setPredictions(results);
      setMessage(`${results.length} kare analiz edildi. Hiçbir öneri insan onayı olmadan eğitim verisine aktarılmaz.`);
    } catch (error) {
      setMessage(`Analiz başarısız: ${String(error)}`);
    } finally { setBusy(false); }
  }
  function deleteSample(id: string) {
    const next = samples.filter(sample => sample.id !== id);
    setSamples(next);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    setMessage('Etiketli örnek silindi.');
  }
  function reviewKey(prediction: Prediction): string { return JSON.stringify([sourceId, matchId.trim(), player, prediction.timestampMs, prediction.fileName]); }
  function rejectAsNotCard(prediction: Prediction) {
    saveDecision({ id: `review-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`, frameKey: reviewKey(prediction), timestampMs: prediction.timestampMs, decision: 'not-card', sourceId, matchId: matchId.trim(), player, fileName: prediction.fileName, suggestedCardKey: selectedCards[prediction.fileName] ?? prediction.matches[0]?.cardKey, updatedAt: new Date().toISOString() });
    setMessage(`${timestampLabel(prediction.timestampMs)} karesi kart olayı olarak reddedildi; replay ve eğitim verisine eklenmedi.`);
  }
  function confirmHandPresence(prediction: Prediction) {
    try {
      const observation = createHandObservation({ sourceId, matchId, timestampMs: prediction.timestampMs, player, cardKey: selectedCards[prediction.fileName] ?? prediction.matches[0]?.cardKey ?? '', fileName: prediction.fileName, observedAt: new Date().toISOString() });
      const next = appendHandObservation(handObservations, observation);
      if (next.length === handObservations.length) { setMessage('Bu kartın elde bulunduğu gözlemi zaten kayıtlı.'); return; }
      setHandObservations(next);
      localStorage.setItem(HAND_OBSERVATIONS_STORAGE_KEY, JSON.stringify(next));
      setMessage(String(timestampLabel(prediction.timestampMs)) + ': kartın elde olduğu kaydedildi. Bu kayıt oynanmış kart olayı değildir ve öğrenme olaylarına eklenmedi.');
    } catch (error) { setMessage(String(error)); }
  }
  function confirmCard(prediction: Prediction) {
    try {
      const event = createVerifiedCardPlayEvent({
        sourceId, matchId, timestampMs: prediction.timestampMs, player,
        cardKey: selectedCards[prediction.fileName] ?? prediction.matches[0]?.cardKey ?? availableCards[0]?.key ?? '',
        elixirBefore: Number(elixirBefore)
      });
      if (hasDuplicateReplayEvent(existingEvents, event)) {
        setMessage('Bu video zamanı, maç, oyuncu ve kart için aynı olay zaten kayıtlı.');
        return;
      }
      onVerifiedEvent(event);
      saveDecision({ id: `review-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`, frameKey: reviewKey(prediction), timestampMs: prediction.timestampMs, decision: 'verified', sourceId, matchId: matchId.trim(), player, fileName: prediction.fileName, cardKey: event.cardKey, suggestedCardKey: prediction.matches[0]?.cardKey, eventId: event.id, elixirBefore: event.elixirBefore, updatedAt: new Date().toISOString() });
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
        <button type="button" onClick={saveLabelledSample} disabled={busy || !selectedFrame?.dataUrl || activeRegion !== 'hand'}>Seçili kareyi bu kart olarak etiketle</button>
        <button type="button" onClick={analyzeFrames} disabled={busy || !frames.some(frame => frame.dataUrl)}>Yüklü kareleri karşılaştır</button>
      </div>
      {message && <p className="vision-message">{message}</p>}
      {samples.length > 0 && (
        <div className="vision-samples">
          <strong>Etiketli örnekler</strong>
          <div>{availableCards.filter(card => samples.some(sample => sample.cardKey === card.key)).map(card => (
            <span key={card.key}>{card.name}: {samples.filter(sample => sample.cardKey === card.key).length}</span>
          ))}</div>
          <button type="button" className="vision-clear" onClick={() => { setSamples([]); localStorage.removeItem(STORAGE_KEY); setPredictions([]); setMessage('Tüm görsel örnekler silindi.'); }}>Örnekleri temizle</button>
          <div className="vision-sample-list">{samples.map(sample => (
            <div key={sample.id}><span>{cards.find(card => card.key === sample.cardKey)?.name ?? sample.cardKey} · {timestampLabel(sample.timestampMs)} · {VISION_REGION_LABELS[sample.regionType ?? 'hand']}</span><button type="button" onClick={() => deleteSample(sample.id)}>Sil</button></div>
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
      {handObservations.length > 0 && (
        <div className="hand-observation-panel">
          <strong>Elde görüldüğü doğrulanan kartlar · {handObservations.length}</strong>
          <p>Bu kayıtlar kartın belirtilen karede elde göründüğünü belirtir; kartın oynandığını göstermez.</p>
          <ul>{handObservations.slice(-6).reverse().map(item => (
            <li key={item.id}>{cards.find(card => card.key === item.cardKey)?.name ?? item.cardKey} · {item.player === 'blue' ? 'Mavi' : 'Kırmızı'} · {timestampLabel(item.timestampMs)} · {item.fileName}</li>
          ))}</ul>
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
            const selectedCard = selectedCards[prediction.fileName] ?? prediction.matches[0]?.cardKey ?? availableCards[0]?.key ?? '';
            return (
              <article className="vision-review-item" key={prediction.fileName}>
                <div><b>{prediction.fileName}</b><span>{timestampLabel(prediction.timestampMs)} · {prediction.error ? 'Görüntü hatası' : prediction.matches.length ? prediction.matches.map(item => `${cards.find(card => card.key === item.cardKey)?.name ?? item.cardKey} (${percent(item.similarity)})`).join(' / ') : 'Öneri yok'}</span></div>
                {decision ? <p className="review-status">{decision.decision === 'verified' ? `Doğrulandı: ${cards.find(card => card.key === decision.cardKey)?.name ?? decision.cardKey}` : 'Kart değil olarak reddedildi'}</p> : (
                  <>
                    <label>Doğru kartı seç / öneriyi düzelt
                      <select value={selectedCard} onChange={event => setSelectedCards(current => ({ ...current, [prediction.fileName]: event.target.value }))}>
                        {availableCards.map(card => <option key={card.key} value={card.key}>{card.name}</option>)}
                      </select>
                    </label>
                    <div className="vision-actions">
                      <button type="button" onClick={() => confirmHandPresence(prediction)} disabled={!sourceId || !matchId.trim()}>Elde olduğunu doğrula (olay değil)</button>
                      <button type="button" onClick={() => confirmCard(prediction)} disabled={!sourceId || !matchId.trim() || elixirBefore === '' || !Number.isFinite(Number(elixirBefore)) || Number(elixirBefore) < 0 || Number(elixirBefore) > 10}>Kartı doğrula ve olaya ekle</button>
                      <button type="button" className="vision-clear" onClick={() => rejectAsNotCard(prediction)}>Kart değil, reddet</button>
                    </div>
                  </>
                )}
              </article>
            );
          })}
          <p className="vision-review-footnote">Elde olduğunu doğrulamak yalnızca kartın o karede elde göründüğünü kaydeder. Oynandığını doğrulamak ayrı bir insan onayı ister ve replay olayı oluşturur. Elde gözlemleri olay ve öğrenme metriği değildir.</p>
        </div>
      )}
    </div>
  );
}
