/**
 * 魔法工坊 · 视频编码
 *
 * 首选 WebCodecs：逐帧离线编码，比实时快好几倍，同一段 3 秒素材在手机上
 * 通常一两秒出片。不支持时退回 MediaRecorder 实时录制（慢，但能出片）。
 */
import { ArrayBufferTarget, Muxer } from 'mp4-muxer'

export type EncodeKind = 'webcodecs' | 'mediarecorder' | 'none'

export type EncodeJob = {
  canvas: HTMLCanvasElement
  width: number
  height: number
  fps: number
  /** 秒 */
  duration: number
  bitrate: number
  /** 把第 t（0..1）帧、timeSec 秒处的样子画到 canvas 上 */
  draw: (t: number, timeSec: number) => void
  onProgress?: (done: number, total: number) => void
  signal?: AbortSignal
}

/** H.264 档位从高到低试：高端机吃得下 High，弱机退到 Baseline */
const AVC_CODECS = ['avc1.640028', 'avc1.4d0028', 'avc1.42001f', 'avc1.42e01e']

function hasWebCodecs(): boolean {
  return typeof VideoEncoder !== 'undefined' && typeof VideoFrame !== 'undefined'
}

function hasMediaRecorder(): boolean {
  return (
    typeof MediaRecorder !== 'undefined' &&
    typeof HTMLCanvasElement.prototype.captureStream === 'function'
  )
}

export async function pickAvcConfig(
  width: number,
  height: number,
  fps: number,
  bitrate: number,
): Promise<VideoEncoderConfig | null> {
  if (!hasWebCodecs()) return null
  for (const codec of AVC_CODECS) {
    const cfg: VideoEncoderConfig = {
      codec,
      width,
      height,
      bitrate,
      framerate: fps,
      // mp4 容器要的是 avcC 描述（带 SPS/PPS），不是 Annex-B 裸流
      avc: { format: 'avc' },
    }
    try {
      const res = await VideoEncoder.isConfigSupported(cfg)
      if (res.supported) return cfg
    } catch {
      /* 这个档位不支持就试下一个 */
    }
  }
  return null
}

export async function detectEncodeSupport(
  width = 1280,
  height = 720,
  fps = 24,
  bitrate = 2_500_000,
): Promise<EncodeKind> {
  if (await pickAvcConfig(width, height, fps, bitrate)) return 'webcodecs'
  if (hasMediaRecorder() && mediaRecorderMime()) return 'mediarecorder'
  return 'none'
}

function mediaRecorderMime(): string {
  const types = [
    'video/mp4;codecs=avc1.640028',
    'video/mp4',
    'video/webm;codecs=vp9',
    'video/webm;codecs=vp8',
    'video/webm',
  ]
  return types.find((t) => MediaRecorder.isTypeSupported(t)) || ''
}

function abortError(): Error {
  return new DOMException('已取消', 'AbortError')
}

async function encodeWithWebCodecs(job: EncodeJob, cfg: VideoEncoderConfig): Promise<Blob> {
  const { canvas, width, height, fps, duration } = job
  const total = Math.max(1, Math.round(fps * duration))
  const target = new ArrayBufferTarget()
  const muxer = new Muxer({
    target,
    video: { codec: 'avc', width, height, frameRate: fps },
    fastStart: 'in-memory',
  })

  let failure: Error | null = null
  const encoder = new VideoEncoder({
    output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
    error: (err) => {
      failure = err instanceof Error ? err : new Error(String(err))
    },
  })
  encoder.configure(cfg)

  try {
    for (let i = 0; i < total; i++) {
      if (job.signal?.aborted) throw abortError()
      if (failure) throw failure
      job.draw(total > 1 ? i / (total - 1) : 0, i / fps)
      const frame = new VideoFrame(canvas, {
        timestamp: Math.round((i * 1_000_000) / fps),
        duration: Math.round(1_000_000 / fps),
      })
      encoder.encode(frame, { keyFrame: i % fps === 0 })
      frame.close()
      job.onProgress?.(i + 1, total)
      // 编码队列堆太多会吃内存，也让界面失去响应
      while (encoder.encodeQueueSize > 6) await new Promise((r) => setTimeout(r, 4))
      if (i % 4 === 3) await new Promise((r) => setTimeout(r, 0))
    }
    await encoder.flush()
    if (failure) throw failure
  } finally {
    try {
      encoder.close()
    } catch {
      /* 已经因为出错关掉了 */
    }
  }

  muxer.finalize()
  return new Blob([target.buffer], { type: 'video/mp4' })
}

async function encodeWithMediaRecorder(job: EncodeJob, mime: string): Promise<Blob> {
  const { canvas, fps, duration } = job
  const total = Math.max(1, Math.round(fps * duration))
  const stream = canvas.captureStream(fps)
  const recorder = new MediaRecorder(stream, {
    mimeType: mime,
    videoBitsPerSecond: job.bitrate,
  })
  const chunks: BlobPart[] = []
  recorder.ondataavailable = (e) => {
    if (e.data && e.data.size) chunks.push(e.data)
  }
  const finished = new Promise<Blob>((resolve, reject) => {
    recorder.onstop = () => resolve(new Blob(chunks, { type: mime.split(';')[0] }))
    recorder.onerror = () => reject(new Error('录制失败'))
  })

  recorder.start()
  const started = performance.now()
  try {
    await new Promise<void>((resolve, reject) => {
      const tick = () => {
        if (job.signal?.aborted) {
          reject(abortError())
          return
        }
        const elapsed = (performance.now() - started) / 1000
        const t = Math.min(1, elapsed / duration)
        job.draw(t, elapsed)
        job.onProgress?.(Math.min(total, Math.round(t * total)), total)
        if (elapsed >= duration) resolve()
        else requestAnimationFrame(tick)
      }
      tick()
    })
  } finally {
    if (recorder.state !== 'inactive') recorder.stop()
    stream.getTracks().forEach((tr) => tr.stop())
  }
  return finished
}

/** 编码一段视频，返回可直接播放的 Blob */
export async function encodeVideo(job: EncodeJob): Promise<Blob> {
  const cfg = await pickAvcConfig(job.width, job.height, job.fps, job.bitrate)
  if (cfg) return encodeWithWebCodecs(job, cfg)

  const mime = hasMediaRecorder() ? mediaRecorderMime() : ''
  if (mime) return encodeWithMediaRecorder(job, mime)

  throw new Error('当前设备不支持视频编码')
}
