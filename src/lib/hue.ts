/**
 * 每日主色（Day Hue）
 *
 * 从当天第一张照片里算出一个人眼舒服的主色，用作日历格子的小点、
 * 月度「色谱」条和详情页的细装饰线。这是本站区别于同类产品的核心视觉语言：
 * 界面颜色由你的照片决定，而不是由设计师预设。
 *
 * 实现要点：
 * 1. 把图画到 12×12 的小画布再读像素，成本极低（一张 < 1ms）；
 * 2. 丢掉过曝、过暗和近乎透明的像素，避免白墙/夜景把颜色拉灰；
 * 3. 结果压进 HSL 的「安全区」（S 30–52%，L 40–58%），保证在深浅主题下都能看清；
 * 4. 结果按图片地址缓存，切页不重复计算。
 */
import { reactive } from 'vue'

const cache = reactive<Record<string, string>>({})
const daySrcMap = new Map<string, string>()
const pending = new Set<string>()

const SIZE = 12
/** 兜底色：品牌朱砂 */
const FALLBACK = 'hsl(33 58% 46%)'

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rr = r / 255
  const gg = g / 255
  const bb = b / 255
  const max = Math.max(rr, gg, bb)
  const min = Math.min(rr, gg, bb)
  const l = (max + min) / 2
  if (max === min) return [0, 0, l]
  const d = max - min
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
  let h: number
  if (max === rr) h = ((gg - bb) / d + (gg < bb ? 6 : 0)) / 6
  else if (max === gg) h = ((bb - rr) / d + 2) / 6
  else h = ((rr - gg) / d + 4) / 6
  return [h * 360, s, l]
}

/** 把任意颜色压进 UI 安全区 */
function normalize(r: number, g: number, b: number): string {
  const [h, s, l] = rgbToHsl(r, g, b)
  const S = Math.min(0.52, Math.max(0.3, s))
  const L = Math.min(0.58, Math.max(0.4, l))
  return `hsl(${Math.round(h)} ${Math.round(S * 100)}% ${Math.round(L * 100)}%)`
}

/**
 * 算出主色；**算不出来返回 null**。
 *
 * 和下面的 computeHue 的区别很重要：null 才能表达「这张图没有颜色」。
 * 「同色回响」靠这一点排除掉解码失败的照片，否则一批兜底色会被当成
 * 真的同色日子推荐出来。
 */
async function computeHueOrNull(src: string): Promise<string | null> {
  try {
    const img = new Image()
    img.decoding = 'async'
    img.src = src
    await img.decode()

    const canvas = document.createElement('canvas')
    canvas.width = SIZE
    canvas.height = SIZE
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) return null
    ctx.drawImage(img, 0, 0, SIZE, SIZE)
    const { data } = ctx.getImageData(0, 0, SIZE, SIZE)

    let r = 0
    let g = 0
    let b = 0
    let n = 0
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] < 200) continue
      const lum = (0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]) / 255
      if (lum > 0.93 || lum < 0.07) continue
      r += data[i]
      g += data[i + 1]
      b += data[i + 2]
      n++
    }
    if (!n) return null
    return normalize(r / n, g / n, b / n)
  } catch {
    return null
  }
}

/** 计算主色。失败时返回品牌色，绝不抛异常打断渲染。 */
export async function computeHue(src: string): Promise<string> {
  return (await computeHueOrNull(src)) ?? FALLBACK
}

/** 取缓存值（同步，可能为空） */
export function hueOf(src: string | undefined): string {
  if (!src) return FALLBACK
  return cache[src] || FALLBACK
}

/** 确保某张图的主色已算好；重复调用不会重复计算 */
export function ensureHue(src: string | undefined): void {
  if (!src || cache[src] || pending.has(src)) return
  pending.add(src)
  void computeHue(src)
    .then((c) => {
      cache[src] = c
    })
    .finally(() => pending.delete(src))
}

const dayPending = new Set<string>()

function srcKeyOf(src: string): string {
  return `${src.length}:${src.slice(-40)}`
}

/** 还原或清空数据时重置日期色缓存，避免日历和色谱残留旧颜色 */
export function resetHueCache(): void {
  for (const k of Object.keys(cache)) {
    if (k.startsWith('@')) delete cache[k]
  }
  daySrcMap.clear()
  dayPending.clear()
}

/** 某天的日期主色（用于日历点、色谱条）；封面图变更时自动重算 */
export function ensureDayHue(date: string, src: string | undefined): void {
  const key = '@' + date
  if (!src) return
  const fp = srcKeyOf(src)
  if (daySrcMap.get(date) === fp && cache[key]) return
  if (dayPending.has(key + '|' + fp)) return
  daySrcMap.set(date, fp)
  if (cache[src]) {
    cache[key] = cache[src]
    return
  }
  const tag = key + '|' + fp
  dayPending.add(tag)
  void computeHue(src)
    .then((c) => {
      cache[src] = c
      if (daySrcMap.get(date) === fp) cache[key] = c
    })
    .finally(() => dayPending.delete(tag))
}

export function dayHue(date: string): string {
  return cache['@' + date] || FALLBACK
}

/** 同一张图的解码只跑一次，多个等待方共享结果 */
const inflight = new Map<string, Promise<string | null>>()

/**
 * 等某天主色算好，可取 await。
 *
 * 返回空字符串表示「这一天没有可用的颜色」（没照片，或照片解码失败）——
 * 调用方据此跳过，而不是拿品牌兜底色去冒充真实颜色。
 */
export async function dayHueAsync(date: string, src: string | undefined): Promise<string> {
  if (!src) return ''
  const key = '@' + date
  const fp = srcKeyOf(src)
  if (daySrcMap.get(date) === fp && cache[key]) return cache[key]

  if (cache[src]) {
    daySrcMap.set(date, fp)
    cache[key] = cache[src]
    return cache[src]
  }

  let job = inflight.get(src)
  if (!job) {
    job = computeHueOrNull(src).finally(() => inflight.delete(src))
    inflight.set(src, job)
  }

  const color = await job
  if (!color) return ''
  cache[src] = color
  daySrcMap.set(date, fp)
  cache[key] = color
  return color
}
