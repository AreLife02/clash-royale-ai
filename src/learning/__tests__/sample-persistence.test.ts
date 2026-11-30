import { describe, expect, it } from 'vitest';
import { persistSampleList } from '../sample-persistence';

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
});
