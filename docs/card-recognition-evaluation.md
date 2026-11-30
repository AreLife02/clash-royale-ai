# Card recognition: abstention and held-out evaluation

## What this adds
Two pure TypeScript modules (no UI wiring yet):

- `src/learning/card-classifier.ts` – `classifyCard` wraps the existing nearest-neighbour matcher and returns `confident`, `uncertain` or `unknown` instead of always producing a card.
- `src/learning/card-evaluation.ts` – leave-one-group-out evaluation, threshold sweep and threshold selection.

## Abstention rules
A prediction is `confident` only if the best distance is within `maxDistance` AND the runner-up card is at least `minMargin` further away. Otherwise:

| Situation | Status | Reason |
|---|---|---|
| No labelled samples / invalid feature | unknown | `no-reference-samples` / `invalid-feature` |
| Best distance above `unknownDistance` | unknown (no guess) | `too-far` |
| Best distance above `maxDistance` | uncertain | `far` |
| Runner-up within `minMargin` | uncertain | `ambiguous` |
| Only one card class in references | uncertain | `single-reference-class` |

Distances are visual RGB distances, not probabilities. `DEFAULT_CLASSIFIER_THRESHOLDS` are **uncalibrated placeholders**; they must be replaced by thresholds selected on held-out data.

## Evaluation without leakage
`evaluateCardClassifier` takes samples tagged with a `groupId` (use the stable source video / match identity). Each sample is classified using only samples from *other* groups, so near-identical frames from the same video never serve as their own reference.

- Fewer than two groups → `insufficient-data`; no accuracy is reported.
- Cards that never appear in another group are counted as `unseenCardSamples`; they can never be matched correctly and a confident answer on them counts as a mistake.
- The report states `confidentAccuracy`, `coverage`, `bestGuessAccuracy`, confident confusions and warnings (few groups, cards seen in one group only, invalid samples).
- `sweepClassifierThresholds` + `selectClassifierThresholds` choose the highest-coverage thresholds that still meet a confident-accuracy target (default 95%) with enough confident answers (default 20). If nothing qualifies, the result is `null` and every prediction must stay a review cue.
- Threshold selection and its sweep report are calibration evidence, not an independent final benchmark: choosing thresholds and reporting accuracy on the same videos can overfit the calibration set. Keep separate untouched videos for the final performance report; do not describe calibration accuracy as production accuracy.

## Limits
- This still sits on the 8x8 RGB baseline; it is not a trained model and does not make the matcher more accurate, only honest about when it should not answer.
- No real evaluation numbers exist yet: they require human-labelled samples from several videos.
- Next steps: show the status in Replay Lab (after the open hand-observation PR settles), then evaluate stronger features / a trained model with this same harness.
