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

## Next stages
1. Add a human-friendly Replay Lab import/review screen.
2. Add timestamped frame extraction behind an explicit local-video workflow; do not scrape or redistribute copyrighted videos.
3. Build card recognition proposals and keep confidence/provenance on every proposed event.
4. Add human correction and approval before training data is accepted.
5. Train and evaluate archetype-specific policies on separated train/validation matches to avoid match leakage.

The seed registry is deliberately small (eight candidates). Expand it only with stable, directly checked video links and clear player/archetype metadata. Prefer official tournament sources for competitive play; creator gameplay is useful for focused deck behaviour but must not be mislabeled as CRL footage.
