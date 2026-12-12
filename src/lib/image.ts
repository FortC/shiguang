/** 图片处理：本地选取的照片压缩为 dataURL，避免撑爆存储 */

/**
 * 统一压缩规格。
 *
 * 支持多图之后单条记录一次可能塞进 9 张：按 1800/90 每张 0.6~1MB，一条就上到
 * 8MB，IndexedDB 很快吃满，写入也肉眼可见地卡。1600 长边在 1080~1260 宽的手机
 * 屏上仍是 1.3 倍以上采样，观感没有差别，体积却能降四成。
 */
export const PHOTO_MAX_EDGE = 1600
export const PHOTO_QUALITY = 0.85

export async function blobToCompressedDataURL(
  blob: Blob,
  maxSide = PHOTO_MAX_EDGE,
  quality = PHOTO_QUALITY,
): Promise<string> {
  const bitmap = await createImageBitmap(blob)
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height))
  const w = Math.max(1, Math.round(bitmap.width * scale))
  const h = Math.max(1, Math.round(bitmap.height * scale))
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')!
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(bitmap, 0, 0, w, h)
  bitmap.close?.()
  return canvas.toDataURL('image/jpeg', quality)
}

export async function fileToCompressedDataURL(
  file: File,
  maxSide = PHOTO_MAX_EDGE,
  quality = PHOTO_QUALITY,
): Promise<string> {
  return blobToCompressedDataURL(file, maxSide, quality)
}

export function dataURLToBlob(dataURL: string): Blob {
  const [head, body] = dataURL.split(',')
  const mime = /:(.*?);/.exec(head)?.[1] || 'image/jpeg'
  const bin = atob(body)
  const arr = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i)
  return new Blob([arr], { type: mime })
}

/** Blob → dataURL。视频成片要按 dataURL 存进 IndexedDB，和照片保持同一种存法 */
export function blobToDataURL(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const fr = new FileReader()
    fr.onload = () => resolve(String(fr.result))
    fr.onerror = () => reject(new Error('读取文件失败'))
    fr.readAsDataURL(blob)
  })
}

export function downloadDataURL(dataURL: string, filename: string): void {
  const a = document.createElement('a')
  a.href = dataURL
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
}

/** 把已有的 dataURL 再压一次（头像等小尺寸用途） */
export async function downscaleDataURL(
  dataURL: string,
  maxSide = 320,
  quality = 0.85,
): Promise<string> {
  const img = new Image()
  img.src = dataURL
  await img.decode()
  const scale = Math.min(1, maxSide / Math.max(img.width, img.height))
  const w = Math.max(1, Math.round(img.width * scale))
  const h = Math.max(1, Math.round(img.height * scale))
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')!
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(img, 0, 0, w, h)
  return canvas.toDataURL('image/jpeg', quality)
}

/** 估算 dataURL 的字节数（base64 相对原始字节膨胀约 4/3） */
export function dataURLBytes(dataURL: string): number {
  const i = dataURL.indexOf(',')
  const len = i < 0 ? dataURL.length : dataURL.length - i - 1
  return Math.round((len * 3) / 4)
}
