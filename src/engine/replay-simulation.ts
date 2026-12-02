import type { LiveGameState } from './live-state';
import type { PlannedAction } from './action-planning';

export type SimulationStep = { timestampMs: number; state: LiveGameState; action: PlannedAction };
export type ReplaySimulation = { steps: SimulationStep[]; completed: boolean; warnings: string[] };

export function simulateReplay(initial: LiveGameState, frames: readonly { timestampMs: number; state: LiveGameState }[], decide: (state: LiveGameState) => PlannedAction): ReplaySimulation {
  const steps: SimulationStep[] = [];
  const warnings: string[] = [];
  for (const frame of [...frames].sort((a, b) => a.timestampMs - b.timestampMs)) {
    const action = decide(frame.state);
    steps.push({ timestampMs: frame.timestampMs, state: frame.state, action });
    if (action.kind === 'play-card' && !action.position) warnings.push(`Koordinatsız hamle: ${frame.timestampMs}`);
    if (action.executable) warnings.push(`Yürütülebilir işaretli hamle yalnızca simülasyonda tutuldu: ${frame.timestampMs}`);
  }
  return { steps, completed: steps.length > 0, warnings: [...new Set(warnings)] };
}
