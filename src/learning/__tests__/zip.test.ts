import { describe, expect, it } from 'vitest';
import { createZip, crc32, isValidZipEntryName, readZip } from '../zip';

const bytes = (text: string): Uint8Array => new TextEncoder().encode(text);

describe('zip writer and reader', () => {
  it('round-trips stored entries with UTF-8 names', () => {
    const zip = createZip([
      { name: 'manifest.json', data: bytes('{"a":1}') },
      { name: 'images/örnek.jpg', data: new Uint8Array([0xff, 0xd8, 0xff, 0xd9]) }
    ]);
    const result = readZip(zip);
    expect(result.errors).toEqual([]);
    expect(result.entries.map(entry => entry.name)).toEqual(['manifest.json', 'images/örnek.jpg']);
    expect(new TextDecoder().decode(result.entries[0].data)).toBe('{"a":1}');
    expect([...result.entries[1].data]).toEqual([0xff, 0xd8, 0xff, 0xd9]);
  });

  it('computes the standard CRC-32 value', () => {
    expect(crc32(bytes('123456789'))).toBe(0xcbf43926);
  });

  it('detects a modified file body through CRC', () => {
    const zip = createZip([{ name: 'a.txt', data: bytes('hello') }]);
    const index = zip.indexOf(0x68); // first byte of "hello" in the local data
    zip[index] = 0x48;
    const result = readZip(zip);
    expect(result.entries).toEqual([]);
    expect(result.errors.join(' ')).toMatch(/CRC/);
  });

  it('rejects unsafe and duplicate entry names on write', () => {
    expect(() => createZip([{ name: '../evil.txt', data: bytes('x') }])).toThrow(/Geçersiz ZIP/);
    expect(() => createZip([{ name: '/absolute.txt', data: bytes('x') }])).toThrow(/Geçersiz ZIP/);
    expect(() => createZip([{ name: 'a.txt', data: bytes('x') }, { name: 'a.txt', data: bytes('y') }])).toThrow(/Yinelenen/);
  });

  it('validates entry names strictly', () => {
    expect(isValidZipEntryName('images/abc.jpg')).toBe(true);
    expect(isValidZipEntryName('images/../abc.jpg')).toBe(false);
    expect(isValidZipEntryName('images\\abc.jpg')).toBe(false);
    expect(isValidZipEntryName('')).toBe(false);
    expect(isValidZipEntryName('bad\u0000name')).toBe(false);
  });

  it('rejects data that is not a ZIP archive', () => {
    expect(readZip(new Uint8Array(10)).errors).toEqual(['Dosya geçerli bir ZIP arşivi değil.']);
    expect(readZip(bytes('not a zip file at all, just text')).errors.length).toBeGreaterThan(0);
  });

  it('rejects an archive whose central directory points outside the file', () => {
    const zip = createZip([{ name: 'a.txt', data: bytes('hello') }]);
    const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
    const end = zip.length - 22;
    view.setUint32(end + 16, 0xfffffff0, true);
    expect(readZip(zip).errors.length).toBeGreaterThan(0);
  });
});
