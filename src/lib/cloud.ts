/**
 * 云端账号与增量备份客户端（对接发布服务器上的 shiguang-cloud）
 *
 * 照片按 SHA-256 去重分块上传，同一张照片无论备份多少次只占一份空间，
 * 严格遵循单账号 1 GB 云端容量上限。
 */
import { BRAND } from './brand'
import { formatBytes, sha256Hex } from './crypto'
import { platform } from './native'
import { parseBackupText, type ParsedBackup } from './backup'
import { state, type Rec, type Settings } from '@/stores/app'

export interface CloudUser {
  id: number
  username: string
  nickname: string
  role: 'superadmin' | 'user'
  cloud_enabled: boolean
  active: boolean
  quota_bytes: number
  unlimited_quota?: boolean
  used_bytes: number
  remaining_bytes: number
  snapshot_count: number
  blob_count: number
  created_at: string
  updated_at: string
  last_sync_at: string
}

export interface AuthResponse {
  access_token: string
  token_type: string
  expires_at: number
  user: CloudUser
}

export interface CloudSnapshotItem {
  id: string
  note: string
  device: string
  app_version: string
  records_count: number
  photos_count: number
  size: number
  payload_sha256: string
  created_at: string
}

export interface CloudStatusResponse {
  user: CloudUser
  snapshots: CloudSnapshotItem[]
  max_snapshots: number
}

export interface AdminOverview {
  total_users: number
  active_users: number
  cloud_enabled_users: number
  total_used_bytes: number
  total_snapshots: number
  total_blobs: number
  default_quota_bytes: number
  server_disk_total: number
  server_disk_free: number
}

export class CloudApiError extends Error {
  status: number
  code: string
  extra: Record<string, unknown>

  constructor(status: number, message: string, code = 'ERROR', extra: Record<string, unknown> = {}) {
    super(message)
    this.status = status
    this.code = code
    this.extra = extra
  }
}

export interface SyncProgress {
  phase: 'hashing' | 'checking' | 'uploading' | 'committing' | 'downloading' | 'restoring'
  done: number
  total: number
  message: string
}

function apiUrl(path: string): string {
  const base = BRAND.cloudBaseUrl.replace(/\/+$/, '')
  return `${base}${path.startsWith('/') ? path : '/' + path}`
}

async function requestJson<T>(
  method: string,
  path: string,
  opts?: { token?: string; body?: unknown; timeoutMs?: number },
): Promise<T> {
  const ctrl = new AbortController()
  const timer = window.setTimeout(() => ctrl.abort(), opts?.timeoutMs ?? 25_000)
  try {
    const headers: Record<string, string> = {}
    if (opts?.token) headers.Authorization = `Bearer ${opts.token}`
    let body: string | undefined
    if (opts?.body !== undefined) {
      headers['Content-Type'] = 'application/json'
      body = JSON.stringify(opts.body)
    }
    const resp = await fetch(apiUrl(path), {
      method,
      headers,
      body,
      cache: 'no-store',
      signal: ctrl.signal,
    })
    const text = await resp.text()
    let data: Record<string, unknown> = {}
    if (text) {
      try {
        data = JSON.parse(text) as Record<string, unknown>
      } catch {
        data = { error: text.slice(0, 120) }
      }
    }
    if (!resp.ok) {
      throw new CloudApiError(
        resp.status,
        String(data.error || `请求失败（HTTP ${resp.status}）`),
        String(data.code || 'HTTP_ERROR'),
        data,
      )
    }
    return data as T
  } catch (err) {
    if (err instanceof CloudApiError) throw err
    if (err instanceof Error && err.name === 'AbortError') {
      throw new CloudApiError(0, '连接云端服务超时，请检查网络', 'TIMEOUT')
    }
    throw new CloudApiError(0, '无法连接云端服务，请检查网络后重试', 'NETWORK_ERROR')
  } finally {
    window.clearTimeout(timer)
  }
}

/* ---------------- 账号认证接口 ---------------- */

export function apiRegister(username: string, password: string, nickname: string): Promise<AuthResponse> {
  return requestJson<AuthResponse>('POST', '/v1/auth/register', {
    body: { username, password, nickname },
  })
}

