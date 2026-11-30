import { datasetRecordIdentity, type DatasetExclusion, type DatasetImageRecord } from './dataset-schema';

export type CardCoverage = { cardKey: string; count: number; videoCount: number; matchCount: number };
export type VideoCoverage = { videoHash: string; count: number; cardCount: number; matchCount: number };
export type MatchCoverage = { videoHash: string; matchId: string; count: number };
export type DuplicateImageGroup = { imageSha256: string; recordIds: string[] };

export type DatasetQualityReport = {
  totalRecords: number;
  cardCount: number;
  videoCount: number;
  matchCount: number;
  perCard: CardCoverage[];
  perVideo: VideoCoverage[];
  perMatch: MatchCoverage[];
  imbalance: { minCount: number; maxCount: number; ratio: number };
  dominantVideo: { videoHash: string; share: number } | null;
  duplicateImages: DuplicateImageGroup[];
  excludedByReason: Record<string, number>;
  missingLabels: number;
  missingVideoIdentity: number;
  missingMatchIdentity: number;
  warnings: string[];
  blockers: string[];
};

export type QualityOptions = {
  imbalanceRatioLimit?: number;
  dominantShareLimit?: number;
  minCards?: number;
  minRecords?: number;
};

const round = (value: number): number => Math.round(value * 1000) / 1000;

/**
 * Summarizes what a real image dataset actually contains. Counts are facts about
 * the stored records; nothing here estimates model accuracy.
 */
