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

## Limits
- This still sits on the 8x8 RGB baseline; it is not a trained model and does not make the matcher more accurate, only honest about when it should not answer.
- No real evaluation numbers exist yet: they require human-labelled samples from several videos.
- Next steps: show the status in Replay Lab (after the open hand-observation PR settles), then evaluate stronger features / a trained model with this same harness.

## Replay Lab integration
- Each analysed frame shows, per hand slot, a status badge (`Güvenli eşleşme` / `Belirsiz` / `Bilinmiyor`), the best card, its visual distance (not a probability) and the reason.
- Only a `confident` guess is pre-selected in the review form. `uncertain` guesses are listed as suggestions but the reviewer must choose the card explicitly; `unknown` offers no card. The machine guess is still stored as `suggestedCardKey` provenance in the review history.
- Nothing is added to replay events or training data without the existing human confirmation button. A confident match does not create an event.
- New labelled samples record `groupId` (the video identity). Older samples have none; they are excluded from evaluation and the panel says how many.
- "Video bazlı doğruluk değerlendirmesi" runs `evaluateHandSlots`: each slot separately, each video held out against the others. Thresholds are still the uncalibrated defaults.
