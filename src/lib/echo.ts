/**
 * 同色回响（Color Echo）
 *
 * 在全部历史里，找出和某一天「看起来是同一种颜色」的其他日子。
 *
 * 为什么这个功能长在这里而不是别处：本应用的每条记录都有自己的主色，
 * 于是「颜色」天然成了一个可以横向检索的维度。别的日记应用能按日期、按标签、
 * 按文字搜，但搜不了「和这天一个颜色的日子」——因为它们根本没有为每一天存色。
 *
 * 实现分三步：
 *   1. 把 hsl 字符串解析成 (色相, 饱和度, 亮度) 三元组；
 *   2. 算距离时色相占大头（0.68），饱和与亮度各 0.16——
 *      因为主色已被压进窄区间，饱和亮度本来差异就小，真正决定「像不像」的是色相；
 *   3. 色相走圆环最短距离，跨过 0°/360° 的红色和粉色才算相近。
 */
import { dayHueAsync } from './hue'

export type Echo = {
  date: string
  /** 那一天的主色，直接拿来当色块 */
  hue: string
  /** 0 = 完全同色，越大越不像 */
  dist: number
  /** 距离对应的说法，用于界面文案 */
  label: string
}

export type EchoCandidate = { date: string; src: string }

type Vec = [number, number, number]

/** 只匹配本模块自己生成的格式，避免把半截字符串解析成黑色 */
const HSL_RE = /^hsl\(\s*([\d.]+)\s+([\d.]+)%\s+([\d.]+)%\s*\)$/

/** 超过这个距离就不算「同色」了，宁可不显示也不要凑数 */
const THRESHOLD = 0.11

function parseHsl(s: string): Vec | null {
  const m = HSL_RE.exec(s.trim())
  if (!m) return null
  return [Number(m[1]), Number(m[2]) / 100, Number(m[3]) / 100]
}

/** 色相在圆环上的最短距离，归一到 0..1 */
function hueGap(a: number, b: number): number {
  const d = Math.abs(a - b) % 360
  return (d > 180 ? 360 - d : d) / 180
}

function distance(a: Vec, b: Vec): number {
  return hueGap(a[0], b[0]) * 0.68 + Math.abs(a[1] - b[1]) * 0.16 + Math.abs(a[2] - b[2]) * 0.16
}

function labelOf(dist: number): string {
  if (dist < 0.035) return '几乎同一种颜色'
  if (dist < 0.07) return '很接近的颜色'
  return '同一个色系'
}

/** 并发上限：一次解几百张图会把主线程占满，分 6 路走既快又不卡 */
async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length)
  let cursor = 0
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    for (;;) {
      const i = cursor++
      if (i >= items.length) return
      out[i] = await fn(items[i])
    }
  })
  await Promise.all(workers)
  return out
}

/**
 * 找和当前这天颜色相近的其他日子。
 *
 * @param currentDate 当前日期，从候选里排除自己
 * @param currentHue  当前这天的主色；传空表示这天没有颜色，直接返回空
 * @param candidates  有照片的日子与封面地址
 * @param limit       最多返回几条
 */
export async function findEchoes(
  currentDate: string,
  currentHue: string,
  candidates: EchoCandidate[],
  limit = 3,
): Promise<Echo[]> {
  const base = parseHsl(currentHue)
  if (!base) return []

  const pool = candidates.filter((c) => c.date !== currentDate && !!c.src)

  const scored = await mapLimit<EchoCandidate, Echo | null>(pool, 6, async (c) => {
    const hue = await dayHueAsync(c.date, c.src)
    // 空字符串 = 这张图没有可用颜色（无照片 / 解码失败），不参与比较
    if (!hue) return null
    const v = parseHsl(hue)
    if (!v) return null
    const dist = distance(base, v)
    return { date: c.date, hue, dist, label: labelOf(dist) }
  })

  return scored
    .filter((e): e is Echo => e !== null && e.dist <= THRESHOLD)
    .sort((a, b) => a.dist - b.dist || b.date.localeCompare(a.date))
    .slice(0, limit)
}

/** 把 2026-03-14 说成「3月14日」，跨年时带上年份 */
export function echoLabel(date: string, currentDate: string): string {
  const [y, m, d] = date.split('-').map(Number)
  const sameYear = date.slice(0, 4) === currentDate.slice(0, 4)
  return sameYear ? `${m}月${d}日` : `${y}年${m}月`
}
