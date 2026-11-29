import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { hashVideoFile } from '../../../electron/video-identity';

describe('stable replay video identity', () => {
  let directory = '';

  beforeEach(async () => {
    directory = await mkdtemp(path.join(tmpdir(), 'clash-replay-identity-'));
  });

  afterEach(async () => {
    await rm(directory, { recursive: true, force: true });
  });

  it('returns the same identity when the same video file is hashed repeatedly', async () => {
    const file = path.join(directory, 'match.mp4');
    await writeFile(file, Buffer.from('same replay video content'));
    const first = await hashVideoFile(file);
    const second = await hashVideoFile(file);
    expect(first).toMatch(/^[a-f0-9]{64}$/);
    expect(second).toBe(first);
  });

  it('returns different identities for different video contents', async () => {
    const firstFile = path.join(directory, 'first.mp4');
    const secondFile = path.join(directory, 'second.mp4');
    await writeFile(firstFile, Buffer.from('first replay'));
    await writeFile(secondFile, Buffer.from('different replay'));
    expect(await hashVideoFile(firstFile)).not.toBe(await hashVideoFile(secondFile));
  });
});
