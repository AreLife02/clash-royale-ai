import { datasetRecordIdentity, validateDatasetRecord, type DatasetImageRecord } from './dataset-schema';
import { sha256Hex, SHA256_HEX } from './sha256';

export type FeatureValidationCode =
  | 'invalid-record'
  | 'image-integrity-failed'
  | 'label-conflict'
  | 'reference-data-contradiction'
  | 'duplicate-record'
  | 'video-overlap'
  | 'source-frame-overlap'
  | 'crop-overlap'
  | 'image-overlap'
  | 'invalid-reference-video-hashes';

export type FeatureValidationIssue = {
  code: FeatureValidationCode;
  message: string;
  recordIds: string[];
  blocking: boolean;
};

export type ImageIntegrityResult =
  | { valid: true; actualSha256: string }
  | { valid: false; code: 'image-integrity-failed'; reason: 'invalid-bytes' | 'byte-count-mismatch' | 'hash-mismatch'; actualSha256?: string };

/** A source frame is identified by its full-frame bytes, scoped to the observed player's hand. */
function canonicalFrameIdentity(record: Pick<DatasetImageRecord, 'sourceFrameSha256' | 'player'>): string {
  return JSON.stringify([record.sourceFrameSha256, record.player]);
}

function cropIdentity(record: DatasetImageRecord): string {
  return JSON.stringify([
    record.sourceFrameSha256,
    record.pixelCrop.x, record.pixelCrop.y, record.pixelCrop.width, record.pixelCrop.height,
    record.pixelCrop.imageWidth, record.pixelCrop.imageHeight
  ]);
}

function addToIndex(index: Map<string, DatasetImageRecord[]>, key: string, record: DatasetImageRecord): void {
  const values = index.get(key);
  if (values) values.push(record);
  else index.set(key, [record]);
}

function collisionIssues(
  records: readonly DatasetImageRecord[],
  keyOf: (record: DatasetImageRecord) => string,
  code: FeatureValidationCode,
  message: string,
  onlyDifferentLabels = false
): FeatureValidationIssue[] {
  const index = new Map<string, DatasetImageRecord[]>();
  for (const record of records) addToIndex(index, keyOf(record), record);
  const issues: FeatureValidationIssue[] = [];
  for (const [key, values] of index) {
    if (!key || values.length < 2) continue;
    if (onlyDifferentLabels && new Set(values.map(value => value.cardKey)).size < 2) continue;
    issues.push({
      code,
      message,
      recordIds: [...new Set(values.map(value => value.id))].sort(),
      blocking: true
    });
  }
  return issues;
}

/** Stable identity of the source frame, deliberately independent of crop/session/image identity. */
export function datasetSourceFrameIdentity(record: DatasetImageRecord): string {
  return canonicalFrameIdentity(record);
}

/** Conflicting card labels on one source frame are a global blocker, even when crops differ. */
export function findLabelConflicts(records: readonly DatasetImageRecord[]): FeatureValidationIssue[] {
  return collisionIssues(
    records,
    canonicalFrameIdentity,
    'label-conflict',
    'Aynı kaynak kare için birden fazla kart etiketi bulundu.',
    true
  );
}

/** Detects repeated record IDs and repeated image-example identities. */
export function findDuplicateRecords(records: readonly DatasetImageRecord[]): FeatureValidationIssue[] {
  const issues = collisionIssues(records, record => record.id, 'duplicate-record', 'Yinelenen kayıt kimliği bulundu.');
  issues.push(...collisionIssues(
    records,
    datasetRecordIdentity,
    'duplicate-record',
    'Aynı video/kare/oturum/zaman/yuva örneği birden fazla kez bulundu.'
  ));
  return issues;
}

/** Reference-video hashes must be explicitly present, non-empty and valid; malformed input fails closed. */
export function validateReferenceVideoHashes(value: unknown): { valid: true; hashes: ReadonlySet<string> } | { valid: false; issue: FeatureValidationIssue } {
  if (!Array.isArray(value) || value.length === 0 ||
      !value.every(hash => typeof hash === 'string' && SHA256_HEX.test(hash))) {
    return {
      valid: false,
      issue: {
        code: 'invalid-reference-video-hashes',
        message: 'Referans video hash listesi boş veya geçersiz; veri sızıntısı kontrolü devre dışı bırakılamaz.',
        recordIds: [],
        blocking: true
      }
    };
  }
  const hashes = new Set<string>(value);
  if (hashes.size !== value.length) {
    return {
      valid: false,
      issue: {
        code: 'invalid-reference-video-hashes',
        message: 'Referans video hash listesinde yinelenen değer var.',
        recordIds: [],
        blocking: true
      }
    };
  }
  return { valid: true, hashes };
}

