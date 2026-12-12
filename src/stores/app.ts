import { reactive, computed, watch } from 'vue'
import { idbDel, idbGet, idbKeys, idbSet } from '@/lib/idb'
import { todayKey, toKey, fromKey } from '@/lib/date'
import { BRAND, DOC_VERSION } from '@/lib/brand'
import { toast } from '@/lib/toast'

export type Rec = {
  id: string
  /** YYYY-MM-DD，一天一条 */
  date: string
  text: string
  /** dataURL 列表，第一张是封面 */
  photos: string[]
  /**
   * 魔法工坊生成的视频（dataURL，video/mp4）。
   *
   * 和 photos 一样按记录分键存，本体不进索引 —— 一条 3 秒 720p 的 H.264
   * 约 1~2MB，base64 之后更大，跟着索引全量重写会拖垮每一次输入。
   */
  videos: string[]
  mood: string
  weather: string
  location: string
  tags: string[]
  starred: boolean
  createdAt: number
  updatedAt?: number
}

export type ThemeMode = 'auto' | 'light' | 'dark'

export type Settings = {
  nickname: string
  avatar: string
  mondayFirst: boolean
  showDate: boolean
  watermark: boolean
  signature: string
  tagOrder: string[]
  /** 外观：跟随系统 / 浅色 / 深色 */
  theme: ThemeMode
  /** 隐私政策同意状态：未同意不进入应用 */
  privacyAccepted: boolean
  privacyAcceptedAt: number
  privacyVersion: string
  /** 首次引导是否完成 */
  onboarded: boolean
  /** 是否已经解释过相机/相册权限用途 */
  permissionExplained: boolean
}

type State = {
  ready: boolean
  records: Rec[]
  settings: Settings
}

const DEFAULT_SETTINGS: Settings = {
  nickname: '拾光的人',
  avatar: '',
  mondayFirst: true,
  showDate: true,
  watermark: true,
  signature: '',
  tagOrder: [],
  theme: 'auto',
  privacyAccepted: false,
  privacyAcceptedAt: 0,
  privacyVersion: '',
  onboarded: false,
  permissionExplained: false,
}

export const state = reactive<State>({
  ready: false,
  records: [],
  settings: { ...DEFAULT_SETTINGS },
})

const K_RECORDS = 'records'
const K_SETTINGS = 'settings'
/**
 * 照片按记录分键存：`photos:<记录id>`。
 *
 * 一条记录可能带 9 张、几 MB 的 base64；如果跟着 records 一起全量重写，
 * 每打一个字都要序列化整个库，记录攒到几百条就会卡死。分开之后，
 * 索引只有几十 KB，照片只在真的变了时才写。
 */
const P_PHOTOS = 'photos:'
/** 视频与照片同构：索引只留条数，本体按 `videos:<记录id>` 单独存 */
const P_VIDEOS = 'videos:'

let saveTimer: number | undefined
let writeQueue: Promise<void> = Promise.resolve()

/** 已落盘的照片签名，用来跳过没变的记录 */
const photoSig = new Map<string, number>()
/** 已落盘的视频签名 */
const videoSig = new Map<string, number>()

/**
 * 照片数组的轻量指纹：必须**对顺序敏感**。
 *
 * 只累加条数和大小时，把第 3 张拖到第 1 位算出来的值一模一样，写入会被跳过，
 * 于是「拖完保存，重进还是原顺序」。这里按位置做滚动哈希，只吃长度和首尾字符，
 * 不去遍历几 MB 的 base64。
 */
function sigOf(photos: string[]): number {
  let sig = photos.length * 31 + 7
  for (const p of photos) {
    const c1 = p.length >= 1 ? p.charCodeAt(p.length - 1) : 0
    const c2 = p.length >= 2 ? p.charCodeAt(p.length - 2) : 0
    const tail = c1 + c2 * 7
    sig = (Math.imul(sig, 31) + p.length * 13 + tail) & 0x7fffffff
  }
  return sig
}

function enqueueWrite(): Promise<void> {
  writeQueue = writeQueue.then(() => writeAll(), () => writeAll())
  return writeQueue
}

function persist() {
  window.clearTimeout(saveTimer)
  saveTimer = window.setTimeout(() => {
    void enqueueWrite()
  }, 220)
}

/** 立即将当前状态写入 IndexedDB（还原/清空等关键操作后调用，防止未落盘即关闭） */
export async function flushPersist(): Promise<void> {
  window.clearTimeout(saveTimer)
  saveTimer = undefined
  await enqueueWrite()
}

