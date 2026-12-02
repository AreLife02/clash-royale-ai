import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { cards, cardsByKey } from '../data/catalog';
import { bytesToBase64 } from '../learning/base64';
import { buildDatasetRecords } from '../learning/dataset-build';
import { mergeDatasetRecords, buildDatasetPackage } from '../learning/dataset-package';
import { datasetStore, loadStoredDataset } from '../learning/dataset-store';
import { assessDatasetQuality, splitDatasetByVideo } from '../learning/dataset-quality';
import type { DatasetExclusion, DatasetImageRecord } from '../learning/dataset-schema';
import type { CardVisualSample } from '../learning/vision';
import { encodeJpegCrop } from './jpeg-crop';
import { replaySources } from '../learning/sources';
import { buildDatasetVideoMetadata } from '../learning/dataset-metadata';
import type { ReplaySource } from '../learning/types';
import { assessDatasetCoverage, DEFAULT_CARD_TARGET, type CardCoverageTarget } from '../learning/coverage-manager';

function cardName(key: string): string {
  return cardsByKey.get(key)?.name ?? key;
}

function dateStamp(): string {
  return new Date().toISOString().slice(0, 10);
}
const COVERAGE_TARGETS_KEY = 'clash-royale-ai.dataset-coverage-targets.v1';
function loadCoverageTargets(): Record<string, Partial<CardCoverageTarget>> {
  try {
    const value = JSON.parse(localStorage.getItem(COVERAGE_TARGETS_KEY) ?? '{}');
    return value && typeof value === 'object' ? value : {};
  } catch { return {}; }
}

/** UI guard kept pure so the delayed-store-loading behavior can be regression-tested. */
export function datasetActionsEnabled(storeLoaded: boolean, busy: boolean): boolean {
  return storeLoaded && !busy;
}

export type { StoredDatasetLoadResult } from '../learning/dataset-store';
export { loadStoredDataset } from '../learning/dataset-store';

async function persistDataset(records: DatasetImageRecord[], images: Map<string, Uint8Array>, sources: readonly ReplaySource[] = replaySources): Promise<string | null> {
  if (!window.crDataset) return 'Veri seti yalnızca masaüstü uygulamasında saklanabilir.';
  if (!records.length) return null;
  const { zip } = await buildDatasetPackage(records, images, new Date().toISOString(), buildDatasetVideoMetadata(records, sources));
  const result = await window.crDataset.writeStore(bytesToBase64(zip));
  return result.error ?? null;
}

/** Commits the in-memory dataset only after the complete package is durable. */
export async function persistDatasetBeforeReplace(
  records: DatasetImageRecord[],
  images: Map<string, Uint8Array>,
  persist: (records: DatasetImageRecord[], images: Map<string, Uint8Array>) => Promise<string | null>,
  replace: (records: DatasetImageRecord[], images: Map<string, Uint8Array>) => void
): Promise<string | null> {
  const persistError = await persist(records, images);
  if (persistError) return persistError;
  replace(records, images);
  return null;
}

/**
 * Real image dataset workflow: builds JPEG examples only from human-labelled hand
 * slots that carry full video/frame provenance, reports data quality, and exports
 * or imports a verified ZIP package. It never fabricates accuracy figures.
 */
