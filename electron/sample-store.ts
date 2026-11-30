import { readFile } from 'node:fs/promises';

export type SampleStoreReadResult = { json: string | null; error?: string };
export type SampleFileReader = (filePath: string, encoding: 'utf8') => Promise<string>;

/** Missing storage is an empty store; permission, I/O and other errors are not. */
export async function readSamplesStoreFile(
  filePath: string,
  reader: SampleFileReader = (path, encoding) => readFile(path, encoding)
): Promise<SampleStoreReadResult> {
  try {
    return { json: await reader(filePath, 'utf8') };
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') {
      return { json: null };
    }
    const code = error && typeof error === 'object' && 'code' in error ? ` (${String(error.code)})` : '';
    return { json: null, error: `Örnek verisi okunamadı${code}: ${String(error)}` };
  }
}
