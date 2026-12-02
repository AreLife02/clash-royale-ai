export type EvaluationReport = { total: number; correct: number; abstained: number; actionRate: number; accuracyOnActions: number };
export function evaluateDecisions(cases: readonly { predictedCardKey: string | null; humanCardKey: string | null }[]): EvaluationReport {
  const correct = cases.filter(item => item.predictedCardKey !== null && item.predictedCardKey === item.humanCardKey).length;
  const abstained = cases.filter(item => item.predictedCardKey === null).length;
  const acted = cases.length - abstained;
  return { total: cases.length, correct, abstained, actionRate: cases.length ? acted / cases.length : 0, accuracyOnActions: acted ? correct / acted : 0 };
}
