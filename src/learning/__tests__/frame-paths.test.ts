import { describe, expect, it } from 'vitest';
import path from 'node:path';
import { decodeBase64Payload, looksLikeZip, resolveFramePath } from '../../../electron/frame-paths';
import { base64ToBytes, bytesToBase64 } from '../base64';

const root = path.join('/tmp', 'user-data', 'replay-frames');

describe('secure frame path resolution', () => {
  it('resolves a generated frame inside its numeric session', () => {
    const resolved = resolveFramePath(root, '1764470400000', 'frame-000042.jpg');
    expect(resolved).toBe(path.join(root, '1764470400000', 'frame-000042.jpg'));
  });

  it('rejects traversal, absolute paths and unexpected names', () => {
    expect(resolveFramePath(root, '..', 'frame-000001.jpg')).toBeNull();
    expect(resolveFramePath(root, '1764470400000', '../../secret.jpg')).toBeNull();
    expect(resolveFramePath(root, '1764470400000', '/etc/passwd')).toBeNull();
    expect(resolveFramePath(root, '1764470400000', 'frame-00001.jpg')).toBeNull();
    expect(resolveFramePath(root, '1764470400000', 'frame-000001.png')).toBeNull();
    expect(resolveFramePath(root, '../replay-frames2', 'frame-000001.jpg')).toBeNull();
    expect(resolveFramePath(root, 123, 'frame-000001.jpg')).toBeNull();
  });
});

describe('base64 payload decoding', () => {
  it('accepts a small base64 payload', () => {
    const decoded = decodeBase64Payload(Buffer.from('PK\u0003\u0004test').toString('base64'));
    expect(decoded?.toString()).toBe('PK\u0003\u0004test');
  });

  it('rejects malformed and oversized payloads', () => {
    expect(decodeBase64Payload('not base64!!')).toBeNull();
    expect(decodeBase64Payload('abc')).toBeNull();
    expect(decodeBase64Payload(42)).toBeNull();
    expect(decodeBase64Payload(Buffer.alloc(64).toString('base64'), 8)).toBeNull();
  });

  it('recognises ZIP magic bytes only', () => {
    expect(looksLikeZip(Buffer.from([0x50, 0x4b, 0x03, 0x04]))).toBe(true);
    expect(looksLikeZip(Buffer.from('PK'))).toBe(false);
    expect(looksLikeZip(Buffer.from([0xff, 0xd8, 0xff, 0xe0]))).toBe(false);
  });
});

describe('base64 helpers', () => {
  it('round-trips binary data', () => {
    const bytes = new Uint8Array([0, 1, 2, 250, 255]);
    expect(base64ToBytes(bytesToBase64(bytes))).toEqual(bytes);
  });

  it('returns null for malformed input', () => {
    expect(base64ToBytes('%%%')).toBeNull();
    expect(base64ToBytes('')).toBeNull();
  });
});
