import { describe, expect, it } from 'vitest';
import { createOnnxDetector, decodeYoloV8, type DetectorClass, type LetterboxTransform } from './onnxDetector';

const classes: DetectorClass[] = [
  { name: 'knight', kind: 'unit' },
  { name: 'hog-rider', kind: 'card' }
];
const transform: LetterboxTransform = {
  canvas: {} as HTMLCanvasElement, scale: 1, offsetX: 0, offsetY: 0, width: 100, height: 100
};

describe('YOLOv8 ONNX adapter', () => {
  it('decodes channel-first YOLOv8 output into normalized detections', () => {
    const result = decodeYoloV8({ dims: [1, 6, 2], data: new Float32Array([50, 25, 50, 25, 20, 10, 20, 10, 0.8, 0.1, 0.1, 0.9]) }, classes, transform, 0.35);
    expect(result).toHaveLength(2);
    expect(result[0].label).toBe('knight');
    expect(result[0].box).toEqual({ x: 0.4, y: 0.4, width: 0.2, height: 0.2 });
    expect(result[1].kind).toBe('card');
  });

  it('decodes candidate-first output and filters low confidence scores', () => {
    const result = decodeYoloV8({ dims: [1, 2, 6], data: new Float32Array([50, 50, 20, 20, 0.8, 0.1, 25, 25, 10, 10, 0.1, 0.2]) }, classes, transform, 0.35);
    expect(result).toHaveLength(1);
    expect(result[0].label).toBe('knight');
  });

  it('reverses letterbox padding and clips boxes to the source frame', () => {
    const result = decodeYoloV8({ dims: [1, 6, 1], data: new Float32Array([50, 70, 40, 40, 0.9, 0.1]) }, classes, { ...transform, scale: 2, offsetX: 0, offsetY: 20, width: 50, height: 50 }, 0.35);
    expect(result).toHaveLength(1);
    expect(result[0].box).toEqual({ x: 0.3, y: 0.3, width: 0.4, height: 0.4 });
  });

  it('rejects unsupported output tensor shapes', () => {
    expect(() => decodeYoloV8({ dims: [1, 5, 2], data: new Float32Array(10) }, classes, transform, 0.35)).toThrow('YOLOv8 çıktısında');
  });

  it('validates model configuration before creating a detector', () => {
    const session = { inputNames: ['images'], outputNames: ['output'], run: async () => ({}) };
    expect(() => createOnnxDetector({ session, tensor: () => ({}), classes: [], inputSize: 640 })).toThrow('Model sınıf listesi');
    expect(() => createOnnxDetector({ session, tensor: () => ({}), classes, inputSize: 16 })).toThrow('Model giriş boyutu');
  });
});