/** 日期工具：全部使用本地时区的 YYYY-MM-DD 字符串作为主键 */

export const WEEK_CN = ['日', '一', '二', '三', '四', '五', '六']
export const WEEK_FULL = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六']
export const MONTH_CN = [
  '一月', '二月', '三月', '四月', '五月', '六月',
  '七月', '八月', '九月', '十月', '十一月', '十二月',
]

export function pad(n: number): string {
  return n < 10 ? '0' + n : String(n)
}

export function toKey(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

export function fromKey(key: string): Date {
  const [y, m, d] = key.split('-').map(Number)
  return new Date(y, m - 1, d)
}

export function todayKey(): string {
  return toKey(new Date())
}

export function dayOfYear(d: Date): number {
  const start = new Date(d.getFullYear(), 0, 1)
  return Math.floor((d.getTime() - start.getTime()) / 86400000) + 1
}

export function daysInYear(year: number): number {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0 ? 366 : 365
}

/** 返回该月的日历网格（周一或周日起始），补足 6 行以外的空位 */
export function monthGrid(year: number, month: number, mondayFirst: boolean): (string | null)[] {
  const first = new Date(year, month, 1)
  const offsetRaw = first.getDay() // 0=周日
  const offset = mondayFirst ? (offsetRaw + 6) % 7 : offsetRaw
  const total = new Date(year, month + 1, 0).getDate()
  const cells: (string | null)[] = []
  for (let i = 0; i < offset; i++) cells.push(null)
  for (let d = 1; d <= total; d++) cells.push(`${year}-${pad(month + 1)}-${pad(d)}`)
  while (cells.length % 7 !== 0) cells.push(null)
  return cells
}

export function weekDays(anchor: Date, mondayFirst: boolean): Date[] {
  const dow = anchor.getDay()
  const back = mondayFirst ? (dow + 6) % 7 : dow
  const start = new Date(anchor)
  start.setDate(anchor.getDate() - back)
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(start)
    d.setDate(start.getDate() + i)
    return d
  })
}

export function weekOfYear(d: Date, mondayFirst: boolean): number {
  const t = new Date(d.getFullYear(), d.getMonth(), d.getDate())
  const dow = mondayFirst ? (t.getDay() + 6) % 7 : t.getDay()
  t.setDate(t.getDate() - dow + 3) // 周四所在周
  const firstThursday = new Date(t.getFullYear(), 0, 4)
  const fdow = mondayFirst ? (firstThursday.getDay() + 6) % 7 : firstThursday.getDay()
  firstThursday.setDate(firstThursday.getDate() - fdow + 3)
  return 1 + Math.round((t.getTime() - firstThursday.getTime()) / (7 * 86400000))
}

export function fmtCN(key: string): string {
  const d = fromKey(key)
  return `${d.getFullYear()} 年 ${d.getMonth() + 1} 月 ${d.getDate()} 日`
}

export function weekdayCN(key: string): string {
  return WEEK_FULL[fromKey(key).getDay()]
}

/** 相对描述：今天 / 昨天 / 3 天前 */
export function relativeCN(key: string): string {
  const diff = Math.round(
    (fromKey(todayKey()).getTime() - fromKey(key).getTime()) / 86400000,
  )
  if (diff === 0) return '今天'
  if (diff === 1) return '昨天'
  if (diff === 2) return '前天'
  if (diff < 0) return `${-diff} 天后`
  return `${diff} 天前`
}
