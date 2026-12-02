import {
  DATASET_SCHEMA_VERSION, MAX_DATASET_RECORDS, datasetRecordIdentity, looksLikeJpeg, validateDatasetRecord,
  type DatasetImageRecord
} from './dataset-schema';
import { SHA256_HEX, sha256Hex } from './sha256';
import { createZip, readZip, type ZipInputEntry } from './zip';
import { buildDatasetVideoMetadata, validateDatasetVideoMetadata, type DatasetVideoMetadata } from './dataset-metadata';

export const DATASET_PACKAGE_KIND = 'clash-royale-ai.card-images';
export const MANIFEST_FILE = 'manifest.json';
export const README_FILE = 'README.txt';

export type DatasetManifest = {
  kind: typeof DATASET_PACKAGE_KIND;
  schemaVersion: 2;
  exportedAt: string;
  recordCount: number;
  records: DatasetImageRecord[];
  /** Image file path → SHA-256, duplicated from the records for explicit integrity checks. */
  imageHashes: Record<string, string>;
  /** One auditable source summary per local video hash. */
  videoMetadata: DatasetVideoMetadata[];
};

export type DatasetPackage = { zip: Uint8Array; manifest: DatasetManifest };

const README = [
  'Clash Royale AI · İnsan doğrulamalı kart eli görüntü veri seti',
  '',
  'Bu paket gerçek maç karelerinden kırpılmış kart görüntülerini içerir.',
  'Her görüntü, insan tarafından "kart elde görünüyor" diye etiketlenmiş bir',
  'yuva gözleminden üretilmiştir. Kart oynama olaylarıyla karıştırılmamalıdır.',
  '',
  'manifest.json her görüntünün video SHA-256 kimliğini, kare çıkarma oturumunu,',
  'kare dosyasını, zaman damgasını, kart yuvasını, kırpma koordinatlarını ve',
  'görüntü SHA-256 özetini içerir. Dosya adları tek başına kimlik değildir.',
  '',
  'Aynı videodan gelen kareler eğitim ve test bölümlerine birlikte atanmalıdır.',
  'Bu paket henüz eğitilmiş bir model değildir; doğruluk veya kazanma oranı iddiası yoktur.'
].join('\n');

/** Builds a self-contained ZIP with manifest, README and the real JPEG bytes. */
export async function buildDatasetPackage(
  records: DatasetImageRecord[],
  images: Map<string, Uint8Array>,
  exportedAt = new Date().toISOString(),
  videoMetadata = buildDatasetVideoMetadata(records)
): Promise<DatasetPackage> {
  if (!Number.isFinite(Date.parse(exportedAt))) throw new Error('Dışa aktarma zamanı geçersiz.');
  if (records.length > MAX_DATASET_RECORDS) throw new RangeError('Veri seti kayıt sınırını aşıyor.');
  const metadataErrors = validateDatasetVideoMetadata(videoMetadata);
  if (metadataErrors.length) throw new Error(`Video metadata geçersiz: ${metadataErrors.join(' ')}`);
  const imageHashes: Record<string, string> = {};
  const entries: ZipInputEntry[] = [];
  const modifiedAt = new Date(exportedAt);

  for (const record of records) {
    const problems = validateDatasetRecord(record);
    if (problems.length) throw new Error(`Geçersiz kayıt (${record.id}): ${problems.join(' ')}`);
    const bytes = images.get(record.id);
    if (!bytes) throw new Error(`Kayıt için görüntü verisi yok: ${record.id}`);
    if (bytes.length !== record.imageBytes) throw new Error(`Görüntü boyutu kayıtla eşleşmiyor: ${record.id}`);
    if (!looksLikeJpeg(bytes)) throw new Error(`Görüntü JPEG biçiminde değil: ${record.id}`);
    const digest = await sha256Hex(bytes);
    if (digest !== record.imageSha256) throw new Error(`Görüntü SHA-256 özeti kayıtla eşleşmiyor: ${record.id}`);
    if (imageHashes[record.imageFile]) throw new Error(`Aynı görüntü dosyası iki kayıtta kullanılmış: ${record.imageFile}`);
    imageHashes[record.imageFile] = digest;
    entries.push({ name: record.imageFile, data: bytes, modifiedAt });
  }

  const manifest: DatasetManifest = {
    kind: DATASET_PACKAGE_KIND,
    schemaVersion: DATASET_SCHEMA_VERSION,
    exportedAt,
    recordCount: records.length,
    records,
    imageHashes,
    videoMetadata
  };
  const encoder = new TextEncoder();
  const zip = createZip([
    { name: MANIFEST_FILE, data: encoder.encode(JSON.stringify(manifest, null, 2)), modifiedAt },
    { name: README_FILE, data: encoder.encode(README), modifiedAt },
    ...entries
  ]);
  return { zip, manifest };
}