export function apiLogin(username: string, password: string): Promise<AuthResponse> {
  return requestJson<AuthResponse>('POST', '/v1/auth/login', {
    body: { username, password },
  })
}

export function apiLogout(token: string): Promise<{ logged_out: boolean }> {
  return requestJson('POST', '/v1/auth/logout', { token })
}

export function apiMe(token: string): Promise<{ user: CloudUser }> {
  return requestJson('GET', '/v1/auth/me', { token, timeoutMs: 10_000 })
}

export function apiChangePassword(
  token: string,
  oldPassword: string,
  newPassword: string,
): Promise<AuthResponse> {
  return requestJson('POST', '/v1/auth/change-password', {
    token,
    body: { old_password: oldPassword, new_password: newPassword },
  })
}

/* ---------------- 超级管理员接口 ---------------- */

export function apiAdminOverview(token: string): Promise<AdminOverview> {
  return requestJson('GET', '/v1/admin/overview', { token })
}

export function apiAdminListUsers(
  token: string,
  q = '',
  cloud: 'all' | 'enabled' | 'disabled' = 'all',
): Promise<{ users: CloudUser[] }> {
  const qs = new URLSearchParams()
  if (q.trim()) qs.set('q', q.trim())
  if (cloud !== 'all') qs.set('cloud', cloud)
  const suffix = qs.toString() ? `?${qs.toString()}` : ''
  return requestJson('GET', `/v1/admin/users${suffix}`, { token })
}

export function apiAdminCreateUser(
  token: string,
  payload: {
    username: string
    password: string
    nickname?: string
    cloud_enabled?: boolean
    quota_bytes?: number
  },
): Promise<{ user: CloudUser }> {
  return requestJson('POST', '/v1/admin/users', { token, body: payload })
}

export function apiAdminUpdateUser(
  token: string,
  userId: number,
  patch: {
    cloud_enabled?: boolean
    active?: boolean
    nickname?: string
    quota_bytes?: number
    password?: string
  },
): Promise<{ user: CloudUser }> {
  return requestJson('PATCH', `/v1/admin/users/${userId}`, { token, body: patch })
}

export function apiAdminClearCloudData(token: string, userId: number): Promise<{ user: CloudUser }> {
  return requestJson('DELETE', `/v1/admin/users/${userId}/cloud-data`, { token })
}

export function apiAdminDeleteUser(
  token: string,
  userId: number,
): Promise<{ deleted: boolean; id: number; username: string }> {
  return requestJson('DELETE', `/v1/admin/users/${userId}`, { token })
}

/* ---------------- 云端备份与增量同步 ---------------- */

export function apiCloudStatus(token: string): Promise<CloudStatusResponse> {
  return requestJson('GET', '/v1/cloud/status', { token })
}

export function apiDeleteCloudSnapshot(
  token: string,
  snapId: string,
): Promise<{
  deleted: boolean
  id: string
  removed_blobs: number
  freed_bytes: number
  used_bytes: number
  quota_bytes: number
  remaining_bytes: number
}> {
  return requestJson('DELETE', `/v1/cloud/snapshots/${encodeURIComponent(snapId)}`, { token })
}

function decodeDataUrl(dataUrl: string): { bytes: Uint8Array; mime: string } | null {
  const comma = dataUrl.indexOf(',')
  if (!dataUrl.startsWith('data:') || comma < 0) return null
  const head = dataUrl.slice(5, comma)
  if (!head.includes(';base64')) return null
  const mime = head.split(';')[0] || 'image/jpeg'
  const b64 = dataUrl.slice(comma + 1)
  const bin = atob(b64)
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
  return { bytes, mime }
}

function encodeDataUrl(bytes: Uint8Array, mime: string): string {
  const CHUNK = 0x8000
  let bin = ''
  for (let i = 0; i < bytes.length; i += CHUNK) {
    bin += String.fromCharCode(...bytes.subarray(i, i + CHUNK))
  }
  return `data:${mime || 'image/jpeg'};base64,${btoa(bin)}`
}

