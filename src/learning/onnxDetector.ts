import {
  parseVisionFrameResult,
  suppressOverlappingDetections,
  type VisionDetection,
  type VisionFrameResult,
  type VisionObjectKind
} from './vision';

/** Minimal ONNX Runtime-compatible contracts; the app supplies the actual runtime. */
export type OnnxTensorLike = {
  data: ArrayLike<number>;
  dims: readonly number[];
};
export type OnnxSessionLike = {
  inputNames: readonly string[];
  outputNames: readonly string[];
  run(feeds: Record<string, unknown>): Promise<Record<string, OnnxTensorLike>>;
};
export type OnnxTensorFactory = (data: Float32Array, dims: number[]) => unknown;
export type DetectorClass = { name: string; kind: VisionObjectKind };
export type OnnxDetectorOptions = {
  session: OnnxSessionLike;
  tensor: OnnxTensorFactory;
  classes: readonly DetectorClass[];
  inputName?: string;
  outputName?: string;
  inputSize?: number;
  confidenceThreshold?: number;
  iouThreshold?: number;
};
export type OnnxDetector = {
  detect(source: CanvasImageSource): Promise<VisionFrameResult>;
};

export type LetterboxTransform = { canvas: HTMLCanvasElement; scale: number; offsetX: number; offsetY: number; width: number; height: number };

function sourceDimensions(source: CanvasImageSource): { width: number; height: number } {
  const item = source as CanvasImageSource & {
    width?: number; height?: number; videoWidth?: number; videoHeight?: number;
    naturalWidth?: number; naturalHeight?: number;
  };
  const width = item.videoWidth || item.naturalWidth || item.width || 0;
  const height = item.videoHeight || item.naturalHeight || item.height || 0;
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    throw new Error('Model için geçerli bir görüntü kaynağı gerekli.');
  }
  return { width, height };
}

function createLetterbox(source: CanvasImageSource, size: number): LetterboxTransform {
  const { width, height } = sourceDimensions(source);
  const scale = Math.min(size / width, size / height);
  const resizedWidth = Math.max(1, Math.round(width * scale));
  const resizedHeight = Math.max(1, Math.round(height * scale));
  const offsetX = Math.floor((size - resizedWidth) / 2);
  const offsetY = Math.floor((size - resizedHeight) / 2);
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('Görüntü modeli için canvas başlatılamadı.');
  context.fillStyle = 'rgb(114,114,114)';
  context.fillRect(0, 0, size, size);
  context.drawImage(source, offsetX, offsetY, resizedWidth, resizedHeight);
  return { canvas, scale, offsetX, offsetY, width, height };
}

function toNchwRgb(canvas: HTMLCanvasElement, size: number): Float32Array {
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('Görüntü piksel verisi okunamadı.');
  const pixels = context.getImageData(0, 0, size, size).data;
  const plane = size * size;
  const input = new Float32Array(plane * 3);
  for (let pixel = 0; pixel < plane; pixel += 1) {
    input[pixel] = pixels[pixel * 4] / 255;
    input[plane + pixel] = pixels[pixel * 4 + 1] / 255;
    input[plane * 2 + pixel] = pixels[pixel * 4 + 2] / 255;
  }
  return input;
}

