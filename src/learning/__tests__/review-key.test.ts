import { describe, expect, it } from 'vitest';
import { createReviewFrameKey } from '../review';

describe('stable replay review frame identity', () => {
  const common = { videoId: 'video-hash', sourceId: 'source', matchId: 'match-1', player: 'blue' as const };

  it('does not reuse a decision for a different source timestamp when sampling intervals change', () => {
    const first = createReviewFrameKey({ ...common, timestampMs: 2467, fileName: 'frame-000001.jpg' });
    const different = createReviewFrameKey({ ...common, timestampMs: 7467, fileName: 'frame-000002.jpg' });
    expect(first).not.toBe(different);
  });

  it('reuses a decision for the same source frame even when its output ordinal changes', () => {
    const twoSecond = createReviewFrameKey({ ...common, timestampMs: 5000, fileName: 'frame-000003.jpg' });
    const fiveSecond = createReviewFrameKey({ ...common, timestampMs: 5000, fileName: 'frame-000002.jpg' });
    expect(twoSecond).toBe(fiveSecond);
  });
});