async function putBlobRaw(
  token: string,
  sha: string,
  bytes: Uint8Array,
  mime: string,
): Promise<{ used_bytes: number; quota_bytes: number; deduplicated: boolean }> {
  const ctrl = new AbortController()
  const timer = window.setTimeout(() => ctrl.abort(), 90_000)
  try {
    const bodyCopy = new Uint8Array(bytes.byteLength)
    bodyCopy.set(bytes)
    const resp = await fetch(apiUrl(`/v1/cloud/blobs/${sha}`), {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': mime || 'application/octet-stream',
      },
      body: bodyCopy.buffer,
      signal: ctrl.signal,
    })
    const text = await resp.text()
    let data: Record<string, unknown> = {}
    try {
      data = JSON.parse(text) as Record<string, unknown>
    } catch {
      data = { error: text.slice(0, 120) }
    }
    if (!resp.ok) {
      throw new CloudApiError(
        resp.status,
        String(data.error || `图片上传失败（HTTP ${resp.status}）`),
        String(data.code || 'UPLOAD_ERROR'),
        data,
      )
    }
    return data as { used_bytes: number; quota_bytes: number; deduplicated: boolean }
  } catch (err) {
    if (err instanceof CloudApiError) throw err
    if (err instanceof Error && err.name === 'AbortError') {
      throw new CloudApiError(0, '上传图片超时，请检查网络', 'TIMEOUT')
    }
    throw new CloudApiError(0, '上传图片失败，请检查网络', 'NETWORK_ERROR')
  } finally {
    window.clearTimeout(timer)
  }
}

async function getBlobRaw(token: string, sha: string): Promise<{ bytes: Uint8Array; mime: string }> {
  const ctrl = new AbortController()
  const timer = window.setTimeout(() => ctrl.abort(), 60_000)
  try {
    const resp = await fetch(apiUrl(`/v1/cloud/blobs/${sha}`), {
      method: 'GET',
      headers: { Authorization: `Bearer ${token}` },
      signal: ctrl.signal,
    })
    if (!resp.ok) {
      throw new CloudApiError(resp.status, `拉取云端图片失败（HTTP ${resp.status}）`, 'DOWNLOAD_ERROR')
    }
    const mime = (resp.headers.get('Content-Type') || 'image/jpeg').split(';')[0].trim()
    const buf = await resp.arrayBuffer()
    const bytes = new Uint8Array(buf)
    const actual = await sha256Hex(bytes)
    if (actual !== sha) {
      throw new CloudApiError(500, '云端图片校验不通过，请重试', 'HASH_MISMATCH')
    }
    return { bytes, mime }
  } catch (err) {
    if (err instanceof CloudApiError) throw err
    throw new CloudApiError(0, '下载云端图片失败，请检查网络', 'NETWORK_ERROR')
  } finally {
    window.clearTimeout(timer)
  }
}

async function runPool<T>(items: T[], concurrency: number, worker: (item: T, idx: number) => Promise<void>): Promise<void> {
  let cursor = 0
  const tasks = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    for (;;) {
      const idx = cursor++
      if (idx >= items.length) return
      await worker(items[idx], idx)
    }
  })
  await Promise.all(tasks)
}

function deviceName(): string {
  if (platform === 'android') return 'Android'
  if (platform === 'harmony') return 'HarmonyOS'
  if (platform === 'ios') return 'iOS'
  return 'Web'
}

/**
 * 增量备份本机全部记录与设置到云端（发布服务器）：
 * 1. 计算所有照片的 SHA-256；
 * 2. 询问服务端哪些照片块已存在，仅上传缺失的新照片；
 * 3. 提交轻量化快照元数据（服务端实时校验 1 GB 配额）。
 */
