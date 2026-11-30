import type { ReplayEvent, ReplaySource } from './types';

export type ReviewedFrameAsset = {
  id: string;
  sourceId: string;
  matchId: string;
  player: 'blue' | 'red';
  /** SHA-256 identity of the locally processed video, not the public source catalogue ID. */
  videoId: string;
  timestampMs: number;
  imagePath: string;
};

export type CardImageExample = ReviewedFrameAsset & {
  cardKey: string;
  eventId: string;
  elixirBefore?: number;
  annotation: 'human-verified';
};

export type CardImageDataset = {
  schemaVersion: 1;
  createdAt: string;
  examples: CardImageExample[];
  excluded: { frameId: string; reason: string }[];
};

/** Joins an image asset to exactly one human-verified card-play event. No fuzzy timestamp matching. */
export function buildCardImageDataset(
  sources: ReplaySource[],
  events: ReplayEvent[],
  frames: ReviewedFrameAsset[]
): CardImageDataset {
  const knownSources = new Set(sources.map(source => source.id));
  const eventsByFrame = new Map<string, ReplayEvent[]>();
  for (const event of events) {
    if (!event || event.type !== 'card-play' || event.annotation !== 'human-verified' ||
        typeof event.cardKey !== 'string' || !event.cardKey.trim()) continue;
    const key = JSON.stringify([event.sourceId, event.matchId, event.player, event.timestampMs]);
    const matches = eventsByFrame.get(key) ?? [];
    matches.push(event);
    eventsByFrame.set(key, matches);
  }

  const examples: CardImageExample[] = [];
  const excluded: CardImageDataset['excluded'] = [];
  const seen = new Set<string>();
  for (const frame of frames) {
    const key = JSON.stringify([frame.sourceId, frame.matchId, frame.player, frame.timestampMs]);
    const matches = eventsByFrame.get(key) ?? [];
    let reason = '';
    if (!frame.id.trim()) reason = 'missing-frame-id';
    else if (!knownSources.has(frame.sourceId)) reason = 'unknown-source';
    else if (!frame.matchId.trim()) reason = 'missing-match-id';
    else if (!frame.videoId.trim()) reason = 'missing-local-video-identity';
    else if (!frame.imagePath.trim()) reason = 'missing-image-path';
    else if (!Number.isSafeInteger(frame.timestampMs) || frame.timestampMs < 0) reason = 'invalid-timestamp';
    else if (matches.length === 0) reason = 'no-exact-human-verified-card-label';
    else if (matches.length > 1) reason = 'ambiguous-multiple-card-labels';
    else if (!matches[0].cardKey?.trim()) reason = 'missing-card-key';
    else if (seen.has(frame.id)) reason = 'duplicate-frame-id';

    if (reason) { excluded.push({ frameId: frame.id || '(unknown)', reason }); continue; }
    seen.add(frame.id);
    const event = matches[0];
    examples.push({
      ...frame,
      cardKey: event.cardKey!,
      eventId: event.id,
      ...(event.elixirBefore === undefined ? {} : { elixirBefore: event.elixirBefore }),
      annotation: 'human-verified'
    });
  }
  return { schemaVersion: 1, createdAt: new Date().toISOString(), examples, excluded };
}

export type VideoDatasetSplit = { train: CardImageExample[]; test: CardImageExample[]; trainVideos: string[]; testVideos: string[] };

/** Deterministic source-video split: all frames from one local video stay in one partition. */
export function splitDatasetByVideo(dataset: CardImageDataset, testVideoIds: string[]): VideoDatasetSplit {
  const testSet = new Set(testVideoIds);
  const allVideos = [...new Set(dataset.examples.map(example => example.videoId))].sort();
  const unknown = [...testSet].filter(videoId => !allVideos.includes(videoId));
  if (unknown.length) throw new Error(`Test split contains unknown video IDs: ${unknown.join(', ')}`);
  const train = dataset.examples.filter(example => !testSet.has(example.videoId));
  const test = dataset.examples.filter(example => testSet.has(example.videoId));
  if (!train.length || !test.length) throw new Error('Train ve test bölümlerinde en az bir görüntü bulunmalı.');
  return {
    train, test,
    trainVideos: [...new Set(train.map(example => example.videoId))].sort(),
    testVideos: [...new Set(test.map(example => example.videoId))].sort()
  };
}
