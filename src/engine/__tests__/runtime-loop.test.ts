import { describe, expect, it } from 'vitest';
import { createUnknownLiveGameState } from '../live-state';
import { runRuntimeLoop } from '../runtime-loop';
import { createRuntimeMetrics, recordRuntimeResult, summarizeRuntimeMetrics } from '../runtime-metrics';

describe('runtime loop and metrics', () => {
  it('processes bounded frames and preserves errors as warnings', async () => {
    async function* frames() { yield { capturedAtMs: 0, dataUrl: 'a' }; yield { capturedAtMs: 1000, dataUrl: 'bad' }; }
    const report = await runRuntimeLoop(frames(), async frame => { if (frame.dataUrl === 'bad') throw new Error('decode'); return createUnknownLiveGameState('m1', frame.capturedAtMs); }, () => ({ kind: 'wait', cardKey: null, position: null, confidence: 1, reasoning: [], executable: false }));
    expect(report.steps).toHaveLength(1);
    expect(report.warnings[0]).toContain('decode');
  });
  it('calculates success and latency rates separately', () => {
    let metrics = createRuntimeMetrics();
    metrics = recordRuntimeResult(metrics, { latencyMs: 10 });
    metrics = recordRuntimeResult(metrics, { latencyMs: 30, error: 'x' });
    expect(summarizeRuntimeMetrics(metrics)).toEqual({ averageLatencyMs: 20, successRate: 0.5, failureRate: 0.5 });
  });
});
