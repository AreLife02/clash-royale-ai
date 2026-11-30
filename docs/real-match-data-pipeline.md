# Real-match data and AI delivery gates

This project is built in seven dependent stages. The stages are deliberately separated so a public video link, a manually verified event, an image label, a trained model, and a successful gameplay test are never reported as the same thing.

## 1. Acquire real match footage

- Use match recordings that the operator is permitted to process (for example, a locally supplied recording or an authorized download).
- The current desktop Replay Lab extracts frames locally with FFmpeg. It does not download YouTube videos and does not upload selected local videos.
- Keep one source video and each match within it identifiable. A long tournament broadcast may contain multiple matches; create separate match IDs.
- Record the source video identity and original frame timestamps. Do not infer timestamps from the output frame number.

**Gate:** a local video can be opened, frames can be extracted, and every frame can be traced back to its source video and timestamp.

## 2. Create trustworthy card labels

- Review candidate frames manually. A visual similarity suggestion is not a label.
- Keep hand-presence observations separate from confirmed card-play events.
- Only the explicit human confirmation action creates a human-verified card-play event.
- Preserve the source video, match, player, timestamp, card key and elixir context.

**Gate:** every training label is traceable to a human decision and a specific frame. Unreviewed proposals and rejected frames are excluded.

## 3. Measure dataset readiness and train/test separation

`src/learning/data-readiness.ts` reports human-verified card-play coverage by card, match and distinct source video. It intentionally reports metadata coverage only; it does not claim that a frame-image archive already exists.

For an honest video-held-out evaluation, each card class must have human labels in at least two independent source videos. All frames from a video must stay in the same split. Adjacent frames from one match must never leak across training and test data.

**Gate:** each evaluated card has independent video coverage and the split is grouped by source video.

## 4. Train and evaluate card recognition

- Build a portable, versioned image dataset from the reviewed frame assets; metadata-only JSON is insufficient to train a vision model.
- Train a baseline on actual labelled card images, then compare it against the current 8x8 RGB nearest-neighbour prototype.
- Report per-card precision/recall, confusion matrix, coverage, abstention rate and confidence calibration on held-out videos.
- Keep an explicit unknown/uncertain result. Never convert a similarity percentage into a probability.

**Gate:** reproducible training artifacts and held-out metrics exist. No accuracy claim is made before this gate passes.

## 5. Build match-state analysis

Combine verified card plays with independently validated observations for hand, arena, towers, elixir and match phase. Track observation timestamps and stale-data limits. Unknown values remain unknown rather than being guessed.

**Gate:** state reconstruction can be compared with manually annotated match timelines.

## 6. Improve strategy and gameplay execution

First evaluate strategy recommendations offline against held-out matches and documented decision criteria. The existing project is an analysis coach; it does not currently send actions to the game. Any later execution layer requires a separately designed, user-controlled integration and safety testing.

**Gate:** strategy quality is measured offline before any live execution is considered.

## 7. End-to-end verification

Run the full pipeline on multiple independent recordings: source ingestion, frame extraction, human review, dataset export, model inference, match-state reconstruction, strategy evaluation and (only if separately implemented and approved) execution. Record failures and abstentions as well as successes.

**Current truth:** the repository has local replay-frame extraction, manual review, a portable image-dataset export workflow and an experimental RGB matcher. An export only contains examples that the user has actually reviewed for the currently loaded local video; no real-match dataset is included by default. The project still has no model trained on real-match images, validated held-out accuracy, or fully working autonomous game-playing system.


## Implemented foundations in the current development branch

- `src/learning/image-dataset.ts` joins a frame asset to exactly one human-verified card-play event only when source, match, player and timestamp match exactly. Ambiguous multi-label frames, rejected/unreviewed frames and invalid provenance are excluded.
- Replay Lab can export the current local video's reviewed image files into a portable folder containing `images/` and `dataset.json`. The manifest records the canonical source video ID, local file SHA-256, timestamp, match, player, card key, event ID, per-card counts and exclusion reasons. Only the latest review decision is eligible; a later rejection prevents an older approval from being exported.
- `splitDatasetByVideo` creates an explicit train/test partition by canonical source video ID (not by local file hash), so aliases or alternate local copies of the same source video cannot leak across partitions.
- `src/learning/card-recognition.ts` provides an explicit 8x8 RGB prototype baseline with a distance threshold and an `uncertain` abstention. Distance is not a probability and this is not a trained neural model.
- `src/learning/match-state.ts` reconstructs only human-verified observations up to a timestamp and explicitly reports missing hand, live elixir and tower-HP information.
- `src/engine/strategy-evaluation.ts` measures top-1/top-3 agreement with reviewed human choices. Agreement is not win rate or proof of strategy quality.

## Remaining external requirements

Actual image-model training still requires a real local image archive, sufficient independently sourced labels per card, a training runtime and held-out evaluation. Live game control is not implemented; the project remains an analysis coach. Do not describe the current baseline as automatic card recognition or autonomous gameplay.