async function writeAll(): Promise<void> {
  try {
    for (const r of state.records) {
      const sig = sigOf(r.photos)
      if (photoSig.get(r.id) !== sig) {
        await idbSet(P_PHOTOS + r.id, [...r.photos])
        photoSig.set(r.id, sig)
      }
      const vsig = sigOf(r.videos)
      if (videoSig.get(r.id) !== vsig) {
        await idbSet(P_VIDEOS + r.id, [...r.videos])
        videoSig.set(r.id, vsig)
      }
    }
    // 索引不带照片和视频本体：单条记录此时只有几百字节
    const index = state.records.map((r) =>
      JSON.parse(JSON.stringify({ ...r, photos: [], videos: [] })),
    )
    await idbSet(K_RECORDS, index)
    await idbSet(K_SETTINGS, JSON.parse(JSON.stringify(state.settings)))

    // 删掉的记录不能把照片和视频留在库里
    const alive = new Set(state.records.map((r) => r.id))
    for (const key of await idbKeys(P_PHOTOS)) {
      const id = key.slice(P_PHOTOS.length)
      if (!alive.has(id)) {
        await idbDel(key)
        photoSig.delete(id)
      }
    }
    for (const key of await idbKeys(P_VIDEOS)) {
      const id = key.slice(P_VIDEOS.length)
      if (!alive.has(id)) {
        await idbDel(key)
        videoSig.delete(id)
      }
    }
  } catch (err) {
    // 空间吃满时不能悄悄失败 —— 用户会以为已经存上了
    console.error('[store] 保存失败', err)
    toast('本地空间不够了，删掉几张照片或几条旧记录再试')
  }
}

/** 底图扩展名换过两代（.svg → .webp），旧记录里的路径要跟着改，否则全是裂图 */
function fixPhotoSrc(src: string): string {
  const m = /^atmo\/([a-z]+)\.svg$/.exec(src)
  return m ? `atmo/${m[1]}.webp` : src
}

export function normalizeRecord(r: Partial<Rec>): Rec | null {
  if (!r || typeof r.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(r.date)) return null
  return {
    id: r.id || newId(),
    date: r.date,
    text: typeof r.text === 'string' ? r.text : '',
    photos: Array.isArray(r.photos)
      ? r.photos.filter((p) => typeof p === 'string').map(fixPhotoSrc)
      : [],
    videos: Array.isArray(r.videos) ? r.videos.filter((v) => typeof v === 'string') : [],
    mood: r.mood || '',
    weather: r.weather || '',
    location: r.location || '',
    tags: Array.isArray(r.tags) ? r.tags.filter((t) => typeof t === 'string' && t.trim()) : [],
    starred: !!r.starred,
    createdAt: r.createdAt || Date.now(),
    updatedAt: r.updatedAt,
  }
}

const normalize = normalizeRecord

export async function initStore() {
  const [recs, settings] = await Promise.all([idbGet<Partial<Rec>[]>(K_RECORDS), idbGet<Settings>(K_SETTINGS)])

  const loaded: Rec[] = []
  if (Array.isArray(recs)) {
    for (const raw of recs) {
      let photos = Array.isArray(raw?.photos) ? raw.photos : []
      let separate = false
      // 2.3 之前照片是和记录一起存的；读到旧格式就顺手带走，下次保存自动迁移
      if (!photos.length && raw?.id) {
        const chunk = await idbGet<string[]>(P_PHOTOS + raw.id)
        if (Array.isArray(chunk) && chunk.length) {
          photos = chunk
          separate = true
        }
      }
      const rec = normalize({ ...raw, photos })
      if (!rec) continue
      // 视频只有分片这一种存法；索引里留了条数就说明分片在
      if (raw?.id) {
        const vchunk = await idbGet<string[]>(P_VIDEOS + raw.id)
        if (Array.isArray(vchunk) && vchunk.length) {
          rec.videos = vchunk.filter((v) => typeof v === 'string')
          videoSig.set(rec.id, sigOf(rec.videos))
        }
      }
      loaded.push(rec)
      // 只有从分片读出来的才记签名；旧格式要留空，第一次保存时才会真正写进去
      if (separate) photoSig.set(rec.id, sigOf(rec.photos))
    }
  }

  // 空数据就从零开始 —— 不塞任何演示记录，用户写的第一条就是第一条
  state.records = loaded

  state.settings = { ...DEFAULT_SETTINGS, ...(settings || {}) }
  // 协议版本升级时重新征求意见
  if (state.settings.privacyAccepted && state.settings.privacyVersion !== DOC_VERSION) {
    state.settings.privacyAccepted = false
  }
  state.ready = true

  // 初始化后写一次：把旧格式迁移到分片、清掉已删记录的照片
  persist()
  watch(() => state.records, persist, { deep: true })
  watch(() => state.settings, persist, { deep: true })
}

/* ---------------- 查询 ---------------- */

export const byDate = computed<Map<string, Rec>>(() => {
  const m = new Map<string, Rec>()
  for (const r of state.records) m.set(r.date, r)
  return m
})

