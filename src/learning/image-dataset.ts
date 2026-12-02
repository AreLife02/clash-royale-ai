import type { ReplayEvent, ReplaySource } from './types';

export type ReviewedFrameAsset = {
  id: string;
  sourceId: string;
  matchId: string;
  player: 'blue' | 'red';
  timestampMs: number;
  imagePath: string;
};

export type CardImageExample = ReviewedFrameAsset & {
  videoId: string;
  cardKey: string;
  annotation: 'human-verified';
};

export type CardImageDataset = {
  schemaVersion: 1;
  createdAt: string;
  examples: CardImageExample[];
  excluded: { frameId: string; reason: string }[];
};

const frameIdentity = (frame: Pick<ReviewedFrameAsset, 'sourceId' | 'matchId' | 'player' | 'timestampMs'>): string =>
  JSON.stringify([frame.sourceId, frame.matchId, frame.player, frame.timestampMs]);

/** Joins an image asset to an exact human-reviewed card-play event. No fuzzy timestamp matching. */
export function buildCardImageDataset(
  sources: ReplaySource[],
  events: ReplayEvent[],
  frames: ReviewedFrameAsset[]
): CardImageDataset {
  const sourceById = new Map(sources.map(source => [source.id, source]));
  const eventsByFrame = new Map<string, ReplayEvent[]>();
  for (const event of events) {
    if (event.type !== 'card-play' || event.annotation !== 'human-verified' || !event.cardKey) continue;
    const key = frameIdentity(event);
    const matches = eventsByFrame.get(key) ?? [];
    matches.push(event);
    eventsByFrame.set(key, matches);
  }

  const examples: CardImageExample[] = [];
  const excluded: CardImageDataset['excluded'] = [];
  const seen = new Set<string>();
  const seenIdentities = new Set<string>();
  for (const frame of frames) {
    const source = sourceById.get(frame.sourceId);
    const key = frameIdentity(frame);
    const matchingEvents = eventsByFrame.get(key) ?? [];
    const cardKeys = new Set(matchingEvents.map(event => event.cardKey?.trim()).filter(Boolean));
    const event = matchingEvents[0];
    let reason = '';
    if (!source) reason = 'unknown-source';
    else if (!frame.imagePath.trim()) reason = 'missing-image-path';
    else if (!Number.isSafeInteger(frame.timestampMs) || frame.timestampMs < 0) reason = 'invalid-timestamp';
    else if (cardKeys.size > 1) reason = 'conflicting-human-card-labels';
    else if (!event) reason = 'no-exact-human-verified-card-label';
    else if (!event.cardKey?.trim()) reason = 'missing-card-key';
    else if (seen.has(frame.id)) reason = 'duplicate-frame-id';
    else if (seenIdentities.has(key)) reason = 'duplicate-frame-identity';
    if (reason) { excluded.push({ frameId: frame.id, reason }); continue; }
    seen.add(frame.id);
    seenIdentities.add(key);
    examples.push({
      ...frame,
      videoId: source!.videoId,
      cardKey: event!.cardKey!,
      annotation: 'human-verified'
    });
  }
  return { schemaVersion: 1, createdAt: new Date().toISOString(), examples, excluded };
}

export type VideoDatasetSplit = { train: CardImageExample[]; test: CardImageExample[]; trainVideos: string[]; testVideos: string[] };

/** Deterministic source-video split: all frames from one video stay in one partition. */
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
