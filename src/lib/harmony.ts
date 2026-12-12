/**
 * 鸿蒙（HarmonyOS）能力桥
 *
 * 界面仍是同一份 Vue 构建产物，跑在 ArkWeb 里；ArkTS 侧通过 javaScriptProxy
 * 把 `window.harmonyBridge` 注入页面，只补「浏览器做不到的事」。
 *
 * 与 Android 侧（Capacitor）的对应关系：
 *   Camera 插件        → harmonyBridge.pickPhoto
 *   MediaStore 插件    → harmonyBridge.saveImage
 *   Filesystem + Share → harmonyBridge.shareImage / saveText
 *   Haptics            → harmonyBridge.haptic
 *   StatusBar          → harmonyBridge.setStatusBar
 *   App.exitApp        → harmonyBridge.exitApp
 *
 * 约定：同步能力直接返回值；异步能力最后一个参数是 reqId，
 * 完成后由原生回调 window.__harmonyResolve(reqId, json)。
 */

interface HarmonyNative {
  version(): string
  haptic(kind: string): void
  /** max：一次最多选几张，拍照固定 1 张 */
  pickPhoto(source: string, max: number, reqId: string): void
  pickText(reqId: string): void
  saveImage(base64: string, name: string, reqId: string): void
  saveVideo(base64: string, name: string, reqId: string): void
  shareImage(base64: string, name: string, text: string, reqId: string): void
  saveText(text: string, name: string, reqId: string): void
  setStatusBar(dark: boolean, color: string): void
  exitApp(): void
}

export interface HarmonyPayload {
  ok?: boolean
  dataUrl?: string
  text?: string
  /** 多选时实际取到的张数 */
  count?: number
  /** cancel / denied / nocam / error / timeout … */
  reason?: string
}

const bridge: HarmonyNative | null =
  typeof window !== 'undefined' ? ((window as unknown as { harmonyBridge?: HarmonyNative }).harmonyBridge ?? null) : null

export const isHarmony = !!bridge

const pending = new Map<string, (p: HarmonyPayload) => void>()

/**
 * 多选照片时的「边取边给」通道。
 *
 * 一次选 9 张，如果等全部压完再拼成一个大 JSON 回灌，单条 runJavaScript 要传
 * 5~8MB 字符串：慢，而且中途出错就全丢。改成每压好一张回调一次，图片按顺序
 * 一个个出现在列表里，用户能立刻看到进展。键是同一个 reqId。
 */
type PhotoStream = (url: string, index: number, total: number) => void
const streams = new Map<string, PhotoStream>()
let seq = 0

if (typeof window !== 'undefined') {
  const w = window as unknown as {
    __harmonyResolve?: (id: string, json: string) => void
    __harmonyPhotoOne?: (id: string, dataUrl: string, index: number, total: number) => void
  }

  w.__harmonyResolve = (id: string, json: string) => {
    const done = pending.get(id)
    if (!done) return
    pending.delete(id)
    streams.delete(id)
    let payload: HarmonyPayload = { ok: false, reason: 'error' }
    try {
      payload = JSON.parse(json) as HarmonyPayload
    } catch {
      /* 保持失败态，避免回调丢失把界面卡住 */
    }
    done(payload)
  }

  w.__harmonyPhotoOne = (id: string, dataUrl: string, index: number, total: number) => {
    streams.get(id)?.(dataUrl, index, total)
  }
}

/** 调一次原生异步方法，等它回调；超时兜底，防止界面永远 busy */
function call(
  fn: keyof HarmonyNative,
  args: unknown[],
  timeout: number,
  onPhoto?: PhotoStream,
): Promise<HarmonyPayload> {
  return new Promise((resolve) => {
    if (!bridge) {
      resolve({ ok: false, reason: 'error' })
      return
    }
    const id = `h${++seq}`
    if (onPhoto) streams.set(id, onPhoto)
    const timer = setTimeout(() => {
      pending.delete(id)
      streams.delete(id)
      resolve({ ok: false, reason: 'timeout' })
    }, timeout)
    pending.set(id, (p) => {
      clearTimeout(timer)
      streams.delete(id)
      resolve(p)
    })
    try {
      ;(bridge[fn] as (...a: unknown[]) => void)(...args, id)
    } catch (err) {
      clearTimeout(timer)
      pending.delete(id)
      streams.delete(id)
      resolve({ ok: false, reason: String(err) })
    }
  })
}

export function harmonyHaptic(kind: 'light' | 'select' | 'success'): void {
  try {
    bridge?.haptic(kind)
  } catch {
    /* 设备不支持就静默 */
  }
}

export function harmonyPickPhoto(
  source: 'camera' | 'album',
  max = 1,
  onPhoto?: PhotoStream,
): Promise<HarmonyPayload> {
  return call('pickPhoto', [source, max], 180_000, onPhoto)
}

export function harmonyPickText(): Promise<HarmonyPayload> {
  return call('pickText', [], 120_000)
}

export function harmonySaveImage(base64: string, name: string): Promise<HarmonyPayload> {
  return call('saveImage', [base64, name], 60_000)
}

/** 存视频必须走单独的桥方法：按 IMAGE 建相册条目的话，成片在相册里根本扫不出来 */
export function harmonySaveVideo(base64: string, name: string): Promise<HarmonyPayload> {
  return call('saveVideo', [base64, name], 60_000)
}

export function harmonyShareImage(base64: string, name: string, text: string): Promise<HarmonyPayload> {
  return call('shareImage', [base64, name, text], 60_000)
}

export function harmonySaveText(text: string, name: string): Promise<HarmonyPayload> {
  return call('saveText', [text, name], 60_000)
}

export function harmonySetStatusBar(dark: boolean, color: string): void {
  try {
    bridge?.setStatusBar(dark, color)
  } catch {
    /* 早期版本没有这个能力，忽略 */
  }
}

export function harmonyExit(): void {
  try {
    bridge?.exitApp()
  } catch {
    /* 忽略 */
  }
}
