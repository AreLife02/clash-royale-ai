import { base64ToBytes } from './base64';
import { mergeDatasetRecords, parseDatasetPackage } from './dataset-package';
import type { DatasetImageRecord } from './dataset-schema';

export type StoredDatasetLoadResult = {
  records: DatasetImageRecord[];
  images: Map<string, Uint8Array>;
  message?: string;
  error?: string;
};

export type DatasetStoreState = {
  records: DatasetImageRecord[];
  images: Map<string, Uint8Array>;
  loaded: boolean;
  loading: boolean;
  message: string;
};

export type DatasetStoreReader = () => Promise<{ base64?: string | null; error?: string }>;
export type DatasetPackageReader = () => Promise<{ cancelled?: boolean; fileName?: string; base64?: string; error?: string }>;
export type DatasetPackageWriter = (records: DatasetImageRecord[], images: Map<string, Uint8Array>) => Promise<string | null>;

export async function loadStoredDataset(readStore: DatasetStoreReader | undefined): Promise<StoredDatasetLoadResult> {
  if (!readStore) return { records: [], images: new Map() };
  const stored = await readStore();
  if (stored.error) return { records: [], images: new Map(), error: stored.error };
  if (!stored.base64) return { records: [], images: new Map() };
  const bytes = base64ToBytes(stored.base64);
  if (!bytes) return { records: [], images: new Map(), error: 'Kayıtlı veri seti okunamadı; dosya bozuk olabilir.' };
  const parsed = await parseDatasetPackage(bytes);
  if (parsed.errors.length) return { records: [], images: new Map(), error: `Kayıtlı veri seti doğrulanamadı: ${parsed.errors.join(' ')}` };
  return {
    records: parsed.records,
    images: parsed.images,
    message: `${parsed.records.length} doğrulanmış görüntü kaydı bu cihazdan yüklendi.`
  };
}

export class DatasetStoreController {
  private state: DatasetStoreState = { records: [], images: new Map(), loaded: false, loading: false, message: '' };
  private loadingPromise?: Promise<StoredDatasetLoadResult>;
  private operationQueue: Promise<void> = Promise.resolve();
  private listeners = new Set<() => void>();

  getSnapshot = (): DatasetStoreState => this.state;
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  replace(records: DatasetImageRecord[], images: Map<string, Uint8Array>): void {
    this.state = { ...this.state, records, images };
    this.notify();
  }

  private notify(): void {
    for (const listener of this.listeners) listener();
  }

  /** Serializes every dataset mutation, including operations from remounted panels. */
  enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const next = this.operationQueue.then(operation);
    this.operationQueue = next.then(() => undefined, () => undefined);
    return next;
  }

  async load(readStore: DatasetStoreReader | undefined): Promise<StoredDatasetLoadResult> {
    if (this.state.loaded) return { records: this.state.records, images: this.state.images, message: this.state.message };
    if (!this.loadingPromise) {
      this.state = { ...this.state, loading: true };
      this.notify();
      this.loadingPromise = loadStoredDataset(readStore).then(result => {
        this.state = {
          records: result.records,
          images: result.images,
          loaded: true,
          loading: false,
          message: result.error ?? result.message ?? ''
        };
        this.notify();
        return result;
      }).catch(error => {
        const message = `Kayıtlı veri seti yüklenemedi: ${String(error)}`;
        this.state = { ...this.state, loaded: true, loading: false, message };
        this.notify();
        return { records: [], images: new Map(), error: message };
      });
    }
    return this.loadingPromise;
  }

  importPackage(readPackage: DatasetPackageReader, persist: DatasetPackageWriter): Promise<{
    error?: string;
    message?: string;
  }> {
    return this.enqueue(async () => {
      const opened = await readPackage();
      if (opened.cancelled) return { message: 'İçe aktarma iptal edildi.' };
      if (opened.error || !opened.base64) return { error: `Paket açılamadı: ${opened.error ?? 'Boş dosya'}` };
      const bytes = base64ToBytes(opened.base64);
      if (!bytes) return { error: 'Paket dosyası okunamadı.' };
      const parsed = await parseDatasetPackage(bytes);
      if (parsed.errors.length) return { error: `Paket reddedildi; mevcut veriler korundu: ${parsed.errors.join(' ')}` };

      // Read the latest shared state at execution time, not a component render closure.
      const current = this.state;
      const merged = mergeDatasetRecords(current.records, parsed.records);
      if (merged.errors.length) return { error: `Paket birleştirilmedi; mevcut veriler korundu: ${merged.errors.join(' ')}` };
      const nextImages = new Map(current.images);
      for (const record of parsed.records) {
        const image = parsed.images.get(record.id);
        if (image) nextImages.set(record.id, image);
      }
      const persistError = await persist(merged.records, nextImages);
      if (persistError) return { error: `Paket içe aktarılmadı; mevcut veriler korundu: ${persistError}` };
      this.state = { ...current, records: merged.records, images: nextImages, message: '' };
      this.notify();
      const message = [
        `${opened.fileName ?? 'Paket'} doğrulandı: ${merged.added} yeni kayıt eklendi, ${merged.skipped} tekrar atlandı.`,
        parsed.warnings.length ? parsed.warnings.join(' ') : ''
      ].filter(Boolean).join(' ');
      this.state = { ...this.state, message };
      this.notify();
      return { message };
    });
  }
}

export const datasetStore = new DatasetStoreController();
