import { describe, expect, it } from 'vitest';
import {
  evaluateClassifier,
  MAX_CONSECUTIVE_CLASSIFIER_TIMEOUTS
} from '../classifier-evaluation';
import { JpegDecoderUnavailableError } from '../feature-canonical';
import { makeJpeg, makeSample } from './pr-d-fixtures';

describe('PR-D classifier evaluation', () => {
  it('keeps strict total/evaluated/excluded and outcome accounting', async () => {
    const evaluation = await makeSample('eval', 'knight', makeJpeg(20, 40, 60));
    const reference = await makeSample('ref', 'archers', makeJpeg(180, 160, 140));
    const report = await evaluateClassifier({
      classifier: { classify: async () => ({ cardKey: 'knight', confidence: 0.9 }) },
      samples: [evaluation],
      referenceSamples: [reference],
      referenceVideoHashes: [reference.record.videoHash]
    });
    expect(report.status).toBe('evaluated');
    expect(report.metrics).toMatchObject({
      total: 1, evaluated: 1, excluded: 0, accepted: 1, abstained: 0, invalidPredictions: 0, accuracy: 1
    });
    expect(report.metrics.total).toBe(report.metrics.evaluated + report.metrics.excluded);
    expect(report.metrics.evaluated).toBe(report.metrics.accepted + report.metrics.abstained + report.metrics.invalidPredictions);
  });

  it('counts abstentions and invalid predictions as false negatives for recall', async () => {
    const first = await makeSample('eval-a', 'knight', makeJpeg(20, 40, 60));
    const second = await makeSample('eval-b', 'knight', makeJpeg(30, 50, 70));
    const third = await makeSample('eval-c', 'knight', makeJpeg(40, 60, 80));
    const reference = await makeSample('ref', 'archers', makeJpeg(180, 160, 140));
    let calls = 0;
    const report = await evaluateClassifier({
      classifier: { classify: async () => {
        calls += 1;
        if (calls === 1) return { abstain: true };
        if (calls === 2) return undefined;
        return { cardKey: 'knight' };
      } },
      samples: [first, second, third],
      referenceSamples: [reference],
      referenceVideoHashes: [reference.record.videoHash]
    });
    expect(report.metrics).toMatchObject({ evaluated: 3, accepted: 1, abstained: 1, invalidPredictions: 1, accuracy: 1 / 3 });
    expect(report.metrics.classes[0]).toMatchObject({ cardKey: 'knight', support: 3, falseNegative: 2, recall: 1 / 3 });
  });

  it('includes predicted-only classes with zero support in macro metrics', async () => {
    const evaluation = await makeSample('eval', 'knight', makeJpeg(20, 40, 60));
    const reference = await makeSample('ref', 'archers', makeJpeg(180, 160, 140));
    const report = await evaluateClassifier({
      classifier: { classify: async () => ({ cardKey: 'archers' }) },
      samples: [evaluation],
      referenceSamples: [reference],
      referenceVideoHashes: [reference.record.videoHash]
    });
    expect(report.status).toBe('evaluated');
    const predictedOnly = report.metrics.classes.find(item => item.cardKey === 'archers');
    expect(predictedOnly).toMatchObject({ support: 0, predicted: 1, precision: 0, recall: 0, f1: 0 });
    expect(report.metrics.macroF1).toBe(0);
  });

  it('separates image hash integrity from JPEG decoding failures', async () => {
    const brokenBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xd9, 0x00]);
    const evaluation = await makeSample('broken-jpeg', 'knight', brokenBytes);
    const reference = await makeSample('ref', 'archers', makeJpeg(180, 160, 140));
    const report = await evaluateClassifier({
      classifier: { classify: async () => ({ cardKey: 'knight' }) },
      samples: [evaluation],
      referenceSamples: [reference],
      referenceVideoHashes: [reference.record.videoHash]
    });
    expect(report.metrics).toMatchObject({ total: 1, evaluated: 0, excluded: 1 });
    expect(report.exclusions[0]).toMatchObject({
      reason: 'feature-extraction-failed', subtype: 'jpeg-decode-failed'
    });
  });

  it('treats a hash mismatch as image-integrity-failed before attempting decode', async () => {
    const original = makeJpeg(20, 40, 60);
    const evaluation = await makeSample('hash-mismatch', 'knight', original);
    const altered = new Uint8Array(original);
    altered[12] ^= 0xff;
    const reference = await makeSample('ref', 'archers', makeJpeg(180, 160, 140));
    const report = await evaluateClassifier({
      classifier: { classify: async () => ({ cardKey: 'knight' }) },
      samples: [{ ...evaluation, imageBytes: altered }],
      referenceSamples: [reference],
      referenceVideoHashes: [reference.record.videoHash]
    });
    expect(report.exclusions[0]).toMatchObject({ reason: 'image-integrity-failed', subtype: 'hash-mismatch' });
  });

  it('throws a typed fatal error when the JPEG decoder is unavailable', async () => {
    const evaluation = await makeSample('eval', 'knight', makeJpeg(20, 40, 60));
    const reference = await makeSample('ref', 'archers', makeJpeg(180, 160, 140));
    await expect(evaluateClassifier({
      classifier: { classify: async () => ({ cardKey: 'knight' }) },
      samples: [evaluation],
      referenceSamples: [reference],
      referenceVideoHashes: [reference.record.videoHash],
      decoder: null
    })).rejects.toBeInstanceOf(JpegDecoderUnavailableError);
  });

  it('blocks empty reference video hashes instead of disabling leakage checks', async () => {
    const evaluation = await makeSample('eval', 'knight', makeJpeg(20, 40, 60));
    const reference = await makeSample('ref', 'archers', makeJpeg(180, 160, 140));
    const report = await evaluateClassifier({
      classifier: { classify: async () => ({ cardKey: 'knight' }) },
      samples: [evaluation],
      referenceSamples: [reference],
      referenceVideoHashes: []
    });
    expect(report.status).toBe('blocked');
    if (report.status === 'blocked') expect(report.blockers.some(issue => issue.code === 'invalid-reference-video-hashes')).toBe(true);
  });

  it('blocks source-frame label conflicts using sourceId, matchId, player and timestamp', async () => {
    const bytes = makeJpeg(20, 40, 60);
    const first = await makeSample('eval-a', 'knight', bytes, {
      sourceId: 'same-source', matchId: 'same-match', player: 'blue', timestampMs: 12000
    });
    const second = await makeSample('eval-b', 'archers', makeJpeg(30, 50, 70), {
      sourceId: 'same-source', matchId: 'same-match', player: 'blue', timestampMs: 12000,
      sessionId: '2', slotIndex: 3, sourceFrameSha256: first.record.sourceFrameSha256
    });
    const reference = await makeSample('ref', 'archers', makeJpeg(180, 160, 140));
    const report = await evaluateClassifier({
      classifier: { classify: async () => ({ cardKey: 'knight' }) },
      samples: [first, second],
      referenceSamples: [reference],
      referenceVideoHashes: [reference.record.videoHash]
    });
    expect(report.status).toBe('blocked');
    if (report.status === 'blocked') expect(report.blockers.some(issue => issue.code === 'label-conflict')).toBe(true);
  });

  it('detects conflicting labels for identical source-frame bytes across different metadata', async () => {
    const first = await makeSample('same-frame-a', 'knight', makeJpeg(20, 40, 60), {
      sourceId: 'source-original', matchId: 'match-original', player: 'blue', timestampMs: 12000
    });
    const second = await makeSample('same-frame-b', 'archers', makeJpeg(30, 50, 70), {
      sourceId: 'source-reimported', matchId: 'match-reimported', player: 'blue', timestampMs: 99000,
      sessionId: '2', slotIndex: 3, sourceFrameSha256: first.record.sourceFrameSha256
    });
    const reference = await makeSample('ref-cross-metadata', 'archers', makeJpeg(180, 160, 140));
    const report = await evaluateClassifier({
      classifier: { classify: async () => ({ cardKey: 'knight' }) },
      samples: [first, second],
      referenceSamples: [reference],
      referenceVideoHashes: [reference.record.videoHash]
    });
    expect(report.status).toBe('blocked');
    if (report.status === 'blocked') {
      expect(report.blockers.some(issue => issue.code === 'label-conflict')).toBe(true);
    }
  });

  it('treats duplicate evaluation images as informational groups, not blockers', async () => {
    const sameBytes = makeJpeg(20, 40, 60);
    const first = await makeSample('eval-a', 'knight', sameBytes);
    const second = await makeSample('eval-b', 'knight', sameBytes);
    const reference = await makeSample('ref', 'archers', makeJpeg(180, 160, 140));
    const report = await evaluateClassifier({
      classifier: { classify: async () => ({ cardKey: 'knight' }) },
      samples: [first, second],
      referenceSamples: [reference],
      referenceVideoHashes: [reference.record.videoHash]
    });
    expect(report.status).toBe('evaluated');
    expect(report.duplicateImageGroups).toHaveLength(1);
    expect(report.metrics.evaluated).toBe(2);
  });

  it('stops after five consecutive timeouts and leaves later samples excluded', async () => {
    const samples = [];
    for (let index = 0; index < 6; index += 1) {
      samples.push(await makeSample(`eval-${index}`, 'knight', makeJpeg(20 + index, 40, 60)));
    }
    const reference = await makeSample('ref', 'archers', makeJpeg(180, 160, 140));
    const report = await evaluateClassifier({
      classifier: { classify: () => new Promise(() => undefined) },
      samples,
      referenceSamples: [reference],
      referenceVideoHashes: [reference.record.videoHash],
      timeoutMs: 1
    });
    expect(report.status).toBe('stopped-after-timeouts');
    expect(report.consecutiveTimeouts).toBe(MAX_CONSECUTIVE_CLASSIFIER_TIMEOUTS);
    expect(report.metrics).toMatchObject({ total: 6, evaluated: 5, excluded: 1, invalidPredictions: 5 });
    expect(report.exclusions[0].reason).toBe('evaluation-stopped-after-timeouts');
  });

  it('resets the timeout streak after a completed classifier call', async () => {
    const samples = [];
    for (let index = 0; index < 7; index += 1) {
      samples.push(await makeSample(`reset-${index}`, 'knight', makeJpeg(20 + index, 40, 60)));
    }
    const reference = await makeSample('ref', 'archers', makeJpeg(180, 160, 140));
    let calls = 0;
    const report = await evaluateClassifier({
      classifier: {
        classify: () => {
          calls += 1;
          return calls === 2 ? Promise.resolve({ cardKey: 'knight' }) : new Promise(() => undefined);
        }
      },
      samples,
      referenceSamples: [reference],
      referenceVideoHashes: [reference.record.videoHash],
      timeoutMs: 1
    });
    expect(report.status).toBe('stopped-after-timeouts');
    expect(calls).toBe(7);
    expect(report.consecutiveTimeouts).toBe(5);
    expect(report.metrics.evaluated).toBe(7);
  });
});
