const MAX_EDGE = 1920;

/**
 * Downscales a photo in the browser before upload (saves mobile data) and re-encodes it as JPEG,
 * which also drops metadata. Falls back to the original file if the browser cannot decode it.
 */
export async function preparePhoto(file: File): Promise<Blob> {
  if (!file.type.startsWith('image/')) return file;
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
    const w = Math.round(bitmap.width * scale);
    const h = Math.round(bitmap.height * scale);
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return file;
    ctx.drawImage(bitmap, 0, 0, w, h);
    bitmap.close();
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.86));
    return blob && blob.size < file.size ? blob : file;
  } catch {
    return file;
  }
}

export function photoFormData(data: unknown, photos: { blob: Blob; name: string }[]): FormData {
  const form = new FormData();
  form.append('data', JSON.stringify(data));
  for (const p of photos) form.append('photos', p.blob, p.name);
  return form;
}
