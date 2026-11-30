const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

/** Chunked base64 encoding keeps large packages from overflowing the call stack. */
export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunk) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunk));
  }
  return btoa(binary);
}

/** Strict base64 decoding; returns null for malformed input instead of guessing. */
export function base64ToBytes(value: string): Uint8Array | null {
  if (typeof value !== 'string' || !value.length || value.length % 4 !== 0) return null;
  if (!BASE64.test(value)) return null;
  try {
    const binary = atob(value);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
    return bytes;
  } catch {
    return null;
  }
}
