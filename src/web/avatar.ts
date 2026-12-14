/** 고른 사진을 가운데 기준 정사각형으로 잘라 작은 JPEG data URL로 만든다. 사진은 서버로 보내지 않는다. */
export async function toAvatar(file: File, size = 256): Promise<string> {
  if (!file.type.startsWith('image/')) throw new Error('사진 파일만 고를 수 있어요.');
  if (file.size > 15 * 1024 * 1024) throw new Error('사진이 너무 커요. 15MB보다 작은 사진을 골라 주세요.');
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    throw new Error('이 사진은 열 수 없어요. 다른 사진을 골라 주세요.');
  }
  const side = Math.min(bitmap.width, bitmap.height);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, size, size);
  bitmap.close();
  return canvas.toDataURL('image/jpeg', 0.85);
}
