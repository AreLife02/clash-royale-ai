import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';

/** Returns a stable content identity without loading the complete video into memory. */
export async function hashVideoFile(filePath: string): Promise<string> {
  const hash = createHash('sha256');
  await new Promise<void>((resolve, reject) => {
    const stream = createReadStream(filePath);
    stream.on('data', chunk => hash.update(chunk));
    stream.on('error', reject);
    stream.on('end', resolve);
  });
  return hash.digest('hex');
}