export function assessDatasetQuality(
  records: DatasetImageRecord[],
  excluded: DatasetExclusion[] = [],
  options: QualityOptions = {}
): DatasetQualityReport {
  const imbalanceRatioLimit = options.imbalanceRatioLimit ?? 4;
  const dominantShareLimit = options.dominantShareLimit ?? 0.6;
  const minCards = options.minCards ?? 2;
  const minRecords = options.minRecords ?? 1;

  const perCardMap = new Map<string, { count: number; videos: Set<string>; matches: Set<string> }>();
  const perVideoMap = new Map<string, { count: number; cards: Set<string>; matches: Set<string> }>();
  const perMatchMap = new Map<string, { videoHash: string; matchId: string; count: number }>();
  const imageHashes = new Map<string, string[]>();
  let missingLabels = 0;
  let missingVideoIdentity = 0;
  let missingMatchIdentity = 0;

  for (const record of records) {
    const cardKey = typeof record.cardKey === 'string' ? record.cardKey.trim() : '';
    if (!cardKey) { missingLabels += 1; continue; }
    if (typeof record.videoHash !== 'string' || !record.videoHash) { missingVideoIdentity += 1; continue; }
    if (typeof record.matchId !== 'string' || !record.matchId.trim()) { missingMatchIdentity += 1; continue; }

    const matchIdentity = JSON.stringify([record.videoHash, record.matchId.trim()]);
    const card = perCardMap.get(cardKey) ?? { count: 0, videos: new Set<string>(), matches: new Set<string>() };
    card.count += 1;
    card.videos.add(record.videoHash);
    card.matches.add(matchIdentity);
    perCardMap.set(cardKey, card);

    const video = perVideoMap.get(record.videoHash) ?? { count: 0, cards: new Set<string>(), matches: new Set<string>() };
    video.count += 1;
    video.cards.add(cardKey);
    video.matches.add(record.matchId.trim());
    perVideoMap.set(record.videoHash, video);

    const match = perMatchMap.get(matchIdentity) ?? { videoHash: record.videoHash, matchId: record.matchId.trim(), count: 0 };
    match.count += 1;
    perMatchMap.set(matchIdentity, match);

    const ids = imageHashes.get(record.imageSha256) ?? [];
    ids.push(record.id);
    imageHashes.set(record.imageSha256, ids);
  }

  const perCard = [...perCardMap.entries()]
    .map(([cardKey, value]) => ({
      cardKey,
      count: value.count,
      videoCount: value.videos.size,
      matchCount: value.matches.size
    }))
    .sort((left, right) => right.count - left.count || left.cardKey.localeCompare(right.cardKey));
  const perVideo = [...perVideoMap.entries()]
    .map(([videoHash, value]) => ({ videoHash, count: value.count, cardCount: value.cards.size, matchCount: value.matches.size }))
    .sort((left, right) => right.count - left.count || left.videoHash.localeCompare(right.videoHash));
  const perMatch = [...perMatchMap.values()].sort((left, right) =>
    left.videoHash.localeCompare(right.videoHash) || left.matchId.localeCompare(right.matchId));

  const counts = perCard.map(card => card.count);
  const minCount = counts.length ? Math.min(...counts) : 0;
  const maxCount = counts.length ? Math.max(...counts) : 0;
  const dominant = perVideo[0] ?? null;
  const excludedByReason: Record<string, number> = {};
  for (const item of excluded) excludedByReason[item.reason] = (excludedByReason[item.reason] ?? 0) + 1;

  const duplicateImages = [...imageHashes.entries()]
    .filter(([, ids]) => ids.length > 1)
    .map(([imageSha256, recordIds]) => ({ imageSha256, recordIds: recordIds.slice().sort() }))
    .sort((left, right) => left.imageSha256.localeCompare(right.imageSha256));

  const warnings: string[] = [];
  const blockers: string[] = [];
  if (records.length < minRecords) blockers.push('Eğitim için en az bir geçerli görüntü kaydı gerekli.');
  if (perCard.length < minCards) blockers.push(`En az ${minCards} farklı kart sınıfı gerekli.`);
  if (perVideo.length < 2) blockers.push('Video bazlı bağımsız değerlendirme için en az iki farklı video gerekli.');
  if (minCount > 0 && maxCount / minCount > imbalanceRatioLimit) {
    warnings.push(`Kart sınıfları arasında dengesizlik yüksek (en çok/en az: ${round(maxCount / minCount)}x).`);
  }
  if (dominant && records.length > 0 && dominant.count / records.length > dominantShareLimit) {
    warnings.push(`Tek bir video veri setinin %${Math.round((dominant.count / records.length) * 100)} kadarını oluşturuyor; çeşitlilik düşük.`);
  }
  for (const card of perCard) {
    if (card.videoCount < 2) warnings.push(`${card.cardKey}: yalnızca ${card.videoCount} videoda örneği var.`);
  }
  if (duplicateImages.length) warnings.push(`${duplicateImages.length} görüntü birden fazla kayıtta aynı piksel içeriğiyle tekrar ediyor.`);
  if (missingLabels) blockers.push(`${missingLabels} kayıtta kart etiketi eksik.`);
  if (missingVideoIdentity) blockers.push(`${missingVideoIdentity} kayıtta video kimliği eksik.`);
  if (missingMatchIdentity) blockers.push(`${missingMatchIdentity} kayıtta maç kimliği eksik.`);

  return {
    totalRecords: records.length,
    cardCount: perCard.length,
    videoCount: perVideo.length,
    matchCount: perMatch.length,
    perCard,
    perVideo,
    perMatch,
    imbalance: { minCount, maxCount, ratio: minCount > 0 ? round(maxCount / minCount) : 0 },
    dominantVideo: dominant && records.length ? { videoHash: dominant.videoHash, share: round(dominant.count / records.length) } : null,
    duplicateImages,
    excludedByReason,
    missingLabels,
    missingVideoIdentity,
    missingMatchIdentity,
    warnings,
    blockers
  };
}

export type DatasetSplitReport = {
  train: DatasetImageRecord[];
  validation: DatasetImageRecord[];
  test: DatasetImageRecord[];
  trainVideos: string[];
  validationVideos: string[];
  testVideos: string[];
  trainMatches: string[];
  validationMatches: string[];
  testMatches: string[];
  eligible: boolean;
  blockers: string[];
  /** Matches present in both partitions; must always be empty. */
  leakage: string[];
};

