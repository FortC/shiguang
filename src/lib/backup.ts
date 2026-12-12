/**
 * 本地化存储与备份还原引擎
 *
 * 提供四项能力：
 * 1. 本机存储持久化申请（navigator.storage.persist）与实时空间统计；
 * 2. 本机快照库：一键创建带 SHA-256 完整性校验的本地快照（保留最近 10 份），
 *    在 Android 原生端同时落盘到应用私有目录，且在覆盖还原/清空前自动生成安全快照；
 * 3. 设备文件导出：Android 10+ 可直接写入手机「Download/拾光备份/」公共下载目录
 *    （卸载应用也不丢），亦支持系统分享面板导出与 Web 文件下载；
 * 4. 还原预览与多策略合并：兼容 v1 / v2 / v3 备份格式，支持「智能合并（同日保留较新）」
 *    、「备份优先合并」与「完全覆盖」，还原后立即同步落盘 IndexedDB。
 */
import { registerPlugin } from '@capacitor/core'
import { idbDel, idbGet, idbKeys, idbSet } from './idb'
import { BRAND } from './brand'
import { sha256Text } from './crypto'
import { resetHueCache } from './hue'
import { isNative, platform, saveText } from './native'
import {
  flushPersist,
  normalizeRecord,
  state,
  type Rec,
  type Settings,
} from '@/stores/app'

interface BackupStorageNativePlugin {
  saveToDownloads(options: {
    content: string
    filename: string
    mime?: string
  }): Promise<{ uri: string; displayPath: string }>
}

const BackupStorageNative = registerPlugin<BackupStorageNativePlugin>('BackupStorage')

const P_SNAP_META = 'backup_snap_meta:'
const P_SNAP_BODY = 'backup_snap_body:'
const MAX_LOCAL_SNAPSHOTS = 10

export interface BackupBundleV3 {
  app: 'shiguang'
  version: 3
  appVersion: string
  exportedAt: string
  note: string
  device: string
  checksum: string
  recordsCount: number
  photosCount: number
  videosCount: number
  records: Rec[]
  settings: Partial<Settings>
}

export interface LocalSnapshotMeta {
  id: string
  createdAt: number
  note: string
  reason: 'manual' | 'auto-safety' | 'pre-restore' | 'pre-clear'
  appVersion: string
  recordsCount: number
  photosCount: number
  /** 旧快照没有这个字段，读出来是 undefined，界面按 0 处理 */
  videosCount?: number
  sizeBytes: number
  checksum: string
  filename: string
}

export interface ParsedBackup {
  formatVersion: number
  appVersion: string
  exportedAt: string
  note: string
  records: Rec[]
  settings: Partial<Settings> | null
  recordsCount: number
  photosCount: number
  videosCount: number
  sizeBytes: number
  checksumValid: boolean | null
  diff: {
    newDates: number
    conflictDates: number
    onlyLocalDates: number
  }
}

export type RestoreMode = 'merge-newer' | 'merge-backup' | 'overwrite'

export interface LocalStorageSummary {
  recordsCount: number
  photosCount: number
  videosCount: number
  recordsBytes: number
  photosBytes: number
  videosBytes: number
  snapshotsCount: number
  snapshotsBytes: number
  totalAppBytes: number
  browserQuota: number | null
  browserUsage: number | null
  persisted: boolean | null
}

function deviceLabel(): string {
  if (platform === 'android') return 'Android 设备'
  if (platform === 'harmony') return 'HarmonyOS 设备'
  if (platform === 'ios') return 'iOS 设备'
  return 'Web 浏览器'
}

function sanitizeSettingsForBackup(s: Settings): Partial<Settings> {
  const copy: Partial<Settings> = JSON.parse(JSON.stringify(s))
  delete copy.privacyAccepted
  delete copy.privacyAcceptedAt
  delete copy.privacyVersion
  return copy
}

export async function buildBackupBundle(note = ''): Promise<BackupBundleV3> {
  const records: Rec[] = JSON.parse(JSON.stringify(state.records))
  const photosCount = records.reduce((n, r) => n + r.photos.length, 0)
  const videosCount = records.reduce((n, r) => n + r.videos.length, 0)
  const checksum = await sha256Text(JSON.stringify(records))
  return {
    app: 'shiguang',
    version: 3,
    appVersion: BRAND.version,
    exportedAt: new Date().toISOString(),
    note: note.trim().slice(0, 80),
    device: deviceLabel(),
    checksum,
    recordsCount: records.length,
    photosCount,
    videosCount,
    records,
    settings: sanitizeSettingsForBackup(state.settings),
  }
}

