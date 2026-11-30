import { describe, expect, it } from 'vitest';
import { deletePersistedSample, loadSamplesWithLegacyMigration, persistSampleList, SampleOperationQueue } from '../sample-persistence';

describe('sample persistence', () => {
  it('does not report a sample as saved when the durable writer rejects it', async () => {
    const result = await persistSampleList([], async () => ({ error: 'QuotaExceededError' }));
    expect(result.saved).toBe(false);
    expect(result.error).toContain('QuotaExceededError');
  });

  it('reports success only after the durable writer confirms the write', async () => {
    let persisted = '';
    const result = await persistSampleList([], async json => {
      persisted = json;
      return { saved: true };
    });
    expect(result.saved).toBe(true);
    expect(persisted).toBe('[]');
  });

  it('migrates legacy localStorage JSON when Electron storage is empty', async () => {
    let electronStore: string | null = null;
    const legacy = '[{"id":"legacy-sample"}]';
    const result = await loadSamplesWithLegacyMigration(
      async () => ({ json: null }),
      () => legacy,
      async json => { electronStore = json; return { saved: true }; }
    );
    expect(result.migrated).toBe(true);
    expect(result.json).toBe(legacy);
    expect(electronStore).toBe(legacy);
  });

  it('keeps the old sample state when Electron persistence fails during migration', async () => {
    const legacy = '[{"id":"legacy-sample"}]';
    const result = await loadSamplesWithLegacyMigration(
      async () => ({ json: null }),
      () => legacy,
      async () => ({ error: 'QuotaExceededError' })
    );
    expect(result.migrated).toBe(false);
    expect(result.json).toBeNull();
    expect(result.error).toContain('QuotaExceededError');
  });

  it('serializes concurrent sample mutations in submission order', async () => {
    const queue = new SampleOperationQueue();
    const order: string[] = [];
    let release!: () => void;
    const first = queue.enqueue(async () => {
      order.push('first-start');
      await new Promise<void>(resolve => { release = resolve; });
      order.push('first-end');
    });
    const second = queue.enqueue(async () => { order.push('second'); });
    await Promise.resolve();
    expect(order).toEqual(['first-start']);
    release();
    await Promise.all([first, second]);
    expect(order).toEqual(['first-start', 'first-end', 'second']);
  });

  it('does not replace the visible list when deleting fails', async () => {
    const current = [{ id: 'old' }] as never[];
    const result = await deletePersistedSample(
      'old',
      async () => current,
      async () => { throw new Error('read-only'); }
    );
    expect(result.samples).toBe(current);
    expect(result.error).toContain('read-only');
  });
});