export async function uploadCloudBackup(
  token: string,
  note = '',
  onProgress?: (p: SyncProgress) => void,
): Promise<{
  snapshot: CloudSnapshotItem
  uploadedBlobs: number
  reusedBlobs: number
  used_bytes: number
  quota_bytes: number
}> {
  const blobMap = new Map<string, { bytes: Uint8Array; mime: string }>()
  const totalMedia =
    state.records.reduce((n, r) => n + r.photos.length + r.videos.length, 0) +
    (state.settings.avatar?.startsWith('data:') ? 1 : 0)

  let hashed = 0
  onProgress?.({ phase: 'hashing', done: 0, total: Math.max(1, totalMedia), message: '正在计算照片指纹…' })

  /** dataURL → blob 引用；解码不了就原样保留（atmo 路径等） */
  async function compactOne(src: string): Promise<string> {
    if (!src.startsWith('data:')) return src
    const decoded = decodeDataUrl(src)
    if (!decoded) return src
    const sha = await sha256Hex(decoded.bytes)
    if (!blobMap.has(sha)) blobMap.set(sha, decoded)
    return `blob:${sha}`
  }

  const compactRecords: Rec[] = []
  for (const r of state.records) {
    const compactPhotos: string[] = []
    for (const p of r.photos) {
      compactPhotos.push(await compactOne(p))
      hashed++
      onProgress?.({
        phase: 'hashing',
        done: hashed,
        total: Math.max(1, totalMedia),
        message: `正在校验照片 ${hashed}/${Math.max(1, totalMedia)}`,
      })
    }
    const compactVideos: string[] = []
    for (const v of r.videos) {
      compactVideos.push(await compactOne(v))
      hashed++
      onProgress?.({
        phase: 'hashing',
        done: hashed,
        total: Math.max(1, totalMedia),
        message: `正在校验视频 ${hashed}/${Math.max(1, totalMedia)}`,
      })
    }
    compactRecords.push({
      ...JSON.parse(JSON.stringify(r)),
      photos: compactPhotos,
      videos: compactVideos,
    })
  }

  const compactSettings: Partial<Settings> = JSON.parse(JSON.stringify(state.settings))
  delete compactSettings.privacyAccepted
  delete compactSettings.privacyAcceptedAt
  delete compactSettings.privacyVersion
  if (compactSettings.avatar && compactSettings.avatar.startsWith('data:')) {
    const decoded = decodeDataUrl(compactSettings.avatar)
    if (decoded) {
      const sha = await sha256Hex(decoded.bytes)
      if (!blobMap.has(sha)) blobMap.set(sha, decoded)
      compactSettings.avatar = `blob:${sha}`
    }
  }

  const allHashes = [...blobMap.keys()]
  let missing: string[] = []
  if (allHashes.length) {
    onProgress?.({ phase: 'checking', done: 0, total: allHashes.length, message: '正在比对云端增量…' })
    const check = await requestJson<{ existing: string[]; missing: string[] }>('POST', '/v1/cloud/blobs/check', {
      token,
      body: { hashes: allHashes },
    })
    missing = check.missing || []
  }

  const reusedBlobs = allHashes.length - missing.length
  let uploaded = 0
  if (missing.length) {
    onProgress?.({
      phase: 'uploading',
      done: 0,
      total: missing.length,
      message: `正在上传新增照片 0/${missing.length}`,
    })
    await runPool(missing, 3, async (sha) => {
      const item = blobMap.get(sha)!
      await putBlobRaw(token, sha, item.bytes, item.mime)
      uploaded++
      onProgress?.({
        phase: 'uploading',
        done: uploaded,
        total: missing.length,
        message: `正在上传新增照片 ${uploaded}/${missing.length}（${formatBytes(item.bytes.byteLength)}）`,
      })
    })
  }

  onProgress?.({ phase: 'committing', done: 1, total: 1, message: '正在生成云端快照…' })
  const committed = await requestJson<{
    snapshot: CloudSnapshotItem
    used_bytes: number
    quota_bytes: number
    remaining_bytes: number
  }>('POST', '/v1/cloud/snapshots', {
    token,
    body: {
      note: note.trim() || '云端增量备份',
      device: deviceName(),
      app_version: BRAND.version,
      records: compactRecords,
      settings: compactSettings,
    },
    timeoutMs: 60_000,
  })

  return {
    snapshot: committed.snapshot,
    uploadedBlobs: uploaded,
    reusedBlobs,
    used_bytes: committed.used_bytes,
    quota_bytes: committed.quota_bytes,
  }
}