export async function serializeBackup(note = ''): Promise<{
  bundle: BackupBundleV3
  json: string
  sizeBytes: number
  filename: string
}> {
  const bundle = await buildBackupBundle(note)
  const json = JSON.stringify(bundle)
  const sizeBytes = new TextEncoder().encode(json).byteLength
  const stamp = new Date()
    .toISOString()
    .replace(/[-:]/g, '')
    .replace('T', '-')
    .slice(0, 15)
  const filename = `拾光备份-${stamp}.json`
  return { bundle, json, sizeBytes, filename }
}

/** 申请浏览器/WebView 持久化存储，避免系统清理缓存时误删日记 */
export async function requestPersistentStorage(): Promise<boolean | null> {
  try {
    if (typeof navigator === 'undefined' || !navigator.storage) return null
    if (typeof navigator.storage.persisted === 'function') {
      const already = await navigator.storage.persisted()
      if (already) return true
    }
    if (typeof navigator.storage.persist === 'function') {
      return await navigator.storage.persist()
    }
    return null
  } catch {
    return null
  }
}

export async function getLocalStorageSummary(): Promise<LocalStorageSummary> {
  const enc = new TextEncoder()
  let recordsBytes = 0
  let photosBytes = 0
  let photosCount = 0
  let videosBytes = 0
  let videosCount = 0
  for (const r of state.records) {
    photosCount += r.photos.length
    for (const p of r.photos) {
      photosBytes += p.length
    }
    videosCount += r.videos.length
    for (const v of r.videos) {
      videosBytes += v.length
    }
    const metaOnly = { ...r, photos: [], videos: [] }
    recordsBytes += enc.encode(JSON.stringify(metaOnly)).byteLength
  }

  const snaps = await listLocalSnapshots()
  const snapshotsBytes = snaps.reduce((sum, s) => sum + s.sizeBytes, 0)

  let browserQuota: number | null = null
  let browserUsage: number | null = null
  let persisted: boolean | null = null
  try {
    if (typeof navigator !== 'undefined' && navigator.storage) {
      if (typeof navigator.storage.estimate === 'function') {
        const est = await navigator.storage.estimate()
        browserQuota = typeof est.quota === 'number' ? est.quota : null
        browserUsage = typeof est.usage === 'number' ? est.usage : null
      }
      if (typeof navigator.storage.persisted === 'function') {
        persisted = await navigator.storage.persisted()
      }
    }
  } catch {
    /* 忽略不支持的环境 */
  }

  return {
    recordsCount: state.records.length,
    photosCount,
    videosCount,
    recordsBytes,
    photosBytes,
    videosBytes,
    snapshotsCount: snaps.length,
    snapshotsBytes,
    totalAppBytes: recordsBytes + photosBytes + videosBytes + snapshotsBytes,
    browserQuota,
    browserUsage,
    persisted,
  }
}

/* ---------------- 本机快照库 ---------------- */

export async function listLocalSnapshots(): Promise<LocalSnapshotMeta[]> {
  const keys = await idbKeys(P_SNAP_META)
  const list: LocalSnapshotMeta[] = []
  for (const k of keys) {
    const meta = await idbGet<LocalSnapshotMeta>(k)
    if (meta && meta.id) list.push(meta)
  }
  return list.sort((a, b) => b.createdAt - a.createdAt)
}

async function mirrorSnapshotToNativeFs(filename: string, json: string): Promise<void> {
  if (!isNative || platform !== 'android') return
  try {
    const { Filesystem, Directory, Encoding } = await import('@capacitor/filesystem')
    await Filesystem.writeFile({
      path: `shiguang-backups/${filename}`,
      data: json,
      directory: Directory.Data,
      encoding: Encoding.UTF8,
      recursive: true,
    })
  } catch {
    /* 镜像写入失败不影响 IndexedDB 主快照 */
  }
}

async function removeNativeSnapshotFile(filename: string): Promise<void> {
  if (!isNative || platform !== 'android' || !filename) return
  try {
    const { Filesystem, Directory } = await import('@capacitor/filesystem')
    await Filesystem.deleteFile({
      path: `shiguang-backups/${filename}`,
      directory: Directory.Data,
    })
  } catch {
    /* 文件不存在时静默 */
  }
}

