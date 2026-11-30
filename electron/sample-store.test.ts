import { describe, expect, it } from 'vitest';
import { readSamplesStoreFile } from './sample-store';

describe('Electron sample store reads', () => {
  it('treats only ENOENT as an empty store', async () => {
    const result = await readSamplesStoreFile('/missing/samples.json', async () => {
      const error = Object.assign(new Error('missing'), { code: 'ENOENT' });
      throw error;
    });
    expect(result).toEqual({ json: null });
  });

  it('reports permission and I/O errors instead of pretending the store is empty', async () => {
    const result = await readSamplesStoreFile('/protected/samples.json', async () => {
      const error = Object.assign(new Error('permission denied'), { code: 'EACCES' });
      throw error;
    });
    expect(result.json).toBeNull();
    expect(result.error).toContain('EACCES');
  });

  it('returns existing samples unchanged when reading succeeds', async () => {
    const result = await readSamplesStoreFile('/data/samples.json', async () => '[{"id":"old"}]');
    expect(result).toEqual({ json: '[{"id":"old"}]' });
  });
});
