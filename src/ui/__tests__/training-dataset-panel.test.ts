import { describe, expect, it } from 'vitest';
import { datasetActionsEnabled } from '../TrainingDatasetPanel';

describe('training dataset panel loading guard', () => {
  it('keeps build, import and export disabled while the store is loading', () => {
    expect(datasetActionsEnabled(false, false)).toBe(false);
    expect(datasetActionsEnabled(false, true)).toBe(false);
  });

  it('enables actions only after loading completes and no operation is busy', () => {
    expect(datasetActionsEnabled(true, false)).toBe(true);
    expect(datasetActionsEnabled(true, true)).toBe(false);
  });
});
