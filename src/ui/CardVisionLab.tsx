import { useMemo, useState } from 'react';
import { cards } from '../data/catalog';
import {
  DEFAULT_CARD_CROP, extractCardFeature, rankCardMatches,
  type CardVisualSample, type CropRegion
} from '../learning/vision';

type Frame = { fileName: string; timestampMs: number; dataUrl?: string; error?: string };
type Prediction = { fileName: string; timestampMs: number; matches: ReturnType<typeof rankCardMatches>; error?: string };
const STORAGE_KEY = 'clash-royale-ai.card-vision-samples.v1';

function loadSamples(): CardVisualSample[] {
  try {
    const value = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]');
    if (!Array.isArray(value)) return [];
    return value.filter((sample): sample is CardVisualSample =>
      sample && typeof sample.id === 'string' && typeof sample.cardKey === 'string' &&
      Array.isArray(sample.feature) && sample.feature.length === 192 &&
      sample.feature.every((part: unknown) => typeof part === 'number' && Number.isFinite(part)) &&
      sample.region && typeof sample.sourceFrame === 'string' && Number.isFinite(sample.timestampMs)
    );
  } catch { return []; }
}
function percent(value: number): string { return `${value}%`; }

export default function CardVisionLab({ frames, selectedFrame }: { frames: Frame[]; selectedFrame: Frame | null }) {
  const [samples, setSamples] = useState<CardVisualSample[]>(loadSamples);
  const [cardKey, setCardKey] = useState(cards.find(card => !card.special)?.key ?? 'knight');
  const [region, setRegion] = useState<CropRegion>(DEFAULT_CARD_CROP);
  const [predictions, setPredictions] = useState<Prediction[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const availableCards = useMemo(() => cards.filter(card => !card.special), []);

  function updateRegion(field: keyof CropRegion, value: string) {
    const numeric = Number(value);
    if (!Number.isFinite(numeric)) return;
    setRegion(current => ({ ...current, [field]: Math.max(0, Math.min(1, numeric / 100)) }));
  }

  async function saveLabelledSample() {
    if (!selectedFrame?.dataUrl) { setMessage('Önce galeriden bir kare seç.'); return; }
    setBusy(true);
    try {
      const feature = await extractCardFeature(selectedFrame.dataUrl, region);
      const sample: CardVisualSample = {
        id: `sample-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        cardKey, feature, region, sourceFrame: selectedFrame.fileName,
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
    if (!samples.length) { setMessage('Önce en az bir kart için etiketli örnek eklemelisin.'); return; }
    if (!usable.length) { setMessage('Analiz edilecek yüklenmiş kare yok.'); return; }
    setBusy(true);
    setPredictions([]);
    setMessage('Görüntüler karşılaştırılıyor...');
    try {
      const results: Prediction[] = [];
      for (const frame of usable) {
        try {
          const feature = await extractCardFeature(frame.dataUrl!, region);
          results.push({ fileName: frame.fileName, timestampMs: frame.timestampMs, matches: rankCardMatches(feature, samples, 3) });
        } catch (error) {
          results.push({ fileName: frame.fileName, timestampMs: frame.timestampMs, matches: [], error: String(error) });
        }
      }
      setPredictions(results);
      setMessage(`${results.length} kare analiz edildi. Sonuçlar örnek görüntülerle benzerlik sırasına göre listelendi.`);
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

  return (
    <div className="card-vision-lab">
      <div className="section-title">
        <div><h3>Kart görüntüsü tanıma · Deneysel</h3><p>Etiketlediğin kart kırpıntılarını referans alarak benzer kareleri bulur</p></div>
        <span className="pill">{samples.length} örnek</span>
      </div>
      <p className="vision-disclaimer">Bu sürüm önceden eğitilmiş bir yapay zekâ değildir. İlk olarak senin etiketlediğin görüntü örnekleriyle RGB benzerliği hesaplar; skor olasılık değildir. Aynı ekran düzeni ve aynı kırpma alanı kullanılmalıdır.</p>
      <div className="vision-controls">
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
      <div className="vision-actions">
        <button type="button" onClick={saveLabelledSample} disabled={busy || !selectedFrame?.dataUrl}>Seçili kareyi bu kart olarak etiketle</button>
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
        </div>
      )}
      {predictions.length > 0 && (
        <div className="vision-results">
          <strong>Görüntü eşleşmeleri</strong>
          {predictions.map(prediction => (
            <article key={prediction.fileName}>
              <span>{prediction.fileName} · {Math.floor(prediction.timestampMs / 60000)}:{String(Math.floor(prediction.timestampMs / 1000) % 60).padStart(2, '0')}</span>
              {prediction.error ? <p>{prediction.error}</p> : prediction.matches.length ? (
                <ol>{prediction.matches.map(match => (
                  <li key={match.cardKey}>
                    <b>{cards.find(card => card.key === match.cardKey)?.name ?? match.cardKey}</b>
                    <span>{percent(match.similarity)} benzerlik</span>
                  </li>
                ))}</ol>
              ) : <p>Uygun eşleşme bulunamadı.</p>}
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