export type DatasetPackageParseResult = {
  records: DatasetImageRecord[];
  /** Verified JPEG bytes keyed by record id, so an imported set can be re-exported. */
  images: Map<string, Uint8Array>;
  errors: string[];
  warnings: string[];
  manifest?: DatasetManifest;
};

function parseManifest(raw: Uint8Array): { manifest?: DatasetManifest; errors: string[] } {
  let payload: unknown;
  try {
    payload = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(raw));
  } catch {
    return { errors: ['manifest.json okunamadı.'] };
  }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return { errors: ['Manifest bir nesne değil.'] };
  const manifest = payload as Record<string, unknown>;
  const errors: string[] = [];
  if (manifest.kind !== DATASET_PACKAGE_KIND) errors.push('Bu paket Clash Royale kart görüntü veri seti değil.');
  if (manifest.schemaVersion !== DATASET_SCHEMA_VERSION) errors.push('Desteklenmeyen veri seti şema sürümü.');
  if (typeof manifest.exportedAt !== 'string' || !Number.isFinite(Date.parse(manifest.exportedAt))) errors.push('Dışa aktarma zamanı geçersiz.');
  if (!Array.isArray(manifest.records)) errors.push('Manifest kayıt listesi eksik.');
  else if (manifest.records.length > MAX_DATASET_RECORDS) errors.push('Manifest kayıt sınırını aşıyor.');
  if (manifest.recordCount !== (Array.isArray(manifest.records) ? manifest.records.length : -1)) {
    errors.push('Kayıt sayısı manifest içeriğiyle eşleşmiyor.');
  }
  if (!manifest.imageHashes || typeof manifest.imageHashes !== 'object' || Array.isArray(manifest.imageHashes)) {
    errors.push('Görüntü özet listesi eksik.');
  }
  if (manifest.videoMetadata !== undefined) {
    errors.push(...validateDatasetVideoMetadata(manifest.videoMetadata).map(error => `Video metadata: ${error}`));
  }
  if (errors.length) return { errors };
  const records = manifest.records as DatasetImageRecord[];
  const videoMetadata = manifest.videoMetadata === undefined
    ? buildDatasetVideoMetadata(records)
    : manifest.videoMetadata as DatasetVideoMetadata[];
  return { manifest: { ...(manifest as unknown as DatasetManifest), videoMetadata }, errors: [] };
}

/**
 * Reads and fully verifies an imported package. Every record must have its image,
 * matching byte size and SHA-256 digest, and valid JPEG bytes. A single problem
 * rejects the whole package so a partial import can never corrupt local data.
 */