/** 倒序记录（首页日流、图墙都用它） */
export const recordsDesc = computed<Rec[]>(() =>
  [...state.records].sort((a, b) => b.date.localeCompare(a.date)),
)

export const starredRecords = computed<Rec[]>(() => recordsDesc.value.filter((r) => r.starred))

export function recordOf(key: string): Rec | undefined {
  return byDate.value.get(key)
}

export const allPhotos = computed(() => {
  const list: { date: string; src: string; id: string; index: number }[] = []
  for (const r of recordsDesc.value) {
    r.photos.forEach((src, i) => list.push({ date: r.date, src, id: `${r.id}#${i}`, index: i }))
  }
  return list
})

export const allTags = computed(() => {
  const m = new Map<string, number>()
  for (const r of state.records) {
    for (const t of r.tags) {
      if (t && t.trim()) m.set(t, (m.get(t) || 0) + 1)
    }
  }
  return [...m.entries()].sort((a, b) => b[1] - a[1]).map(([name, count]) => ({ name, count }))
})

function streakOf(keys: Set<string>): number {
  let streak = 0
  const d = new Date()
  for (;;) {
    const k = toKey(d)
    if (keys.has(k)) {
      streak++
      d.setDate(d.getDate() - 1)
    } else if (streak === 0 && k === todayKey()) {
      d.setDate(d.getDate() - 1)
    } else break
  }
  return streak
}

function longestStreakOf(sortedKeys: string[]): number {
  let best = 0
  let cur = 0
  let prev: number | null = null
  for (const k of sortedKeys) {
    const t = fromKey(k).getTime()
    if (prev !== null && Math.round((t - prev) / 86400000) === 1) cur++
    else cur = 1
    prev = t
    if (cur > best) best = cur
  }
  return best
}

export const stats = computed(() => {
  const keys = [...new Set(state.records.map((r) => r.date))].sort()
  const photos = state.records.reduce((n, r) => n + r.photos.length, 0)
  const videos = state.records.reduce((n, r) => n + r.videos.length, 0)
  const months = new Set(keys.map((k) => k.slice(0, 7))).size
  const sorted = [...keys].sort()
  return {
    total: state.records.length,
    days: keys.length,
    photos,
    videos,
    months,
    streak: streakOf(new Set(keys)),
    longest: longestStreakOf(sorted),
    firstDate: sorted[0] || '',
    lastDate: sorted[sorted.length - 1] || '',
    words: state.records.reduce((n, r) => n + r.text.length, 0),
  }
})

/** 某月的记录统计 */
export function monthStats(year: number, month: number) {
  const prefix = `${year}-${String(month + 1).padStart(2, '0')}`
  const list = state.records.filter((r) => r.date.startsWith(prefix))
  return {
    days: list.length,
    photos: list.reduce((n, r) => n + r.photos.length, 0),
    list,
  }
}

/** 指定年份的记录统计（供日历年视图精确展示当年数字） */
export function yearStats(year: number) {
  const prefix = `${year}-`
  const list = state.records.filter((r) => r.date.startsWith(prefix))
  const keys = [...new Set(list.map((r) => r.date))].sort()
  const months = new Set(keys.map((k) => k.slice(0, 7))).size
  return {
    days: keys.length,
    photos: list.reduce((n, r) => n + r.photos.length, 0),
    months,
    longest: longestStreakOf(keys),
    words: list.reduce((n, r) => n + r.text.length, 0),
    list,
  }
}

/** 心情分布 */
export const moodCounts = computed(() => {
  const m = new Map<string, number>()
  for (const r of state.records) if (r.mood) m.set(r.mood, (m.get(r.mood) || 0) + 1)
  return [...m.entries()].sort((a, b) => b[1] - a[1]).map(([key, count]) => ({ key, count }))
})

/** 地点 Top N */
export const topLocations = computed(() => {
  const m = new Map<string, number>()
  for (const r of state.records) if (r.location) m.set(r.location, (m.get(r.location) || 0) + 1)
  return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([name, count]) => ({ name, count }))
})

/** 近 12 个月的记录天数（含本月，用于柱状图） */
export const monthlyTrend = computed(() => {
  const out: { key: string; label: string; days: number; photos: number }[] = []
  const now = new Date()
  for (let i = 11; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1)
    const prefix = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
    const list = state.records.filter((r) => r.date.startsWith(prefix))
    out.push({
      key: prefix,
      label: `${d.getMonth() + 1}月`,
      days: list.length,
      photos: list.reduce((n, r) => n + r.photos.length, 0),
    })
  }
  return out
})

/** 往年今天 */
export const onThisDay = computed<Rec[]>(() => {
  const now = new Date()
  const mm = String(now.getMonth() + 1).padStart(2, '0')
  const dd = String(now.getDate()).padStart(2, '0')
  const suffix = `-${mm}-${dd}`
  return state.records
    .filter((r) => r.date.endsWith(suffix) && r.date.slice(0, 4) !== String(now.getFullYear()))
    .sort((a, b) => b.date.localeCompare(a.date))
})

