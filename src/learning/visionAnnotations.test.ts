import { describe, expect, it } from 'vitest';
import { createCocoDataset, isAnnotatedFrame, isNormalizedAnnotation } from './visionAnnotations';
import type { AnnotatedFrame } from './visionAnnotations';

const frame: AnnotatedFrame = {
  id: 'frame-1',
  fileName: 'frame-1.jpg',
  width: 1000,
  height: 500,
  annotations: [
    { id: 'box-1', label: 'Knight', kind: 'unit', x: 0.1, y: 0.2, width: 0.2, height: 0.3 },
    { id: 'box-2', label: 'Princess Tower', kind: 'tower', x: 0.5, y: 0.1, width: 0.25, height: 0.4 }
  ]
};

describe('vision annotation dataset', () => {
  it('accepts normalized boxes inside the image', () => {
    expect(isNormalizedAnnotation(frame.annotations[0])).toBe(true);
    expect(isAnnotatedFrame(frame)).toBe(true);
  });

  it('rejects boxes outside image bounds and duplicate annotation ids', () => {
    expect(isNormalizedAnnotation({ ...frame.annotations[0], x: 0.9, width: 0.2 })).toBe(false);
    expect(isAnnotatedFrame({ ...frame, annotations: [frame.annotations[0], { ...frame.annotations[0] }] })).toBe(false);
  });

  it('converts normalized boxes to COCO pixel coordinates', () => {
    const dataset = createCocoDataset([frame]);
    expect(dataset.images).toEqual([{ id: 1, file_name: 'frame-1.jpg', width: 1000, height: 500 }]);
    expect(dataset.annotations[0].bbox).toEqual([100, 100, 200, 150]);
    expect(dataset.annotations[0].area).toBe(30000);
    expect(dataset.annotations[0].attributes.label).toBe('Knight');
  });

  it('keeps stable categories and unique annotation ids across frames', () => {
    const second = { ...frame, id: 'frame-2', fileName: 'frame-2.jpg', videoId: 'match-2' };
    const dataset = createCocoDataset([frame, second]);
    expect(dataset.categories.map(category => category.name)).toEqual(['card', 'unit', 'tower', 'elixir']);
    expect(dataset.annotations.map(annotation => annotation.id)).toEqual([1, 2, 3, 4]);
    expect(dataset.annotations.map(annotation => annotation.image_id)).toEqual([1, 1, 2, 2]);
    expect(dataset.images[1].video_id).toBe('match-2');
  });

  it('rejects duplicate frame ids and malformed frames', () => {
    expect(() => createCocoDataset([frame, frame])).toThrow('Yinelenen görüntü kimliği');
    expect(() => createCocoDataset([{ ...frame, width: 0 }])).toThrow('hatalı');
  });
});
