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
- Event IDs and semantic event identities must be unique within an import.
- Event records must point to a known source and contain valid match/time metadata.
- Card-play events require a card key and a plausible 0-10 elixir reading.
- Coverage summaries report sources separately from reviewed events. A source-only archetype is not represented as learned.

## Local video frames
The desktop Replay Lab extracts one JPEG every 10 seconds, up to 180 frames, locally through FFmpeg. The gallery shows 12 frames per page with video timestamps. This does not identify cards or label match events.

## Experimental card image matching
Replay Lab compares a normalized 8x8 RGB crop against user-labelled examples. It is not a pretrained detector, OCR system, calibrated confidence model, or proof that a card was played. Similarity scores are not probabilities.

## Human review and verified event creation
A frame match remains a proposal until a person reviews it. The reviewer selects the matching source video and match ID, identifies blue/red player, enters the observed elixir-before-play value, and can keep the suggested card or correct it to any catalogue card. Only the explicit confirmation action creates a card-play event. The event retains source ID, exact frame timestamp in milliseconds, match ID, player, card key and elixir value, and is marked human-verified. The not-a-card action rejects the proposal without creating an event. Similarity scores never become confidence or training labels. Duplicate event IDs and duplicate semantic identities (same source, match, timestamp, type, player and card) are rejected; appending the same verified event is idempotent. Learning metrics count only human-verified card-play events.

## Next stages
1. Add review-history export and a clearer audit trail for approved/rejected proposals.
2. Improve visual proposals with separate hand, arena and tower regions; card presence in hand must not be treated as proof of a card play.
3. Build match-state observations from manually verified events before evaluating learned policies.
4. Evaluate archetype-specific policies on separated train/validation matches to avoid match leakage.

Expand the source registry only with stable, directly checked video links and clear player/archetype metadata. Official tournament footage and creator gameplay must remain correctly distinguished.