/** 随机回顾一条（下拉刷新用） */
export function randomMemory(excludeDate?: string): Rec | undefined {
  const pool = state.records.filter((r) => r.date !== excludeDate)
  if (!pool.length) return undefined
  return pool[Math.floor(Math.random() * pool.length)]
}

export type SearchFilter = {
  q?: string
  tag?: string
  mood?: string
  starred?: boolean
  withPhoto?: boolean
  from?: string
  to?: string
}

export function searchRecords(f: SearchFilter): Rec[] {
  const q = (f.q || '').trim().toLowerCase()
  return recordsDesc.value.filter((r) => {
    if (f.tag && !r.tags.includes(f.tag)) return false
    if (f.mood && r.mood !== f.mood) return false
    if (f.starred && !r.starred) return false
    if (f.withPhoto && !r.photos.length) return false
    if (f.from && r.date < f.from) return false
    if (f.to && r.date > f.to) return false
    if (q) {
      const hay = [r.text, r.location, r.tags.join(' '), r.date].join(' ').toLowerCase()
      if (!hay.includes(q)) return false
    }
    return true
  })
}

/* ---------------- 写入 ---------------- */

export function newId(): string {
  return 'r-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7)
}

export function emptyRecord(date: string): Rec {
  return {
    id: newId(),
    date,
    text: '',
    photos: [],
    videos: [],
    mood: '',
    weather: '',
    location: '',
    tags: [],
    starred: false,
    createdAt: Date.now(),
  }
}

export function upsertRecord(rec: Rec) {
  const next = { ...rec, updatedAt: Date.now() }
  const i = state.records.findIndex((r) => r.date === rec.date || r.id === rec.id)
  if (i >= 0) {
    state.records[i] = next
  } else {
    state.records.push(next)
    state.records.sort((a, b) => a.date.localeCompare(b.date))
  }
}

/** 删除单条，返回被删记录（用于撤销） */
export function deleteRecord(id: string): Rec | undefined {
  const i = state.records.findIndex((r) => r.id === id)
  if (i < 0) return undefined
  const [removed] = state.records.splice(i, 1)
  return removed
}

/** 批量删除，返回被删记录数组（用于撤销） */
export function deleteRecords(ids: string[]): Rec[] {
  const set = new Set(ids)
  const removed: Rec[] = []
  state.records = state.records.filter((r) => {
    if (set.has(r.id)) {
      removed.push(r)
      return false
    }
    return true
  })
  return removed
}

export function restoreRecords(recs: Rec[]) {
  const existing = new Set(state.records.map((r) => r.id))
  for (const r of recs) if (!existing.has(r.id)) state.records.push(r)
  state.records.sort((a, b) => a.date.localeCompare(b.date))
}

export function toggleStar(id: string): boolean {
  const r = state.records.find((x) => x.id === id)
  if (!r) return false
  r.starred = !r.starred
  return r.starred
}

export function addTagToRecords(ids: string[], tag: string) {
  const t = tag.trim()
  if (!t) return
  const set = new Set(ids)
  for (const r of state.records) {
    if (set.has(r.id) && !r.tags.includes(t)) r.tags.push(t)
  }
}

export function patchSettings(p: Partial<Settings>) {
  Object.assign(state.settings, p)
}

export function acceptPrivacy() {
  state.settings.privacyAccepted = true
  state.settings.privacyAcceptedAt = Date.now()
  state.settings.privacyVersion = DOC_VERSION
}

export function revokePrivacy() {
  state.settings.privacyAccepted = false
  state.settings.privacyAcceptedAt = 0
  state.settings.privacyVersion = ''
}

export async function clearAll() {
  state.records = []
  await flushPersist()
}

export function exportJSON(): string {
  return JSON.stringify(
    {
      app: 'shiguang',
      version: 2,
      appVersion: BRAND.version,
      exportedAt: new Date().toISOString(),
      records: state.records,
      settings: { ...state.settings, privacyAccepted: false },
    },
    null,
    2,
  )
}

export function importJSON(text: string) {
  const data = JSON.parse(text)
  const raw = Array.isArray(data) ? data : data.records
  if (!Array.isArray(raw)) throw new Error('文件格式不正确')
  const list = raw.map(normalize).filter((r): r is Rec => !!r)
  if (!list.length) throw new Error('文件里没有可用的记录')
  state.records = list.sort((a, b) => a.date.localeCompare(b.date))
  if (data.settings) {
    const s = { ...data.settings } as Partial<Settings>
    delete s.privacyAccepted
    delete s.privacyAcceptedAt
    delete s.privacyVersion
    state.settings = { ...state.settings, ...s }
  }
}
