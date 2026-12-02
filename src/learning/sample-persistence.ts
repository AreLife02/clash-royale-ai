import type { CardVisualSample } from './vision';

export type SampleWriter = (serialized: string) => Promise<{ saved?: boolean; error?: string }>;
export type SampleReader = () => Promise<{ json?: string | null; error?: string }>;
export type SampleLoadResult = { json: string | null; migrated: boolean; error?: string };

export class SampleOperationQueue {
  private queue: Promise<void> = Promise.resolve();

  enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const next = this.queue.then(operation);
    this.queue = next.then(() => undefined, () => undefined);
    return next;
  }
}

/** A sample becomes visible only after its durable write succeeds. */
export async function persistSampleList(
  samples: CardVisualSample[],
  write: SampleWriter
): Promise<{ saved: boolean; error?: string }> {
  try {
    const result = await write(JSON.stringify(samples));
    if (result.error || result.saved === false) return { saved: false, error: result.error ?? 'Örnekler kalıcı depolamaya yazılamadı.' };
    return { saved: true };
  } catch (error) {
    return { saved: false, error: `Örnekler kalıcı depolamaya yazılamadı: ${String(error)}` };
  }
}

export async function deletePersistedSample(
  id: string,
  read: () => Promise<CardVisualSample[]>,
  write: (samples: CardVisualSample[]) => Promise<{ saved?: boolean; error?: string }>
): Promise<{ samples: CardVisualSample[]; error?: string }> {
  let current: CardVisualSample[] = [];
  try {
    current = await read();
    const next = current.filter(sample => sample.id !== id);
    const result = await write(next);
    if (result.error || result.saved === false) return { samples: current, error: result.error ?? 'Örnek silinemedi.' };
    return { samples: next };
  } catch (error) {
    return { samples: current, error: `Örnek silinemedi: ${String(error)}` };
  }
}

/** Loads Electron storage and migrates legacy localStorage only when needed. */
export async function loadSamplesWithLegacyMigration(
  readStored: SampleReader,
  readLegacy: () => string | null,
  write: SampleWriter
): Promise<SampleLoadResult> {
  try {
    const stored = await readStored();
    if (stored.error) return { json: null, migrated: false, error: stored.error };
    if (stored.json !== null && stored.json !== undefined) return { json: stored.json, migrated: false };
    const legacy = readLegacy();
    if (!legacy) return { json: null, migrated: false };
    const result = await write(legacy);
    if (result.error || result.saved === false) {
      return { json: null, migrated: false, error: result.error ?? 'Eski örnekler taşınamadı.' };
    }
    return { json: legacy, migrated: true };
  } catch (error) {
    return { json: null, migrated: false, error: `Örnekler yüklenemedi: ${String(error)}` };
  }
}