/**
 * 从云端下载指定快照并还原成可预览的 ParsedBackup（优先复用本机已有同哈希照片，省流量）
 */
export async function downloadCloudSnapshotAsBackup(
  token: string,
  snapId: string,
  onProgress?: (p: SyncProgress) => void,
): Promise<ParsedBackup> {
  onProgress?.({ phase: 'downloading', done: 0, total: 1, message: '正在获取云端快照清单…' })
  const res = await requestJson<{
    id: string
    note: string
    created_at: string
    payload: {
      app: string
      schema: number
      app_version: string
      note: string
      created_at: string
      records: Rec[]
      settings?: Partial<Settings>
    }
  }>('GET', `/v1/cloud/snapshots/${encodeURIComponent(snapId)}`, { token, timeoutMs: 60_000 })

  const payload = res.payload
  const needed = new Set<string>()
  for (const r of payload.records || []) {
    for (const p of r.photos || []) {
      if (typeof p === 'string' && p.startsWith('blob:')) needed.add(p.slice(5))
    }
    for (const v of r.videos || []) {
      if (typeof v === 'string' && v.startsWith('blob:')) needed.add(v.slice(5))
    }
  }
  if (typeof payload.settings?.avatar === 'string' && payload.settings.avatar.startsWith('blob:')) {
    needed.add(payload.settings.avatar.slice(5))
  }

  // 先索引本机已有的照片和视频，命中的直接复用，不用重复下载
  const resolved = new Map<string, string>()
  if (needed.size > 0) {
    for (const r of state.records) {
      for (const src of [...r.photos, ...r.videos]) {
        if (!src.startsWith('data:')) continue
        const decoded = decodeDataUrl(src)
        if (!decoded) continue
        const sha = await sha256Hex(decoded.bytes)
        if (needed.has(sha) && !resolved.has(sha)) {
          resolved.set(sha, src)
        }
      }
    }
    if (state.settings.avatar?.startsWith('data:')) {
      const decoded = decodeDataUrl(state.settings.avatar)
      if (decoded) {
        const sha = await sha256Hex(decoded.bytes)
        if (needed.has(sha) && !resolved.has(sha)) resolved.set(sha, state.settings.avatar)
      }
    }
  }

  const toFetch = [...needed].filter((h) => !resolved.has(h))
  let fetched = 0
  if (toFetch.length) {
    onProgress?.({
      phase: 'downloading',
      done: 0,
      total: toFetch.length,
      message: `正在拉取云端照片 0/${toFetch.length}`,
    })
    await runPool(toFetch, 4, async (sha) => {
      const { bytes, mime } = await getBlobRaw(token, sha)
      resolved.set(sha, encodeDataUrl(bytes, mime))
      fetched++
      onProgress?.({
        phase: 'downloading',
        done: fetched,
        total: toFetch.length,
        message: `正在拉取云端照片 ${fetched}/${toFetch.length}`,
      })
    })
  }

  onProgress?.({ phase: 'restoring', done: 1, total: 1, message: '正在组装还原预览…' })
  const rebuiltRecords = (payload.records || []).map((r) => ({
    ...r,
    photos: (r.photos || [])
      .map((p) => (typeof p === 'string' && p.startsWith('blob:') ? resolved.get(p.slice(5)) || '' : p))
      .filter(Boolean),
    videos: (r.videos || [])
      .map((v) => (typeof v === 'string' && v.startsWith('blob:') ? resolved.get(v.slice(5)) || '' : v))
      .filter(Boolean),
  }))

  const rebuiltSettings = payload.settings ? { ...payload.settings } : undefined
  if (rebuiltSettings?.avatar && rebuiltSettings.avatar.startsWith('blob:')) {
    rebuiltSettings.avatar = resolved.get(rebuiltSettings.avatar.slice(5)) || ''
  }

  const normalizedJson = JSON.stringify({
    app: 'shiguang',
    version: 3,
    appVersion: payload.app_version || '',
    exportedAt: payload.created_at || res.created_at,
    note: payload.note || res.note || '云端备份快照',
    records: rebuiltRecords,
    settings: rebuiltSettings,
  })
  return parseBackupText(normalizedJson)
}