export async function createLocalSnapshot(
  note = '',
  reason: LocalSnapshotMeta['reason'] = 'manual',
): Promise<LocalSnapshotMeta> {
  const label =
    note.trim() ||
    (reason === 'pre-restore'
      ? '还原前自动保护'
      : reason === 'pre-clear'
        ? '清空前自动保护'
        : reason === 'auto-safety'
          ? '定期自动快照'
          : '手动本地快照')

  const { bundle, json, sizeBytes, filename } = await serializeBackup(label)
  const id = `ls_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`
  const meta: LocalSnapshotMeta = {
    id,
    createdAt: Date.now(),
    note: label,
    reason,
    appVersion: bundle.appVersion,
    recordsCount: bundle.recordsCount,
    photosCount: bundle.photosCount,
    videosCount: bundle.videosCount,
    sizeBytes,
    checksum: bundle.checksum,
    filename,
  }

  await idbSet(P_SNAP_BODY + id, json)
  await idbSet(P_SNAP_META + id, meta)
  void mirrorSnapshotToNativeFs(filename, json)

  // 自动裁剪超出上限的旧快照
  const all = await listLocalSnapshots()
  if (all.length > MAX_LOCAL_SNAPSHOTS) {
    for (const old of all.slice(MAX_LOCAL_SNAPSHOTS)) {
      await deleteLocalSnapshot(old.id)
    }
  }
  return meta
}

export async function readLocalSnapshotText(id: string): Promise<string | null> {
  const body = await idbGet<string>(P_SNAP_BODY + id)
  return typeof body === 'string' ? body : null
}

export async function deleteLocalSnapshot(id: string): Promise<void> {
  const meta = await idbGet<LocalSnapshotMeta>(P_SNAP_META + id)
  await idbDel(P_SNAP_BODY + id)
  await idbDel(P_SNAP_META + id)
  if (meta?.filename) void removeNativeSnapshotFile(meta.filename)
}

/* ---------------- 设备文件导出 ---------------- */

export async function exportBackupToDownloads(
  jsonText?: string,
  filename?: string,
): Promise<{ ok: boolean; mode: 'downloads' | 'picker' | 'share' | 'download'; location?: string }> {
  let text = jsonText
  let name = filename
  if (!text || !name) {
    const built = await serializeBackup('设备导出备份')
    text = built.json
    name = built.filename
  }

  // Android 10+ 优先直接保存到「Download/拾光备份/」公共下载目录
  if (isNative && platform === 'android') {
    try {
      const r = await BackupStorageNative.saveToDownloads({
        content: text,
        filename: name,
        mime: 'application/json',
      })
      return { ok: true, mode: 'downloads', location: r.displayPath || `Download/拾光备份/${name}` }
    } catch {
      const shared = await saveText(text, name)
      return { ok: shared, mode: 'share' }
    }
  }

  // 现代桌面浏览器支持 File System Access API，可直接指定本地磁盘文件
  const w = window as unknown as {
    showSaveFilePicker?: (opts: unknown) => Promise<{
      createWritable: () => Promise<{ write: (d: string) => Promise<void>; close: () => Promise<void> }>
    }>
  }
  if (!isNative && typeof w.showSaveFilePicker === 'function') {
    try {
      const handle = await w.showSaveFilePicker({
        suggestedName: name,
        types: [{ description: '拾光备份文件 (JSON)', accept: { 'application/json': ['.json'] } }],
      })
      const writable = await handle.createWritable()
      await writable.write(text)
      await writable.close()
      return { ok: true, mode: 'picker', location: name }
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') {
        return { ok: false, mode: 'picker' }
      }
      /* 失败时回退常规下载 */
    }
  }

  const ok = await saveText(text, name)
  return { ok, mode: isNative ? 'share' : 'download', location: name }
}

export async function shareBackupFile(jsonText?: string, filename?: string): Promise<boolean> {
  let text = jsonText
  let name = filename
  if (!text || !name) {
    const built = await serializeBackup('分享导出备份')
    text = built.json
    name = built.filename
  }
  return saveText(text, name)
}

/* ---------------- 解析、校验与智能还原 ---------------- */

