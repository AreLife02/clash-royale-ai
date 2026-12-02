export type RuntimeMetrics = { frames: number; successful: number; failed: number; totalLatencyMs: number; maxLatencyMs: number };
export function createRuntimeMetrics(): RuntimeMetrics { return { frames: 0, successful: 0, failed: 0, totalLatencyMs: 0, maxLatencyMs: 0 }; }
export function recordRuntimeResult(metrics: RuntimeMetrics, result: { latencyMs: number; error?: string }): RuntimeMetrics {
  const latency = Math.max(0, result.latencyMs);
  return { frames: metrics.frames + 1, successful: metrics.successful + (result.error ? 0 : 1), failed: metrics.failed + (result.error ? 1 : 0), totalLatencyMs: metrics.totalLatencyMs + latency, maxLatencyMs: Math.max(metrics.maxLatencyMs, latency) };
}
export function summarizeRuntimeMetrics(metrics: RuntimeMetrics): { averageLatencyMs: number; successRate: number; failureRate: number } {
  return { averageLatencyMs: metrics.frames ? metrics.totalLatencyMs / metrics.frames : 0, successRate: metrics.frames ? metrics.successful / metrics.frames : 0, failureRate: metrics.frames ? metrics.failed / metrics.frames : 0 };
}
