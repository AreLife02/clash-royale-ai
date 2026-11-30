# Replay Learning Foundation

## Current stage
The repository has a curated public-source registry and a validated event-import foundation. A video URL is not a training example by itself. No video has been downloaded, transcribed, visually parsed, or automatically labelled.

## Source groups
- Professional matches: official CRL / World Finals broadcasts and documented tournament match compilations.
- Deck gameplay: long-form archetype-focused play, starting with 2.6 Hog Cycle.
- Multi-archetype: videos that cover several win conditions and matchups.

Each record stores the public YouTube URL, channel, players, archetype tags, publication date, duration when verified, and source quality.

## Reviewed event format
Import a JSON array of ReplayEvent objects. Card-play events require cardKey and elixirBefore; timestampMs is measured from the start of the referenced video. Keep each match separate with matchId, even when a source contains multiple matches. Only human-verified events count as reviewed examples. Machine-proposed events remain suggestions until a human confirms them.

Supported events: card-play, tower-damage, tower-destroyed, phase-change, and match-result.

## Validation and coverage
- Source IDs and YouTube video IDs must be unique.
- Source URLs must match their video IDs.
- Event IDs and semantic event identities must be unique.
- Event records must point to a known source and contain valid match/time metadata.
- Card-play events require a card key and a plausible 0-10 elixir reading.
- Coverage summaries report sources separately from reviewed events. A source-only archetype is not represented as learned.

## Current import workflow
Replay Lab accepts a JSON array, validates source IDs and event fields, and stores valid records in the current device's local app storage. Invalid imports do not replace the previously saved event set. Machine-proposed records can be stored for review but do not count as human-verified card plays.

## Local frame extraction and gallery
The desktop Replay Lab can ask the user to select a local video file and invoke FFmpeg from PATH. It extracts one JPEG every 2, 5, or 10 seconds (5 seconds by default), with a hard cap of 900 frames, into the app user-data directory. The video is processed locally and is not uploaded. FFmpeg 4.4 or newer must be installed separately and available on PATH. FFprobe is optional; if it is unavailable, extraction uses a conservative fallback timeout.
After extraction, Replay Lab displays a paginated gallery (12 frames per page), using the original presentation timestamp reported by FFmpeg for each selected input frame; the gallery does not reconstruct time from the output frame number. This same timestamp is passed into human review and verified replay events. Extraction uses variable-frame-rate output to preserve source timing, and its process timeout is scaled to the probed video duration (with a one-hour hard ceiling). If the 900-frame cap is reached, the UI warns that later portions may not have been extracted; users can choose a longer interval to cover more of a long video. Selecting a thumbnail opens a larger preview. Frame bytes are read only through a narrow preload IPC method; the main process accepts only numeric session IDs and generated frame filenames, and never accepts arbitrary file paths from the renderer. The gallery loads only the current page rather than reading all frame images into memory.

## Experimental card image matching
Replay Lab includes an experimental, local-only visual matching workflow. A user selects a frame, chooses its card label, and saves the pixels from a configurable normalized crop (x/y/width/height in percent). The sample feature is an 8x8 RGB grid and is stored in localStorage with its card key and source timestamp. The user can configure independent normalized crops for the card hand, arena, and tower regions. Crop settings persist locally. Card samples are tagged as hand-region samples (legacy samples are treated as hand samples), and matching compares only hand-region samples against the hand crop; arena and tower crops are reserved for later state-observation work and are not claimed to detect plays, tower health, or arena events. The user can compare the same crop from loaded frames against saved samples; the engine returns the nearest labelled example per card and a visual similarity score.
This is not a pretrained card detector, OCR system, calibrated confidence model, or proof that a card was played. It cannot recognize a card until at least one sample for that card is labelled, and it assumes the crop refers to the same screen region across frames. Scores are similarity percentages, not probabilities.

## Human review and verified event creation
Every frame match remains a proposal until a person reviews it. The reviewer selects the matching source video and match ID, identifies blue/red player, enters the observed elixir-before-play value, and can keep the suggested card or correct it to any catalogue card. Only the explicit confirmation action creates a card-play event. The event retains the source ID, exact frame timestamp in milliseconds, match ID, player, card key and elixir value, and is marked human-verified.
The "Kart değil, reddet" action records the rejection locally and does not create an event. Every review decision is appended to a local audit history instead of replacing an earlier decision; each record includes a unique review ID, source, match, player, frame filename and timestamp, decision, proposed/confirmed card, and linked replay event ID when approved. The history panel shows the latest decisions and counts, and exports the complete history as versioned JSON or spreadsheet-safe CSV. JSON backups can be imported and merged without overwriting local history: exact duplicate IDs are skipped, conflicting IDs or malformed records reject the entire import, and legacy records without IDs are migrated to deterministic IDs. Existing legacy review entries remain readable and are retained in exports. Similarity scores never become confidence or training labels. Duplicate event IDs and duplicate semantic identities (same source, match, timestamp, type, player and card) are rejected; appending the same verified event is idempotent. Learning metrics count only human-verified card-play events. Rejected frames and unconfirmed proposals do not contribute to training metrics.

## Training quality, split and evaluation foundation
`src/learning/training.ts` now provides:
- `auditTrainingDataset`: example, source, match and per-card counts; class imbalance; low-sample warnings; and an explicit empty-dataset warning.
- `splitReplayTrainingDataset`: deterministic train/validation/test assignment. Every example sharing the same local video SHA-256 and match ID stays in one partition, preventing frames from one match leaking across partitions. The default proportions are 70/15/15. Small datasets may leave validation or test empty; the function reports this rather than inventing a score.
- `evaluateCardPredictions`: accuracy, prediction coverage, per-card precision/recall/F1, confusion matrix, missing predictions and unknown predictions. It rejects duplicate and out-of-test-set prediction IDs. Callers must pass only the held-out test partition.

The visual matcher also rejects malformed feature vectors and exposes `assessCardMatches`. The review screen preselects a card only when the visual match clears the configured similarity and separation thresholds; weak or ambiguous neighbours remain unselected for manual review. Even a strong candidate never becomes a training label automatically. Similarity is not a calibrated probability.

## Human-verified dataset manifest export

Card Vision Lab can export a versioned JSON manifest from the local replay event ledger and append-only review history. The builder rechecks the latest decision for each frame and requires a verified decision, a matching human-verified card-play event, the local video SHA-256, and a generated frame filename. Rejected, superseded, incomplete, or conflicting records are skipped.

This export is a provenance/label manifest, not a portable image dataset: it contains frame filenames and timestamps but does not embed JPEG bytes or copy the source video. The referenced frame files remain in the app's local user-data directory. Keep the original video and frame directory together when preparing an actual image-training archive. An empty export is intentionally blocked; no synthetic examples are generated.

## Real-match validation status
The repository currently has a small public video-reference registry but no imported, human-verified card-play dataset from actual matches. Automated tests use synthetic fixtures to verify the pipeline, not to claim real-game recognition accuracy. A real benchmark remains blocked until reviewed events are collected from multiple separate matches and their corresponding local video/frame provenance is available.

## Remaining work after real examples arrive
1. Collect enough reviewed card-play examples across multiple independent matches, decks and card classes.
2. Run the deterministic split and evaluate on the untouched test partition; report per-card metrics and confusion matrix.
3. Only then decide whether the RGB feature extractor needs replacement with a trained image model. Do not tune against the test partition.

The seed registry is deliberately small (eight candidates). Expand it only with stable, directly checked video links and clear player/archetype metadata. Prefer official tournament sources for competitive play; creator gameplay is useful for focused deck behaviour but must not be mislabeled as CRL footage.