export async function parseDatasetPackage(zip: Uint8Array): Promise<DatasetPackageParseResult> {
  const archive = readZip(zip);
  if (archive.errors.length) return { records: [], images: new Map(), errors: archive.errors, warnings: [] };
  const entries = new Map(archive.entries.map(entry => [entry.name, entry.data]));
  const manifestBytes = entries.get(MANIFEST_FILE);
  if (!manifestBytes) return { records: [], images: new Map(), errors: ['Paket içinde manifest.json yok.'], warnings: [] };
  const { manifest, errors: manifestErrors } = parseManifest(manifestBytes);
  if (!manifest || manifestErrors.length) return { records: [], images: new Map(), errors: manifestErrors, warnings: [] };

  const errors: string[] = [];
  const warnings: string[] = [];
  const records: DatasetImageRecord[] = [];
  const images = new Map<string, Uint8Array>();
  const identities = new Set<string>();
  const recordIds = new Set<string>();
  const referenced = new Set<string>([MANIFEST_FILE, README_FILE]);

  for (const [index, record] of manifest.records.entries()) {
    const problems = validateDatasetRecord(record);
    if (problems.length) {
      errors.push(`Kayıt ${index + 1}: ${problems.join(' ')}`);
      continue;
    }
    if (recordIds.has(record.id)) { errors.push(`Yinelenen kayıt kimliği: ${record.id}`); continue; }
    recordIds.add(record.id);
    const identity = datasetRecordIdentity(record);
    if (identities.has(identity)) { errors.push(`Aynı kare ve yuva iki kez paketlenmiş: ${record.id}`); continue; }
    identities.add(identity);

    const declaredHash = manifest.imageHashes[record.imageFile];
    if (typeof declaredHash !== 'string' || !SHA256_HEX.test(declaredHash)) {
      errors.push(`Görüntü özeti manifestte eksik: ${record.imageFile}`);
      continue;
    }
    if (declaredHash !== record.imageSha256) {
      errors.push(`Manifest özeti kayıtla uyuşmuyor: ${record.imageFile}`);
      continue;
    }
    const image = entries.get(record.imageFile);
    if (!image) { errors.push(`Görüntü dosyası eksik: ${record.imageFile}`); continue; }
    if (image.length !== record.imageBytes) { errors.push(`Görüntü boyutu değiştirilmiş: ${record.imageFile}`); continue; }
    if (!looksLikeJpeg(image)) { errors.push(`Görüntü JPEG değil: ${record.imageFile}`); continue; }
    const digest = await sha256Hex(image);
    if (digest !== record.imageSha256) { errors.push(`Görüntü SHA-256 özeti değiştirilmiş: ${record.imageFile}`); continue; }
    referenced.add(record.imageFile);
    records.push(record);
    images.set(record.id, image);
  }

  const unreferenced = archive.entries
    .map(entry => entry.name)
    .filter(name => !referenced.has(name));
  if (unreferenced.length) warnings.push(`${unreferenced.length} kullanılmayan dosya paketten yok sayıldı.`);

  if (errors.length) return { records: [], images: new Map(), errors, warnings, manifest };
  return { records, images, errors: [], warnings, manifest };
}

export type DatasetMergeReport = {
  records: DatasetImageRecord[];
  added: number;
  replaced: number;
  skipped: number;
  errors: string[];
};

/**
 * Merges records without mutating existing data on conflict. Exact duplicates
 * are skipped. A human correction may replace the crop for the same card/frame
 * slot, while a different card label remains a hard conflict.
 */
export function mergeDatasetRecords(
  existing: DatasetImageRecord[],
  incoming: DatasetImageRecord[]
): DatasetMergeReport {
  const byIdentity = new Map<string, DatasetImageRecord>();
  for (const record of existing) byIdentity.set(datasetRecordIdentity(record), record);

  const errors: string[] = [];
  let added = 0;
  let replaced = 0;
  let skipped = 0;
  for (const record of incoming) {
    const identity = datasetRecordIdentity(record);
    const previous = byIdentity.get(identity);
    if (previous) {
      if (previous.id === record.id && previous.cardKey === record.cardKey && previous.imageSha256 === record.imageSha256) {
        skipped += 1;
      } else if (previous.cardKey === record.cardKey) {
        // Never let an older exported crop overwrite a later human correction.
        if (Date.parse(record.verifiedAt) > Date.parse(previous.verifiedAt)) {
          byIdentity.set(identity, record);
          replaced += 1;
        } else {
          skipped += 1;
        }
      } else {
        errors.push(`Aynı kare ve yuva için çakışan etiket: ${record.frameFileName} (${record.cardKey} / ${previous.cardKey})`);
      }
      continue;
    }
    byIdentity.set(identity, record);
    added += 1;
  }
  if (errors.length) return { records: existing, added: 0, replaced: 0, skipped: 0, errors };
  const records = [...byIdentity.values()].sort((left, right) =>
    left.timestampMs - right.timestampMs || left.id.localeCompare(right.id));
  return { records, added, replaced, skipped, errors: [] };
}
