import type { ImageCrop, PixelCrop } from '../learning/dataset-schema';

function loadImage(dataUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Kare görüntüsü açılamadı.'));
    image.src = dataUrl;
  });
}

/**
 * Crops the exact normalized region from a loaded frame and encodes it as a real
 * JPEG. The returned pixel rectangle is recorded in the dataset manifest so the
 * crop can be reproduced and audited later.
 */
export async function encodeJpegCrop(
  dataUrl: string,
  crop: ImageCrop
): Promise<{ bytes: Uint8Array; pixelCrop: PixelCrop }> {
  const image = await loadImage(dataUrl);
  const imageWidth = image.naturalWidth;
  const imageHeight = image.naturalHeight;
  if (!imageWidth || !imageHeight) throw new Error('Kare boyutu okunamadı.');
  if (![crop.x, crop.y, crop.width, crop.height].every(Number.isFinite)) throw new Error('Kırpma bölgesi geçersiz.');

  const x = Math.max(0, Math.min(imageWidth - 1, Math.round(crop.x * imageWidth)));
  const y = Math.max(0, Math.min(imageHeight - 1, Math.round(crop.y * imageHeight)));
  const width = Math.max(1, Math.min(imageWidth - x, Math.round(crop.width * imageWidth)));
  const height = Math.max(1, Math.min(imageHeight - y, Math.round(crop.height * imageHeight)));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Görüntü işleme başlatılamadı.');
  context.drawImage(image, x, y, width, height, 0, 0, width, height);

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(result => result ? resolve(result) : reject(new Error('JPEG kodlanamadı.')), 'image/jpeg', 0.92);
  });
  return {
    bytes: new Uint8Array(await blob.arrayBuffer()),
    pixelCrop: { x, y, width, height, imageWidth, imageHeight }
  };
}
