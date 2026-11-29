export const VISION_CLASSES = ['card', 'unit', 'tower', 'elixir'] as const;

export type VisionClass = typeof VISION_CLASSES[number];

export type NormalizedAnnotation = {
  id: string;
  label: string;
  kind: VisionClass;
  /** Normalized top-left x coordinate, 0..1. */
  x: number;
  /** Normalized top-left y coordinate, 0..1. */
  y: number;
  /** Normalized width, 0..1. */
  width: number;
  /** Normalized height, 0..1. */
  height: number;
};

export type AnnotatedFrame = {
  id: string;
  fileName: string;
  /** Stable source-match identifier used to prevent frame-level split leakage. */
  videoId?: string;
  width: number;
  height: number;
  annotations: NormalizedAnnotation[];
};

export type CocoCategory = { id: number; name: string; supercategory: string };
export type CocoImage = { id: number; file_name: string; width: number; height: number; video_id?: string };
export type CocoAnnotation = {
  id: number;
  image_id: number;
  category_id: number;
  bbox: [number, number, number, number];
  area: number;
  iscrowd: 0;
  attributes: { label: string };
};

export type CocoDataset = {
  info: { description: string; version: string };
  licenses: [];
  images: CocoImage[];
  annotations: CocoAnnotation[];
  categories: CocoCategory[];
};

function finite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

export function isNormalizedAnnotation(value: unknown): value is NormalizedAnnotation {
  if (!value || typeof value !== 'object') return false;
  const item = value as Partial<NormalizedAnnotation>;
  return typeof item.id === 'string' && item.id.trim().length > 0
    && typeof item.label === 'string' && item.label.trim().length > 0
    && VISION_CLASSES.includes(item.kind as VisionClass)
    && finite(item.x) && item.x >= 0 && item.x < 1
    && finite(item.y) && item.y >= 0 && item.y < 1
    && finite(item.width) && item.width > 0 && item.width <= 1
    && finite(item.height) && item.height > 0 && item.height <= 1
    && item.x + item.width <= 1.000001
    && item.y + item.height <= 1.000001;
}

export function isAnnotatedFrame(value: unknown): value is AnnotatedFrame {
  if (!value || typeof value !== 'object') return false;
  const frame = value as Partial<AnnotatedFrame>;
  if (typeof frame.id !== 'string' || !frame.id.trim()
    || typeof frame.fileName !== 'string' || !frame.fileName.trim()
    || !finite(frame.width) || frame.width <= 0
    || !finite(frame.height) || frame.height <= 0
    || (frame.videoId !== undefined && (typeof frame.videoId !== 'string' || !frame.videoId.trim()))
    || !Array.isArray(frame.annotations) || frame.annotations.length > 500) return false;
  if (!frame.annotations.every(isNormalizedAnnotation)) return false;
  const ids = frame.annotations.map(annotation => annotation.id);
  return new Set(ids).size === ids.length;
}

export function createCocoDataset(frames: readonly AnnotatedFrame[]): CocoDataset {
  if (frames.length > 10000) throw new Error('En fazla 10.000 görüntü dışa aktarılabilir.');
  if (!frames.every(isAnnotatedFrame)) throw new Error('Etiketli görüntülerden biri hatalı.');
  const frameIds = frames.map(frame => frame.id);
  if (new Set(frameIds).size !== frameIds.length) throw new Error('Yinelenen görüntü kimliği var.');

  const categoryIds = new Map(VISION_CLASSES.map((kind, index) => [kind, index + 1]));
  const images: CocoImage[] = [];
  const annotations: CocoAnnotation[] = [];
  let annotationId = 1;

  frames.forEach((frame, index) => {
    const imageId = index + 1;
    images.push({
      id: imageId,
      file_name: frame.fileName,
      ...(frame.videoId ? { video_id: frame.videoId } : {}),
      width: Math.round(frame.width),
      height: Math.round(frame.height)
    });
    frame.annotations.forEach(annotation => {
      const x = annotation.x * frame.width;
      const y = annotation.y * frame.height;
      const width = annotation.width * frame.width;
      const height = annotation.height * frame.height;
      annotations.push({
        id: annotationId++,
        image_id: imageId,
        category_id: categoryIds.get(annotation.kind)!,
        bbox: [x, y, width, height],
        area: width * height,
        iscrowd: 0,
        attributes: { label: annotation.label.trim() }
      });
    });
  });

  return {
    info: { description: 'Clash Royale AI vision training dataset', version: '1.0' },
    licenses: [],
    images,
    annotations,
    categories: VISION_CLASSES.map((name, index) => ({
      id: index + 1,
      name,
      supercategory: 'clash-royale'
    }))
  };
}