export async function parseBackupText(text: string): Promise<ParsedBackup> {
  let rawObj: unknown
  try {
    rawObj = JSON.parse(text)
  } catch {
    throw new Error('备份文件不是有效的 JSON 格式')
  }

  const isArr = Array.isArray(rawObj)
  const obj = (!isArr && rawObj && typeof rawObj === 'object' ? (rawObj as Record<string, unknown>) : null)
  const rawRecords = isArr ? rawObj : obj?.records
  if (!Array.isArray(rawRecords)) {
    throw new Error('备份文件缺少记录数据')
  }

  const normalized: Rec[] = []
  const byDateMap = new Map<string, Rec>()
  for (const item of rawRecords) {
    const r = normalizeRecord(item as Partial<Rec>)
    if (!r) continue
    byDateMap.set(r.date, r)
  }
  for (const r of byDateMap.values()) normalized.push(r)
  normalized.sort((a, b) => a.date.localeCompare(b.date))

  if (!normalized.length) {
    throw new Error('备份文件中没有可用的日记记录')
  }

  let checksumValid: boolean | null = null
  if (obj && typeof obj.checksum === 'string' && /^[a-f0-9]{64}$/.test(obj.checksum)) {
    const actual = await sha256Text(JSON.stringify(rawRecords))
    checksumValid = actual === obj.checksum
  }

  const localDates = new Set(state.records.map((r) => r.date))
  const backupDates = new Set(normalized.map((r) => r.date))
  let newDates = 0
  let conflictDates = 0
  for (const d of backupDates) {
    if (localDates.has(d)) conflictDates++
    else newDates++
  }
  let onlyLocalDates = 0
  for (const d of localDates) {
    if (!backupDates.has(d)) onlyLocalDates++
  }

  const photosCount = normalized.reduce((n, r) => n + r.photos.length, 0)
  const videosCount = normalized.reduce((n, r) => n + r.videos.length, 0)
  const settings = obj && obj.settings && typeof obj.settings === 'object' ? (obj.settings as Partial<Settings>) : null

  return {
    formatVersion: isArr ? 1 : Number(obj?.version || 2),
    appVersion: String(obj?.appVersion || obj?.app_version || ''),
    exportedAt: String(obj?.exportedAt || obj?.created_at || ''),
    note: String(obj?.note || ''),
    records: normalized,
    settings,
    recordsCount: normalized.length,
    photosCount,
    videosCount,
    sizeBytes: new TextEncoder().encode(text).byteLength,
    checksumValid,
    diff: { newDates, conflictDates, onlyLocalDates },
  }
}

export async function applyRestore(
  parsed: ParsedBackup,
  mode: RestoreMode,
  createSafety = true,
): Promise<{ finalCount: number; added: number; updated: number; safetyCreated: boolean }> {
  let safetyCreated = false
  if (createSafety && state.records.length > 0) {
    try {
      await createLocalSnapshot('还原前自动保护', 'pre-restore')
      safetyCreated = true
    } catch {
      /* 空间极度紧张时仍允许用户继续还原 */
    }
  }

  let added = 0
  let updated = 0

  if (mode === 'overwrite') {
    state.records = JSON.parse(JSON.stringify(parsed.records))
    added = parsed.records.length
  } else {
    const map = new Map<string, Rec>()
    for (const r of state.records) map.set(r.date, r)
    for (const incoming of parsed.records) {
      const cur = map.get(incoming.date)
      if (!cur) {
        map.set(incoming.date, JSON.parse(JSON.stringify(incoming)))
        added++
      } else if (mode === 'merge-backup') {
        map.set(incoming.date, JSON.parse(JSON.stringify(incoming)))
        updated++
      } else {
        const curTime = cur.updatedAt || cur.createdAt || 0
        const incTime = incoming.updatedAt || incoming.createdAt || 0
        if (incTime > curTime) {
          map.set(incoming.date, JSON.parse(JSON.stringify(incoming)))
          updated++
        }
      }
    }
    state.records = [...map.values()].sort((a, b) => a.date.localeCompare(b.date))
  }

  if (parsed.settings) {
    const s: Partial<Settings> = { ...parsed.settings }
    delete s.privacyAccepted
    delete s.privacyAcceptedAt
    delete s.privacyVersion
    delete s.onboarded
    Object.assign(state.settings, s)
  }

  resetHueCache()
  await flushPersist()
  return { finalCount: state.records.length, added, updated, safetyCreated }
}
