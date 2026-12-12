/**
 * 魔法工坊 · 对外入口
 *
 * 零模型特效层：一张照片 + 一个模板 + 一个滤镜 → 一段 H.264 mp4。
 * 全程在本机完成，不联网、不上传，照片和成片都不会离开设备。
 */
import { encodeVideo } from './encode'
import { findFilter, findTemplate, frameAt } from './presets'
import { FxRenderer, fitEvenSize } from './renderer'

export * from './presets'
export { FxRenderer, fitEvenSize } from './renderer'
export { encodeVideo, detectEncodeSupport } from './encode'
export type { EncodeKind } from './encode'

/** 默认长边：960 够在手机上全屏看，3 秒成片约 0.6MB，存进日记不心疼 */
export const DEFAULT_LONG_EDGE = 960
export const DEFAULT_FPS = 24

export type MagicJob = {
  /** dataURL 或站内路径（atmo/xxx.webp） */
  image: string
  template: string
  filter: string
  /** 秒 */
  duration: number
  longEdge?: number
  fps?: number
  onProgress?: (done: number, total: number) => void
  signal?: AbortSignal
}

export type MagicResult = {
  blob: Blob
  width: number
  height: number
  seconds: number
  bytes: number
}

export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('这张图读不出来，换一张试试'))
    img.src = src
  })
}

/** 码率按像素数估：0.13 bit/像素/帧，颗粒和粒子多的画面也不至于糊成一片 */
function estimateBitrate(width: number, height: number, fps: number): number {
  return Math.round(width * height * fps * 0.13)
}

export async function makeMagicVideo(job: MagicJob): Promise<MagicResult> {
  const img = await loadImage(job.image)
  const fps = job.fps ?? DEFAULT_FPS
  const { width, height } = fitEvenSize(
    img.naturalWidth || img.width,
    img.naturalHeight || img.height,
    job.longEdge ?? DEFAULT_LONG_EDGE,
  )

  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height

  const renderer = new FxRenderer(canvas)
  try {
    renderer.setImage(img, img.naturalWidth || img.width, img.naturalHeight || img.height)
    const tpl = findTemplate(job.template)
    const filter = findFilter(job.filter)
    const blob = await encodeVideo({
      canvas,
      width,
      height,
      fps,
      duration: job.duration,
      bitrate: estimateBitrate(width, height, fps),
      draw: (t, sec) => renderer.render(frameAt(tpl, t, sec), filter),
      onProgress: job.onProgress,
      signal: job.signal,
    })
    return { blob, width, height, seconds: job.duration, bytes: blob.size }
  } finally {
    renderer.dispose()
  }
}