/** Compare held-out records with reference records and report all known leakage paths. */
export function findReferenceOverlaps(
  evaluationRecords: readonly DatasetImageRecord[],
  referenceRecords: readonly DatasetImageRecord[],
  referenceVideoHashes: unknown
): FeatureValidationIssue[] {
  const hashValidation = validateReferenceVideoHashes(referenceVideoHashes);
  if (!hashValidation.valid) return [hashValidation.issue];

  const issues: FeatureValidationIssue[] = [];
  const referenceVideos = hashValidation.hashes;
  const bySourceFrame = new Map<string, DatasetImageRecord[]>([]);
  const bySourceFrameHash = new Map<string, DatasetImageRecord[]>([]);
  const byImageHash = new Map<string, DatasetImageRecord[]>([]);
  const byCrop = new Map<string, DatasetImageRecord[]>([]);
  for (const record of referenceRecords) {
    addToIndex(bySourceFrame, canonicalFrameIdentity(record), record);
    addToIndex(bySourceFrameHash, record.sourceFrameSha256, record);
    addToIndex(byImageHash, record.imageSha256, record);
    addToIndex(byCrop, cropIdentity(record), record);
  }

  for (const record of evaluationRecords) {
    const overlaps: Array<[FeatureValidationCode, DatasetImageRecord[], string]> = [
      ['source-frame-overlap', bySourceFrame.get(canonicalFrameIdentity(record)) ?? [], 'Değerlendirme ve referans verisi aynı kaynak kareyi içeriyor.'],
      ['source-frame-overlap', bySourceFrameHash.get(record.sourceFrameSha256) ?? [], 'Değerlendirme ve referans verisi aynı kaynak kare görüntüsünü içeriyor.'],
      ['image-overlap', byImageHash.get(record.imageSha256) ?? [], 'Değerlendirme görüntüsü referans görüntüsüyle aynı.'],
      ['crop-overlap', byCrop.get(cropIdentity(record)) ?? [], 'Değerlendirme kırpması referans kırpmasıyla aynı.']
    ];
    for (const [code, matches, message] of overlaps) {
      for (const match of matches) {
        issues.push({ code, message, recordIds: [record.id, match.id].sort(), blocking: true });
      }
    }
    if (referenceVideos.has(record.videoHash)) {
      issues.push({
        code: 'video-overlap',
        message: 'Değerlendirme videosu referans video listesinde de bulunuyor.',
        recordIds: [record.id],
        blocking: true
      });
    }
  }
  return deduplicateIssues(issues);
}

/** Structural and image-byte integrity checks are intentionally separate from JPEG decoding. */
export async function verifyDatasetImageIntegrity(
  record: DatasetImageRecord,
  bytes: Uint8Array
): Promise<ImageIntegrityResult> {
  if (!(bytes instanceof Uint8Array)) return { valid: false, code: 'image-integrity-failed', reason: 'invalid-bytes' };
  if (bytes.byteLength !== record.imageBytes) return { valid: false, code: 'image-integrity-failed', reason: 'byte-count-mismatch' };
  const actualSha256 = await sha256Hex(bytes);
  if (actualSha256 !== record.imageSha256) {
    return { valid: false, code: 'image-integrity-failed', reason: 'hash-mismatch', actualSha256 };
  }
  return { valid: true, actualSha256 };
}

export function validateFeatureRecord(record: unknown): string[] {
  return validateDatasetRecord(record);
}

function deduplicateIssues(issues: FeatureValidationIssue[]): FeatureValidationIssue[] {
  const seen = new Set<string>();
  return issues.filter(issue => {
    const key = JSON.stringify([issue.code, issue.recordIds, issue.message]);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** Cross-record contradiction and duplicate checks used before any metric is calculated. */
export function validateFeatureRecords(records: readonly DatasetImageRecord[]): FeatureValidationIssue[] {
  const issues = [
    ...findLabelConflicts(records),
    ...findDuplicateRecords(records),
    ...collisionIssues(
      records,
      record => record.videoHash,
      'reference-data-contradiction',
      'Aynı video hash farklı kaynak kayıtlarıyla çakışıyor.'
    ).filter(issue => new Set(records.filter(record => issue.recordIds.includes(record.id)).map(record => record.sourceId)).size > 1),
    ...collisionIssues(
      records,
      record => record.imageSha256,
      'reference-data-contradiction',
      'Aynı JPEG hash değeri farklı kart etiketleriyle eşleşiyor.',
      true
    )
  ];
  return deduplicateIssues(issues);
}
