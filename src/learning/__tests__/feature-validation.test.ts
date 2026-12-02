import { describe, expect, it } from 'vitest';
import {
  findDuplicateRecords,
  findLabelConflicts,
  findReferenceOverlaps,
  validateFeatureRecords,
  validateReferenceVideoHashes,
  verifyDatasetImageIntegrity
} from '../feature-validation';
import { makeJpeg, makeRecord } from './pr-d-fixtures';

describe('feature and provenance validation', () => {
  it('detects label conflicts by canonical source frame identity, not crop identity', async () => {
    const bytes = makeJpeg(10, 20, 30);
    const first = await makeRecord('a', 'knight', bytes, {
      sourceId: 'source-shared', matchId: 'match-shared', player: 'blue', timestampMs: 9000, slotIndex: 0
    });
    const second = await makeRecord('b', 'archers', bytes, {
      sourceId: 'source-shared', matchId: 'match-shared', player: 'blue', timestampMs: 9000, slotIndex: 3,
      sessionId: '2', sourceFrameSha256: first.sourceFrameSha256
    });
    expect(findLabelConflicts([first, second])).toHaveLength(1);
    expect(validateFeatureRecords([first, second]).some(issue => issue.code === 'label-conflict')).toBe(true);
  });

  it('detects repeated image-example identities even when record IDs differ', async () => {
    const bytes = makeJpeg(10, 20, 30);
    const first = await makeRecord('a', 'knight', bytes);
    const second = { ...first, id: 'b'.repeat(32), imageFile: `images/${'b'.repeat(32)}.jpg` };
    expect(findDuplicateRecords([first, second]).some(issue => issue.code === 'duplicate-record')).toBe(true);
  });

  it('fails closed when the reference video hash list is missing, empty, malformed or duplicated', () => {
    expect(validateReferenceVideoHashes(undefined).valid).toBe(false);
    expect(validateReferenceVideoHashes([]).valid).toBe(false);
    expect(validateReferenceVideoHashes(['not-a-hash']).valid).toBe(false);
    const hash = 'a'.repeat(64);
    expect(validateReferenceVideoHashes([hash, hash]).valid).toBe(false);
    expect(validateReferenceVideoHashes([hash]).valid).toBe(true);
  });

  it('blocks overlap by video, source frame, crop and image hash', async () => {
    const bytes = makeJpeg(20, 30, 40);
    const reference = await makeRecord('r', 'knight', bytes);
    const evaluation = await makeRecord('e', 'knight', bytes, {
      videoHash: 'b'.repeat(64),
      sourceId: 'different-source',
      matchId: 'different-match',
      sourceFrameSha256: reference.sourceFrameSha256
    });
    const overlaps = findReferenceOverlaps([evaluation], [reference], [reference.videoHash]);
    expect(overlaps.some(issue => issue.code === 'source-frame-overlap')).toBe(true);
    expect(overlaps.some(issue => issue.code === 'image-overlap')).toBe(true);
    expect(overlaps.some(issue => issue.code === 'crop-overlap')).toBe(true);

    const sameVideo = { ...evaluation, videoHash: reference.videoHash };
    expect(findReferenceOverlaps([sameVideo], [reference], [reference.videoHash]).some(issue => issue.code === 'video-overlap')).toBe(true);
  });

  it('verifies byte length and SHA-256 independently from JPEG decoding', async () => {
    const bytes = makeJpeg(30, 40, 50);
    const record = await makeRecord('integrity', 'knight', bytes);
    await expect(verifyDatasetImageIntegrity(record, bytes)).resolves.toMatchObject({ valid: true });
    await expect(verifyDatasetImageIntegrity(record, new Uint8Array([1, 2, 3, 4]))).resolves.toMatchObject({
      valid: false, reason: 'byte-count-mismatch'
    });
    const sameLength = new Uint8Array(bytes);
    sameLength[10] ^= 0xff;
    await expect(verifyDatasetImageIntegrity(record, sameLength)).resolves.toMatchObject({
      valid: false, reason: 'hash-mismatch'
    });
  });
});
