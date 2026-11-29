import { recommendWithExamples } from '../engine/recommend';
import type { MatchState, Recommendation } from '../engine/types';
import type { ReplayExample } from './types';
import type { VisionDetection } from './vision';
import { visionToMatchState, type VisionMatchContext } from './visionMatchState';

export type LiveDecisionResult = {
  state: MatchState;
  recommendations: Recommendation[];
  unresolvedCardLabels: string[];
  ignoredDetections: VisionDetection[];
};

/**
 * Joins a real detector frame with the existing strategy engine.
 * Numeric HUD values and deck context remain explicit inputs until OCR is validated.
 */
export function decideFromVision(
  detections: readonly VisionDetection[],
  context: VisionMatchContext,
  examples: readonly ReplayExample[] = []
): LiveDecisionResult {
  const mapped = visionToMatchState(detections, context);
  return {
    state: mapped.state,
    recommendations: recommendWithExamples(mapped.state, examples),
    unresolvedCardLabels: mapped.unresolvedCardLabels,
    ignoredDetections: mapped.ignoredDetections
  };
}