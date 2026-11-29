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
- Event IDs must be unique and point to a known source.
- Card-play events require a card key and a plausible 0-10 elixir reading.
- Coverage summaries report sources separately from reviewed events. A source-only archetype is not represented as learned.

## Current import workflow
Replay Lab accepts a JSON array, validates source IDs and event fields, and stores valid records in the current device's local app storage. Invalid imports do not replace the previously saved event set. Machine-proposed records can be stored for review but do not count as human-verified card plays.

## Local frame extraction and gallery
The desktop Replay Lab can ask the user to select a local video file and invoke FFmpeg from PATH. It extracts one JPEG every 10 seconds, with a hard cap of 180 frames, into the app user-data directory. The video is processed locally and is not uploaded. FFmpeg must be installed separately and available on PATH.
After extraction, Replay Lab displays a paginated gallery (12 frames per page), each frame labelled with its timestamp from the video. Selecting a thumbnail opens a larger preview. Frame bytes are read only through a narrow preload IPC method; the main process accepts only numeric session IDs and generated frame filenames, and never accepts arbitrary file paths from the renderer. The gallery loads only the current page rather than reading all frame images into memory.
This step only extracts and displays frames; it does not recognize cards or label match events.

## Next stages
1. Build card recognition proposals and keep confidence/provenance on every proposed event.
2. Add an in-app human correction and approval workflow before training data is accepted.
3. Train and evaluate archetype-specific policies on separated train/validation matches to avoid match leakage.

The seed registry is deliberately small (eight candidates). Expand it only with stable, directly checked video links and clear player/archetype metadata. Prefer official tournament sources for competitive play; creator gameplay is useful for focused deck behaviour but must not be mislabeled as CRL footage.
