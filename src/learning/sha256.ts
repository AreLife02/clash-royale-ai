/** SHA-256 over raw bytes using Web Crypto (available in the renderer and in Node 18+). */
export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) throw new Error('SHA-256 desteği bu ortamda bulunamadı.');
  // Copy into a fresh ArrayBuffer-backed view so the digest input type is unambiguous.
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await subtle.digest('SHA-256', copy);
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

export const SHA256_HEX = /^[a-f0-9]{64}$/;
