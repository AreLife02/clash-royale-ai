import path from 'node:path';

export const FRAME_SESSION_ID = /^\d+$/;
export const FRAME_FILE_NAME = /^frame-\d{6}\.jpg$/;
export const MAX_PACKAGE_BYTES = 256 * 1024 * 1024;

/**
 * Resolves a frame inside the replay-frames root. The renderer may only name a
 * numeric session and a generated frame file; it can never supply an arbitrary path.
 */
export function resolveFramePath(root: string, sessionId: unknown, fileName: unknown): string | null {
  if (typeof sessionId !== 'string' || !FRAME_SESSION_ID.test(sessionId)) return null;
  if (typeof fileName !== 'string' || !FRAME_FILE_NAME.test(fileName)) return null;
  const base = path.resolve(root);
  const target = path.resolve(base, sessionId, fileName);
  if (!target.startsWith(base + path.sep)) return null;
  return target;
}

const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

/** Decodes renderer-provided base64 with a hard size limit; returns null when invalid. */
export function decodeBase64Payload(value: unknown, maxBytes = MAX_PACKAGE_BYTES): Buffer | null {
  if (typeof value !== 'string' || !value.length || value.length % 4 !== 0) return null;
  if (!BASE64.test(value)) return null;
  if (value.length > Math.ceil((maxBytes * 4) / 3) + 4) return null;
  const buffer = Buffer.from(value, 'base64');
  if (!buffer.length || buffer.length > maxBytes) return null;
  return buffer;
}

/** ZIP files start with "PK\x03\x04"; anything else is rejected before writing. */
export function looksLikeZip(buffer: Buffer): boolean {
  return buffer.length >= 4 && buffer[0] === 0x50 && buffer[1] === 0x4b && buffer[2] === 0x03 && buffer[3] === 0x04;
}
