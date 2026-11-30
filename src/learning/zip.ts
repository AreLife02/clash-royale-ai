/**
 * Minimal ZIP reader/writer using the "stored" (no compression) method.
 *
 * Training packages mostly contain already-compressed JPEG files, so storing them
 * keeps the format simple and dependency-free while still producing a normal .zip
 * that every archive tool can open. The reader is deliberately strict: it rejects
 * encrypted entries, unsupported methods, unsafe names, oversized archives and
 * CRC mismatches instead of silently accepting damaged data.
 */

export type ZipInputEntry = { name: string; data: Uint8Array; modifiedAt?: Date };
export type ZipReadEntry = { name: string; data: Uint8Array };
export type ZipReadResult = { entries: ZipReadEntry[]; errors: string[] };

export const MAX_ZIP_ENTRIES = 5000;
export const MAX_ZIP_ENTRY_BYTES = 64 * 1024 * 1024;
export const MAX_ZIP_TOTAL_BYTES = 512 * 1024 * 1024;
const MAX_NAME_BYTES = 200;

const LOCAL_SIGNATURE = 0x04034b50;
const CENTRAL_SIGNATURE = 0x02014b50;
const END_SIGNATURE = 0x06054b50;
const FLAG_UTF8 = 0x0800;
const METHOD_STORED = 0;

let crcTable: Uint32Array | null = null;

function getCrcTable(): Uint32Array {
  if (crcTable) return crcTable;
  const table = new Uint32Array(256);
  for (let index = 0; index < 256; index += 1) {
    let value = index;
    for (let bit = 0; bit < 8; bit += 1) {
      value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    }
    table[index] = value >>> 0;
  }
  crcTable = table;
  return table;
}

