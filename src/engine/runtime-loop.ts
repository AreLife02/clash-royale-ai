import type { LiveGameState } from './live-state';
import type { PlannedAction } from './action-planning';

export type RuntimeFrame = { capturedAtMs: number; dataUrl: string };
export type RuntimeStep = { frame: RuntimeFrame; state: LiveGameState; action: PlannedAction; latencyMs: number; error?: string };
export type RuntimeLoopReport = { steps: RuntimeStep[]; stopped: boolean; warnings: string[] };

/** Bounded runtime loop for replay or a future screen-capture source; never performs OS input. */
export async function runRuntimeLoop(
  frames: AsyncIterable<RuntimeFrame>,
  perceive: (frame: RuntimeFrame, previous: LiveGameState | null) => Promise<LiveGameState>,
  decide: (state: LiveGameState) => PlannedAction,
  options: { maxFrames?: number; stopOnError?: boolean } = {}
): Promise<RuntimeLoopReport> {
  const steps: RuntimeStep[] = [];
  const warnings: string[] = [];
  const maxFrames = options.maxFrames ?? 900;
  for await (const frame of frames) {
    if (steps.length >= maxFrames) { warnings.push('Maksimum kare sınırına ulaşıldı.'); break; }
    const started = Date.now();
    try {
      const state = await perceive(frame, steps.at(-1)?.state ?? null);
      steps.push({ frame, state, action: decide(state), latencyMs: Date.now() - started });
    } catch (error) {
      warnings.push(`Kare ${frame.capturedAtMs} analiz edilemedi: ${String(error)}`);
      if (options.stopOnError) return { steps, stopped: true, warnings };
    }
  }
  return { steps, stopped: false, warnings };
}