export function decodeYoloV8(
  output: OnnxTensorLike,
  classes: readonly DetectorClass[],
  letterbox: LetterboxTransform,
  threshold: number
): VisionDetection[] {
  const dims = output.dims;
  if (dims.length !== 3 || dims[0] !== 1) {
    throw new Error('ONNX çıktısı [1, 4+class, aday] veya [1, aday, 4+class] biçiminde olmalı.');
  }
  const channels = 4 + classes.length;
  const channelFirst = dims[1] === channels;
  const candidateFirst = dims[2] === channels;
  if (!channelFirst && !candidateFirst) {
    throw new Error(`YOLOv8 çıktısında ${classes.length} sınıf için ${channels} kanal bekleniyordu.`);
  }
  const candidates = channelFirst ? dims[2] : dims[1];
  if (!Number.isInteger(candidates) || candidates <= 0 || output.data.length !== channels * candidates) {
    throw new Error('ONNX model çıktısının boyutları tutarsız.');
  }

  const value = (candidate: number, channel: number) => channelFirst
    ? Number(output.data[channel * candidates + candidate])
    : Number(output.data[candidate * channels + channel]);
  const detections: VisionDetection[] = [];
  for (let index = 0; index < candidates; index += 1) {
    let classIndex = -1;
    let confidence = -Infinity;
    for (let classId = 0; classId < classes.length; classId += 1) {
      const score = value(index, classId + 4);
      if (score > confidence) { confidence = score; classIndex = classId; }
    }
    if (!Number.isFinite(confidence) || confidence < threshold || classIndex < 0) continue;
    const centerX = value(index, 0);
    const centerY = value(index, 1);
    const boxWidth = value(index, 2);
    const boxHeight = value(index, 3);
    if (![centerX, centerY, boxWidth, boxHeight].every(Number.isFinite) || boxWidth <= 0 || boxHeight <= 0) continue;

    const left = (centerX - boxWidth / 2 - letterbox.offsetX) / letterbox.scale;
    const top = (centerY - boxHeight / 2 - letterbox.offsetY) / letterbox.scale;
    const right = (centerX + boxWidth / 2 - letterbox.offsetX) / letterbox.scale;
    const bottom = (centerY + boxHeight / 2 - letterbox.offsetY) / letterbox.scale;
    const x1 = Math.max(0, Math.min(letterbox.width, left));
    const y1 = Math.max(0, Math.min(letterbox.height, top));
    const x2 = Math.max(0, Math.min(letterbox.width, right));
    const y2 = Math.max(0, Math.min(letterbox.height, bottom));
    if (x2 <= x1 || y2 <= y1) continue;
    const item = classes[classIndex];
    detections.push({
      kind: item.kind,
      label: item.name,
      confidence,
      box: { x: x1 / letterbox.width, y: y1 / letterbox.height, width: (x2 - x1) / letterbox.width, height: (y2 - y1) / letterbox.height }
    });
  }
  return detections;
}

/**
 * Adapts a YOLOv8 ONNX detection model to the app's normalized vision contract.
 * Expected output is raw xywh + per-class scores (no objectness channel), in
 * model-input pixel coordinates. The caller owns model loading and runtime lifecycle.
 */
export function createOnnxDetector(options: OnnxDetectorOptions): OnnxDetector {
  const { session, tensor, classes } = options;
  const size = options.inputSize ?? 640;
  const threshold = options.confidenceThreshold ?? 0.35;
  const iouThreshold = options.iouThreshold ?? 0.45;
  if (!classes.length || classes.some(item => !item.name.trim())) throw new Error('Model sınıf listesi boş veya hatalı.');
  if (!Number.isInteger(size) || size < 32 || size > 2048) throw new Error('Model giriş boyutu 32 ile 2048 arasında olmalı.');
  if (!Number.isFinite(threshold) || threshold < 0 || threshold > 1) throw new Error('Güven eşiği 0 ile 1 arasında olmalı.');
  if (!Number.isFinite(iouThreshold) || iouThreshold < 0 || iouThreshold > 1) throw new Error('IoU eşiği 0 ile 1 arasında olmalı.');
  const inputName = options.inputName ?? session.inputNames[0];
  const outputName = options.outputName ?? session.outputNames[0];
  if (!inputName || !outputName) throw new Error('ONNX modelinde giriş veya çıkış düğümü bulunamadı.');

  return {
    async detect(source) {
      const letterbox = createLetterbox(source, size);
      const input = tensor(toNchwRgb(letterbox.canvas, size), [1, 3, size, size]);
      const outputs = await session.run({ [inputName]: input });
      const output = outputs[outputName];
      if (!output) throw new Error(`ONNX model çıktısı bulunamadı: ${outputName}`);
      const detections = decodeYoloV8(output, classes, letterbox, threshold);
      return parseVisionFrameResult({
        sourceWidth: letterbox.width,
        sourceHeight: letterbox.height,
        detections: suppressOverlappingDetections(detections, iouThreshold)
      });
    }
  };
}