export function crc32(data: Uint8Array): number {
  const table = getCrcTable();
  let crc = 0xffffffff;
  for (let index = 0; index < data.length; index += 1) {
    crc = table[(crc ^ data[index]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

const encoder = new TextEncoder();

/** Rejects absolute paths, traversal segments, backslashes and control characters. */
export function isValidZipEntryName(name: string): boolean {
  if (typeof name !== 'string' || !name.length || name.length > MAX_NAME_BYTES) return false;
  if (encoder.encode(name).length > MAX_NAME_BYTES) return false;
  if (name.startsWith('/') || name.includes('\\')) return false;
  if (/[\u0000-\u001f\u007f]/.test(name)) return false;
  const segments = name.split('/');
  if (segments.some(segment => segment === '' || segment === '.' || segment === '..')) return false;
  return true;
}

function dosDateTime(date: Date | undefined): { time: number; date: number } {
  const safe = date && Number.isFinite(date.getTime()) ? date : new Date(2020, 0, 1);
  const year = Math.min(2107, Math.max(1980, safe.getFullYear()));
  return {
    time: (safe.getHours() << 11) | (safe.getMinutes() << 5) | Math.floor(safe.getSeconds() / 2),
    date: ((year - 1980) << 9) | ((safe.getMonth() + 1) << 5) | safe.getDate()
  };
}

class ByteWriter {
  private readonly parts: Uint8Array[] = [];
  length = 0;

  u16(value: number): void {
    const buffer = new Uint8Array(2);
    new DataView(buffer.buffer).setUint16(0, value & 0xffff, true);
    this.push(buffer);
  }

  u32(value: number): void {
    const buffer = new Uint8Array(4);
    new DataView(buffer.buffer).setUint32(0, value >>> 0, true);
    this.push(buffer);
  }

  bytes(value: Uint8Array): void {
    this.push(value);
  }

  private push(value: Uint8Array): void {
    this.parts.push(value);
    this.length += value.length;
  }

  concat(): Uint8Array {
    const result = new Uint8Array(this.length);
    let offset = 0;
    for (const part of this.parts) {
      result.set(part, offset);
      offset += part.length;
    }
    return result;
  }
}

/** Builds a stored-method ZIP archive. Throws on unsafe or duplicate entry names. */
export function createZip(entries: ZipInputEntry[]): Uint8Array {
  if (!Array.isArray(entries) || entries.length > MAX_ZIP_ENTRIES) {
    throw new RangeError(`ZIP en fazla ${MAX_ZIP_ENTRIES} dosya içerebilir.`);
  }
  const names = new Set<string>();
  let totalBytes = 0;
  for (const entry of entries) {
    if (!isValidZipEntryName(entry.name)) throw new Error(`Geçersiz ZIP dosya adı: ${String(entry.name)}`);
    if (names.has(entry.name)) throw new Error(`Yinelenen ZIP dosya adı: ${entry.name}`);
    names.add(entry.name);
    if (!(entry.data instanceof Uint8Array)) throw new Error(`ZIP içeriği ikili veri olmalı: ${entry.name}`);
    if (entry.data.length > MAX_ZIP_ENTRY_BYTES) throw new RangeError(`ZIP dosyası çok büyük: ${entry.name}`);
    totalBytes += entry.data.length;
  }
  if (totalBytes > MAX_ZIP_TOTAL_BYTES) throw new RangeError('ZIP toplam boyutu sınırı aşıyor.');

  const writer = new ByteWriter();
  const central: Array<{ name: Uint8Array; crc: number; size: number; offset: number; time: number; date: number }> = [];

  for (const entry of entries) {
    const name = encoder.encode(entry.name);
    const { time, date } = dosDateTime(entry.modifiedAt);
    const crc = crc32(entry.data);
    const offset = writer.length;
    writer.u32(LOCAL_SIGNATURE);
    writer.u16(20);
    writer.u16(FLAG_UTF8);
    writer.u16(METHOD_STORED);
    writer.u16(time);
    writer.u16(date);
    writer.u32(crc);
    writer.u32(entry.data.length);
    writer.u32(entry.data.length);
    writer.u16(name.length);
    writer.u16(0);
    writer.bytes(name);
    writer.bytes(entry.data);
    central.push({ name, crc, size: entry.data.length, offset, time, date });
  }

  const centralOffset = writer.length;
  for (const entry of central) {
    writer.u32(CENTRAL_SIGNATURE);
    writer.u16(20);
    writer.u16(20);
    writer.u16(FLAG_UTF8);
    writer.u16(METHOD_STORED);
    writer.u16(entry.time);
    writer.u16(entry.date);
    writer.u32(entry.crc);
    writer.u32(entry.size);
    writer.u32(entry.size);
    writer.u16(entry.name.length);
    writer.u16(0);
    writer.u16(0);
    writer.u16(0);
    writer.u16(0);
    writer.u32(0);
    writer.u32(entry.offset);
    writer.bytes(entry.name);
  }
  const centralSize = writer.length - centralOffset;

  writer.u32(END_SIGNATURE);
  writer.u16(0);
  writer.u16(0);
  writer.u16(central.length);
  writer.u16(central.length);
  writer.u32(centralSize);
  writer.u32(centralOffset);
  writer.u16(0);

  return writer.concat();
}

function findEndRecord(view: DataView): number {
  const minimum = Math.max(0, view.byteLength - 22 - 0xffff);
  for (let offset = view.byteLength - 22; offset >= minimum; offset -= 1) {
    if (view.getUint32(offset, true) === END_SIGNATURE) return offset;
  }
  return -1;
}

function readName(bytes: Uint8Array): string | null {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
}

/** Parses a ZIP archive and verifies every stored entry. Any error rejects the whole archive. */
export function readZip(bytes: Uint8Array): ZipReadResult {
  const errors: string[] = [];
  const entries: ZipReadEntry[] = [];
  if (!(bytes instanceof Uint8Array) || bytes.length < 22) {
    return { entries: [], errors: ['Dosya geçerli bir ZIP arşivi değil.'] };
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const end = findEndRecord(view);
  if (end < 0) return { entries: [], errors: ['ZIP dizini bulunamadı.'] };

  const entryCount = view.getUint16(end + 10, true);
  const centralSize = view.getUint32(end + 12, true);
  const centralOffset = view.getUint32(end + 16, true);
  if (entryCount > MAX_ZIP_ENTRIES) return { entries: [], errors: ['ZIP dosya sayısı sınırı aşıyor.'] };
  if (centralOffset + centralSize > end) return { entries: [], errors: ['ZIP dizini dosya sınırlarının dışında.'] };

  const names = new Set<string>();
  let totalBytes = 0;
  let offset = centralOffset;

  for (let index = 0; index < entryCount; index += 1) {
    if (offset + 46 > end || view.getUint32(offset, true) !== CENTRAL_SIGNATURE) {
      errors.push('ZIP merkezi dizin kaydı bozuk.');
      break;
    }
    const flags = view.getUint16(offset + 8, true);
    const method = view.getUint16(offset + 10, true);
    const crc = view.getUint32(offset + 16, true);
    const compressedSize = view.getUint32(offset + 20, true);
    const uncompressedSize = view.getUint32(offset + 24, true);
    const nameLength = view.getUint16(offset + 28, true);
    const extraLength = view.getUint16(offset + 30, true);
    const commentLength = view.getUint16(offset + 32, true);
    const localOffset = view.getUint32(offset + 42, true);
    const nameEnd = offset + 46 + nameLength;

    if (nameEnd > end) { errors.push('ZIP dosya adı okunamadı.'); break; }
    const name = readName(bytes.subarray(offset + 46, nameEnd));
    if (!name || !isValidZipEntryName(name)) { errors.push('ZIP içinde güvenli olmayan dosya adı var.'); break; }
    if (names.has(name)) { errors.push(`ZIP içinde yinelenen dosya adı: ${name}`); break; }
    names.add(name);

    if (flags & 0x0001) { errors.push(`Şifreli ZIP dosyası desteklenmiyor: ${name}`); break; }
    if (method !== METHOD_STORED) { errors.push(`Sıkıştırılmış ZIP dosyası desteklenmiyor: ${name}`); break; }
    if (compressedSize !== uncompressedSize || uncompressedSize > MAX_ZIP_ENTRY_BYTES) {
      errors.push(`ZIP dosya boyutu geçersiz: ${name}`);
      break;
    }
    totalBytes += uncompressedSize;
    if (totalBytes > MAX_ZIP_TOTAL_BYTES) { errors.push('ZIP toplam boyutu sınırı aşıyor.'); break; }

    if (localOffset + 30 > centralOffset || view.getUint32(localOffset, true) !== LOCAL_SIGNATURE) {
      errors.push(`ZIP yerel başlığı bozuk: ${name}`);
      break;
    }
    const localNameLength = view.getUint16(localOffset + 26, true);
    const localExtraLength = view.getUint16(localOffset + 28, true);
    const dataStart = localOffset + 30 + localNameLength + localExtraLength;
    const dataEnd = dataStart + uncompressedSize;
    if (dataEnd > centralOffset) { errors.push(`ZIP dosya içeriği sınırların dışında: ${name}`); break; }

    const data = bytes.slice(dataStart, dataEnd);
    if (crc32(data) !== crc) { errors.push(`ZIP dosyası bozuk (CRC uyuşmuyor): ${name}`); break; }
    entries.push({ name, data });
    offset = nameEnd + extraLength + commentLength;
  }

  if (errors.length) return { entries: [], errors };
  return { entries, errors: [] };
}