export default function TrainingDatasetPanel({
  samples,
  knownCardKeys,
  availableSources = replaySources
}: {
  samples: CardVisualSample[];
  knownCardKeys: ReadonlySet<string>;
  availableSources?: ReplaySource[];
}) {
  const dataset = useSyncExternalStore(datasetStore.subscribe, datasetStore.getSnapshot, datasetStore.getSnapshot);
  const { records, images } = dataset;
  const [excluded, setExcluded] = useState<DatasetExclusion[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [coverageTargets, setCoverageTargets] = useState<Record<string, Partial<CardCoverageTarget>>>(loadCoverageTargets);
  const [coverageTargetDrafts, setCoverageTargetDrafts] = useState<Record<string, string>>({});
  const [training, setTraining] = useState(false);
  const storeLoaded = dataset.loaded;

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const loaded = await datasetStore.load(window.crDataset?.readStore);
        if (cancelled) return;
        if (loaded.error) { setMessage(loaded.error); return; }
        if (loaded.message) setMessage(loaded.message);
      } catch (error) {
        if (!cancelled) setMessage(`Kayıtlı veri seti yüklenemedi: ${String(error)}`);
      } finally {
      }
    })();
    return () => { cancelled = true; };
  }, []);

  const quality = useMemo(() => assessDatasetQuality(records, excluded), [records, excluded]);
  const coverage = useMemo(() => assessDatasetCoverage(records, cards, availableSources, { targets: coverageTargets }), [records, availableSources, coverageTargets]);
  const split = useMemo(() => splitDatasetByVideo(records), [records]);

  function updateCardTarget(cardKey: string, value: string) {
    setCoverageTargetDrafts(previous => ({ ...previous, [cardKey]: value }));
    if (!value.trim()) return;
    const numeric = Number(value);
    if (!Number.isFinite(numeric)) return;
    const images = Math.max(1, Math.min(10000, Math.round(numeric)));
    setCoverageTargets(previous => {
      const next = { ...previous, [cardKey]: { ...(previous[cardKey] ?? {}), images } };
      localStorage.setItem(COVERAGE_TARGETS_KEY, JSON.stringify(next));
      return next;
    });
  }
  function finishCardTargetEdit(cardKey: string, currentValue: number) {
    const draft = coverageTargetDrafts[cardKey];
    if (draft === undefined) return;
    if (!draft.trim() || !Number.isFinite(Number(draft))) {
      setCoverageTargetDrafts(previous => ({ ...previous, [cardKey]: String(currentValue) }));
    }
  }

  async function buildFromSamples() {
    if (!storeLoaded) { setMessage('Kayıtlı veri seti yüklenmeden işlem başlatılamaz.'); return; }
    if (!window.crReplay || !window.crDataset) {
      setMessage('Veri seti oluşturma yalnızca masaüstü uygulamasında kullanılabilir.');
      return;
    }
    setBusy(true);
    setMessage('İnsan etiketli yuvalar gerçek karelerden kırpılıyor...');
    try {
      await datasetStore.enqueue(async () => {
        const current = datasetStore.getSnapshot();
        const built = await buildDatasetRecords(samples, {
          readFrame: (sessionId, fileName) => window.crReplay!.getFrame(sessionId, fileName),
          hashFrame: (sessionId, fileName) => window.crDataset!.hashFrame(sessionId, fileName),
          encodeCrop: encodeJpegCrop
        }, { knownCardKeys });
        const merged = mergeDatasetRecords(current.records, built.records);
        if (merged.errors.length) {
          setMessage(`Veri seti birleştirilmedi: ${merged.errors.join(' ')}`);
          return;
        }
        const nextImages = new Map(current.images);
        for (const record of merged.records) {
          const bytes = current.images.get(record.id) ?? built.images.get(record.id);
          if (bytes) nextImages.set(record.id, bytes);
        }
        const persistError = await persistDatasetBeforeReplace(
          merged.records,
          nextImages,
          (nextRecords, nextImages) => persistDataset(nextRecords, nextImages, availableSources),
          (nextRecords, nextImages) => datasetStore.replace(nextRecords, nextImages)
        );
        if (!persistError) setExcluded(built.excluded);
        setMessage(persistError
          ? `Yeni görüntü kayıtları oluşturuldu ancak kaydedilemedi; mevcut veri seti korundu. Cihaza kaydedilemedi: ${persistError}`
          : `${merged.added} yeni görüntü kaydı eklendi, ${merged.replaced} düzeltilmiş kırpma güncellendi, ${merged.skipped} tekrar atlandı, ${built.excluded.length} örnek hariç tutuldu.`);
      });
    } catch (error) {
      setMessage(`Veri seti oluşturulamadı: ${String(error)}`);
    } finally {
      setBusy(false);
    }
  }

  async function exportPackage() {
    if (!storeLoaded) { setMessage('Kayıtlı veri seti yüklenmeden işlem başlatılamaz.'); return; }
    if (!window.crDataset) { setMessage('Dışa aktarma yalnızca masaüstü uygulamasında kullanılabilir.'); return; }
    if (!records.length) { setMessage('Dışa aktarılacak doğrulanmış görüntü kaydı yok.'); return; }
    setBusy(true);
    try {
      const { zip, manifest } = await buildDatasetPackage(records, images, new Date().toISOString(), buildDatasetVideoMetadata(records, availableSources));
      const result = await window.crDataset.savePackage(`clash-royale-dataset-${dateStamp()}.zip`, bytesToBase64(zip));
      if (result.cancelled) setMessage('Dışa aktarma iptal edildi.');
      else if (result.error) setMessage(`Dışa aktarma başarısız: ${result.error}`);
      else setMessage(`${records.length} görüntü, ${manifest.videoMetadata.length} video metadata kaydı ve manifest kaydedildi: ${result.path}`);
    } catch (error) {
      setMessage(`Dışa aktarma başarısız: ${String(error)}`);
    } finally {
      setBusy(false);
    }
  }

  async function importPackage() {
    if (!storeLoaded) { setMessage('Kayıtlı veri seti yüklenmeden işlem başlatılamaz.'); return; }
    if (!window.crDataset) { setMessage('İçe aktarma yalnızca masaüstü uygulamasında kullanılabilir.'); return; }
    setBusy(true);
    try {
      const result = await datasetStore.importPackage(window.crDataset.openPackage, async (nextRecords, nextImages) => persistDataset(nextRecords, nextImages, availableSources));
      setMessage(result.error ?? result.message ?? '');
    } catch (error) {
      setMessage(`İçe aktarma başarısız: ${String(error)}`);
    } finally {
      setBusy(false);
    }
  }

  async function startTraining() {
    if (!window.crTraining) { setMessage('Model eğitimi yalnızca masaüstü uygulamasında kullanılabilir.'); return; }
    setTraining(true); setMessage('Python baseline eğitim süreci başlatılıyor; gerçek veri yeterliliği kontrol ediliyor...');
    try {
      const result = await window.crTraining.start();
      setMessage(result.error ?? `Eğitim sonucu: ${result.status}${result.reportPath ? ` · Rapor: ${result.reportPath}` : ''}`);
    } catch (error) { setMessage(`Model eğitimi başlatılamadı: ${String(error)}`); }
    finally { setTraining(false); }
  }

  const sampleCount = samples.length;
  const actionsEnabled = datasetActionsEnabled(storeLoaded, busy);

  return (
    <div className="training-dataset">
      <div className="section-title">
        <div>
          <h3>Eğitim veri seti · Gerçek görüntüler</h3>
          <p>İnsan doğrulamalı kart eli yuvalarından JPEG örnekleri oluşturur, doğrular ve ZIP olarak dışa/içe aktarır.</p>
        </div>
        <span className="pill">{records.length} görüntü</span>
      </div>
      <p className="vision-disclaimer">
        Yalnızca video SHA-256 kimliği, kare oturumu, zaman damgası, kart yuvası ve kırpma bilgisi tam olan etiketli yuvalar veri setine girer.
        Eski (köken bilgisi olmayan) örnekler hariç tutulur. Kartın elde görünmesi kart oynandığı anlamına gelmez; bu set eğitim görüntüsüdür, hamle kaydı değildir.
      </p>
      <div className="vision-actions">
        <button type="button" onClick={buildFromSamples} disabled={!actionsEnabled || !sampleCount}>Gerçek görüntü veri setini oluştur</button>
        <button type="button" onClick={exportPackage} disabled={!actionsEnabled || !records.length}>ZIP dışa aktar</button>
        <button type="button" onClick={() => void importPackage()} disabled={!actionsEnabled}>ZIP içe aktar</button>
        <button type="button" onClick={() => void startTraining()} disabled={!actionsEnabled || training}>{training ? 'Baseline eğitiliyor...' : 'Python baseline eğitimi başlat'}</button>
      </div>
      {message && <p className="vision-message">{message}</p>}
      {!storeLoaded && <p className="vision-region-hint">Kayıtlı veri seti kontrol ediliyor; veri işlemleri bu sırada kilitli...</p>}
      {records.length > 0 && (
        <>
          <div className="replay-stats">
            <div><strong>{quality.totalRecords}</strong><span>Geçerli görüntü</span></div>
            <div><strong>{quality.cardCount}</strong><span>Kart sınıfı</span></div>
            <div><strong>{quality.videoCount}</strong><span>Video</span></div>
            <div><strong>{quality.matchCount}</strong><span>Maç</span></div>
          </div>
          <div className="dataset-quality">
            <strong>Veri kalitesi</strong>
            <ul>
              {quality.perCard.slice(0, 8).map(card => (
                <li key={card.cardKey}>{cardName(card.cardKey)}: {card.count} görüntü · {card.videoCount} video · {card.matchCount} maç</li>
              ))}
              {quality.perCard.length > 8 && <li>... {quality.perCard.length - 8} kart daha</li>}
              <li>Kart dengesizliği: {quality.imbalance.minCount}–{quality.imbalance.maxCount} ({quality.imbalance.ratio}x)</li>
              {quality.dominantVideo && <li>En yoğun video payı: %{Math.round(quality.dominantVideo.share * 100)}</li>}
              {quality.duplicateImages.length > 0 && <li>Aynı görüntü içeriği: {quality.duplicateImages.length} grup</li>}
              {Object.entries(quality.excludedByReason).map(([reason, count]) => <li key={reason}>Hariç tutulan ({reason}): {count}</li>)}
            </ul>
            {quality.warnings.map((warning, index) => <p key={index} className="dataset-warning">{warning}</p>)}
            {quality.blockers.map((blocker, index) => <p key={index} className="dataset-blocker">{blocker}</p>)}
            <p className="vision-region-hint">
              Video bazlı bölme: {split.trainVideos.length} eğitim / {split.validationVideos.length} validation / {split.testVideos.length} test videosu.
              {split.leakage.length ? ` Sızıntı: ${split.leakage.length}` : ' Aynı videodan gelen kareler tek bölümde kalır.'}
            </p>
            <p className="vision-region-hint">
              Bölüm kayıtları: {split.train.length} eğitim / {split.validation.length} validation / {split.test.length} test.
              {split.blockers.length ? ` ${split.blockers.join(' ')}` : ' Pilot ayrım hazır.'}
            </p>
          </div>
        </>
      )}
      <div className="dataset-coverage">
        <div className="section-title">
          <div>
            <h3>Dataset Coverage &amp; Quality Manager</h3>
            <p>Katalogdaki {coverage.totalCards} kart sınıfını takip eder; yalnızca insan doğrulamalı JPEG kayıtları eğitim kapsamına alınır.</p>
          </div>
          <span className={coverage.ready ? 'pill coverage-ready' : 'pill coverage-incomplete'}>{coverage.sufficientCards}/{coverage.totalCards} yeterli</span>
        </div>
        <div className="replay-stats">
          <div><strong>{coverage.approvedSamples}</strong><span>Onaylı örnek</span></div>
          <div><strong>{coverage.diversity.videos}</strong><span>Farklı video</span></div>
          <div><strong>{coverage.diversity.matches}</strong><span>Farklı maç</span></div>
          <div><strong>{coverage.diversity.players}</strong><span>Oyuncu kaynağı</span></div>
          <div><strong>{coverage.diversity.decks}</strong><span>Deste/arketip</span></div>
        </div>
        <p className={coverage.ready ? 'dataset-ready' : 'dataset-blocker'}>
          {coverage.ready ? 'Dataset hedefleri ve temel çeşitlilik koşulları karşılandı; eğitim öncesi held-out kalite kontrolü yine gereklidir.' : `Eğitime hazır değil: ${coverage.blockers.join(' ')}`}
        </p>
        {coverage.priorityCards.length > 0 && <div className="dataset-priority">
          <strong>Öncelikli veri toplama ihtiyaçları</strong>
          <ul>{coverage.priorityCards.map(row => <li key={row.cardKey}>{row.name}: {row.totalImages}/{row.images} görüntü · {row.videoCount}/{row.videos} video · {row.matchCount}/{row.matches} maç · eksik {row.missingImages}</li>)}</ul>
        </div>}
        <details className="coverage-table-details">
          <summary>Tüm kart kapsamını ve hedeflerini göster ({coverage.totalCards})</summary>
          <div className="coverage-table" role="table" aria-label="Kart veri kapsamı">
            {coverage.cards.map(row => <div className={`coverage-row ${row.status}`} key={row.cardKey} role="row">
              <span role="cell"><strong>{row.name}</strong><small>{row.cardKey}</small></span>
              <span role="cell">{row.totalImages}/{row.images} görüntü</span>
              <span role="cell">{row.approvedSamples} onaylı</span>
              <span role="cell">{row.videoCount} video · {row.matchCount} maç</span>
              <label role="cell">Hedef <input aria-label={`${row.name} görüntü hedefi`} type="number" min="1" max="10000" value={coverageTargetDrafts[row.cardKey] ?? String(row.images)} onChange={event => updateCardTarget(row.cardKey, event.target.value)} onBlur={() => finishCardTargetEdit(row.cardKey, row.images)} /></label>
              <span role="cell" className="coverage-status">{row.status === 'sufficient' ? 'Yeterli' : row.status === 'missing' ? 'Eksik' : 'Yetersiz'}</span>
            </div>)}
          </div>
        </details>
        {coverage.duplicateGroups.length > 0 && <p className="dataset-warning">Tekrar sinyali: {coverage.duplicateGroups.length} grup bulundu ({coverage.duplicateGroups.filter(group => group.kind === 'exact-image').length} aynı JPEG, {coverage.duplicateGroups.filter(group => group.kind === 'same-frame-slot').length} aynı kare/yuva). Kayıtlar otomatik silinmez; insan incelemesi gerekir.</p>}
      </div>
      {excluded.length > 0 && (
        <div className="dataset-exclusions">
          <strong>Veri setine girmeyen örnekler</strong>
          <p>{excluded.length} örnek köken bilgisi eksik veya doğrulanamadığı için hariç tutuldu. Kart etiketi veya video/maç bilgisi olmayan örnekler eğitim verisi sayılmaz.</p>
        </div>
      )}
      {!records.length && storeLoaded && (
        <p className="vision-region-hint">Henüz gerçek görüntü kaydı yok. Önce kare seç, doğru kart yuvasını etiketle ve veri setini oluştur.</p>
      )}
    </div>
  );
}