export type SplitOptions = { validationShare?: number; testShare?: number };

/**
 * Deterministic video-held-out split. Every frame, slot and match of one source
 * video lands in exactly one partition, so near-duplicate frames cannot leak from
 * training into evaluation.
 */
export function splitDatasetByVideo(records: DatasetImageRecord[], options: SplitOptions = {}): DatasetSplitReport {
  const validationShare = options.validationShare ?? 0.2;
  const testShare = options.testShare ?? 0.3;
  const empty: DatasetSplitReport = {
    train: [], validation: [], test: [], trainVideos: [], validationVideos: [], testVideos: [], trainMatches: [], validationMatches: [], testMatches: [],
    eligible: false, blockers: [], leakage: []
  };
  if (!Number.isFinite(validationShare) || validationShare < 0 || validationShare >= 1 || !Number.isFinite(testShare) || testShare <= 0 || testShare >= 1 || validationShare + testShare >= 1) {
    return { ...empty, blockers: ['Validation ve test oranları 0 ile 1 arasında olmalı; toplamları 1’den küçük olmalı.'] };
  }
  const videos = [...new Set(records.map(record => record.videoHash))].sort();
  if (videos.length < 2) {
    return { ...empty, blockers: ['Video bazlı bölme için en az iki farklı video gerekli.'] };
  }

  const validationCount = validationShare > 0 && videos.length >= 3 ? Math.max(1, Math.round(videos.length * validationShare)) : 0;
  const testCount = Math.max(1, Math.min(videos.length - validationCount - 1, Math.round(videos.length * testShare)));
  const validationVideos = new Set(videos.slice(0, validationCount));
  const testVideos = new Set(videos.slice(validationCount, validationCount + testCount));
  const train = records.filter(record => !validationVideos.has(record.videoHash) && !testVideos.has(record.videoHash));
  const validation = records.filter(record => validationVideos.has(record.videoHash));
  const test = records.filter(record => testVideos.has(record.videoHash));
  const matchKeys = (items: DatasetImageRecord[]): string[] =>
    [...new Set(items.map(item => JSON.stringify([item.videoHash, item.matchId.trim()])))].sort();
  const trainMatches = matchKeys(train);
  const validationMatches = matchKeys(validation);
  const testMatches = matchKeys(test);
  const partitions = [trainMatches, validationMatches, testMatches];
  const leakage = partitions.flatMap((partition, index) => partition.filter(key => partitions.some((other, otherIndex) => otherIndex > index && other.includes(key))));

  const blockers: string[] = [];
  if (!train.length) blockers.push('Eğitim bölümünde görüntü yok.');
  if (validationShare > 0 && !validation.length) blockers.push('Validation bölümünde görüntü yok.');
  if (!test.length) blockers.push('Test bölümünde görüntü yok.');
  if (leakage.length) blockers.push('Aynı maçtan görüntüler farklı bölümlere dağılmış.');

  return {
    train,
    validation,
    test,
    trainVideos: [...new Set(train.map(item => item.videoHash))].sort(),
    validationVideos: [...new Set(validation.map(item => item.videoHash))].sort(),
    testVideos: [...new Set(test.map(item => item.videoHash))].sort(),
    trainMatches,
    validationMatches,
    testMatches,
    eligible: blockers.length === 0,
    blockers,
    leakage
  };
}

/** Convenience: records whose identity collides but whose labels disagree. */
export function findConflictingIdentities(records: DatasetImageRecord[]): string[] {
  const byIdentity = new Map<string, string>();
  const conflicts: string[] = [];
  for (const record of records) {
    const identity = datasetRecordIdentity(record);
    const card = byIdentity.get(identity);
    if (card !== undefined && card !== record.cardKey) conflicts.push(identity);
    else byIdentity.set(identity, record.cardKey);
  }
  return conflicts;
}
