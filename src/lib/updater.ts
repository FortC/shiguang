/**
 * 灰度更新引擎（对接 DownloadCenter /v1/check 与 /v1/installer）
 *
 * 机制：
 * 1. 本机持久化一个随机匿名 UUID（不上传 IMEI/OAID 等任何设备标识），
 *    按 sha256("shiguang:<uuid>")[:4] % 100 得到稳定灰度分组 0..99；
 * 2. 支持「正式版 (stable)」与「尝鲜版 (beta)」双通道切换；
 * 3. 命中灰度且线上版本更新时，拉取安装包元数据（文件名、大小、SHA-256），
 *    Android 端支持应用内下载 + SHA-256 校验 + 拉起系统安装器，其它平台打开 HTTPS 直链。
 */
import { reactive } from 'vue'
import { registerPlugin, type PluginListenerHandle } from '@capacitor/core'
import { BRAND } from './brand'
import { computeCohortBucket } from './crypto'
import { lsGet, lsSet } from './storage'
import { isNative, platform } from './native'

export type UpdateChannel = 'stable' | 'beta'

export type UpdateStatus = 'idle' | 'available' | 'rolling' | 'latest' | 'error'

export interface UpdateCheckResult {
  status: UpdateStatus
  currentVersion: string
  latestVersion: string
  channel: UpdateChannel
  platform: string
  rolloutPercent: number
  bucket: number
  eligible: boolean
  hasUpdate: boolean
  notes: string
  publishedAt: string
  downloadUrl: string
  filename: string
  size: number
  sha256: string
  checkedAt: number
}

interface AppUpdaterNativePlugin {
  downloadAndInstall(options: {
    url: string
    filename: string
    sha256?: string
  }): Promise<{ status: 'installing' | 'need_permission'; path?: string }>
  openExternal(options: { url: string }): Promise<void>
  addListener(
    eventName: 'downloadProgress',
    listenerFunc: (info: { percent: number; downloaded: number; total: number }) => void,
  ): Promise<PluginListenerHandle>
}

const AppUpdaterNative = registerPlugin<AppUpdaterNativePlugin>('AppUpdater')

const K_CLIENT_ID = 'update.clientId'
const K_CHANNEL = 'update.channel'
const K_AUTO = 'update.autoCheck'
const K_DISMISSED = 'update.dismissedVersion'
const K_LAST = 'update.lastResult'

function createAnonId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  const arr = new Uint8Array(16)
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(arr)
  } else {
    for (let i = 0; i < arr.length; i++) arr[i] = Math.floor(Math.random() * 256)
  }
  return Array.from(arr, (b) => b.toString(16).padStart(2, '0')).join('')
}

function getOrCreateClientId(): string {
  let id = lsGet(K_CLIENT_ID)
  if (!id || id.length < 8) {
    id = createAnonId()
    lsSet(K_CLIENT_ID, id)
  }
  return id
}

function loadSavedChannel(): UpdateChannel {
  const raw = lsGet(K_CHANNEL)
  return raw === 'beta' ? 'beta' : 'stable'
}

function loadAutoCheck(): boolean {
  const raw = lsGet(K_AUTO)
  return raw === null ? true : raw === '1'
}

function loadLastResult(): UpdateCheckResult | null {
  const raw = lsGet(K_LAST)
  if (!raw) return null
  try {
    return JSON.parse(raw) as UpdateCheckResult
  } catch {
    return null
  }
}

export const updateState = reactive({
  clientId: getOrCreateClientId(),
  cohort: -1,
  channel: loadSavedChannel() as UpdateChannel,
  autoCheck: loadAutoCheck(),
  checking: false,
  downloading: false,
  downloadPercent: 0,
  error: '',
  dismissedVersion: lsGet(K_DISMISSED) || '',
  result: loadLastResult() as UpdateCheckResult | null,
})

/**
 * 鸿蒙版没有应用内更新。
 *
 * 发布服务目前只发 Android APK，检查逻辑在鸿蒙上会回退到 android 通道，
 * 于是给鸿蒙用户推一个根本装不上的安装包 —— 还不如不检查。
 * 鸿蒙版只能通过应用市场或手动安装 HAP 升级，界面上要如实说明。
 */
export const UPDATE_SUPPORTED = platform !== 'harmony'

let cohortInitPromise: Promise<number> | null = null

export function ensureCohort(): Promise<number> {
  if (updateState.cohort >= 0) return Promise.resolve(updateState.cohort)
  if (!cohortInitPromise) {
    cohortInitPromise = computeCohortBucket(BRAND.appId, updateState.clientId).then((b) => {
      updateState.cohort = b
      return b
    })
  }
  return cohortInitPromise
}

export function setUpdateChannel(ch: UpdateChannel): void {
  updateState.channel = ch
  lsSet(K_CHANNEL, ch)
}

export function setAutoCheckUpdate(enabled: boolean): void {
  updateState.autoCheck = enabled
  lsSet(K_AUTO, enabled ? '1' : '0')
}

export function dismissUpdateVersion(version: string): void {
  updateState.dismissedVersion = version
  lsSet(K_DISMISSED, version)
}

function targetReleasePlatform(): string {
  if (platform === 'harmony') return 'harmony'
  return 'android'
}

export function compareVersions(a: string, b: string): number {
  const parse = (v: string) =>
    v
      .replace(/^v/i, '')
      .split(/[-+]/)[0]
      .split('.')
      .map((n) => Number.parseInt(n, 10) || 0)
  const pa = parse(a)
  const pb = parse(b)
  const len = Math.max(pa.length, pb.length)
  for (let i = 0; i < len; i++) {
    const diff = (pa[i] || 0) - (pb[i] || 0)
    if (diff !== 0) return diff
  }
  return 0
}

function absUrl(base: string, path: string): string {
  if (/^https?:\/\//i.test(path)) return path
  return `${base.replace(/\/+$/, '')}/${path.replace(/^\/+/, '')}`
}

async function fetchJsonWithTimeout(url: string, timeoutMs = 12_000): Promise<Record<string, unknown>> {
  const ctrl = new AbortController()
  const timer = window.setTimeout(() => ctrl.abort(), timeoutMs)
  try {
    const resp = await fetch(url, {
      method: 'GET',
      cache: 'no-store',
      signal: ctrl.signal,
    })
    if (!resp.ok) {
      throw new Error(`HTTP_${resp.status}`)
    }
    return (await resp.json()) as Record<string, unknown>
  } finally {
    window.clearTimeout(timer)
  }
}

/**
 * 向发布服务检查灰度更新。
 *
 * 优先请求 `/v1/check/shiguang/<platform>/<channel>`；
 * 若当前通道尚未发布目录版，再自动回退到 `/v1/installer/shiguang/<platform>/latest/meta`
 * 并在本地按 `rollout_percent` 与 `cohort` 判定灰度命中。
 */
export async function checkForUpdate(opts?: {
  channel?: UpdateChannel
  silent?: boolean
}): Promise<UpdateCheckResult | null> {
  if (!UPDATE_SUPPORTED) {
    if (!opts?.silent) updateState.error = '鸿蒙版暂不支持应用内更新'
    return null
  }
  if (updateState.checking) return updateState.result
  updateState.checking = true
  updateState.error = ''

  const channel = opts?.channel ?? updateState.channel
  const plat = targetReleasePlatform()
  const base = BRAND.updateBaseUrl.replace(/\/+$/, '')

  try {
    const bucket = await ensureCohort()
    const checkUrl =
      `${base}/v1/check/${encodeURIComponent(BRAND.appId)}/${encodeURIComponent(plat)}/${encodeURIComponent(channel)}` +
      `?current_version=${encodeURIComponent(BRAND.version)}&cohort=${bucket}`

    let latestVersion = BRAND.version
    let rolloutPercent = 100
    let eligible = false
    let hasUpdate = false
    let notes = ''
    let publishedAt = ''
    let downloadUrl = ''
    let filename = ''
    let size = 0
    let sha256 = ''

    let checkData: Record<string, unknown> | null = null
    try {
      checkData = await fetchJsonWithTimeout(checkUrl)
    } catch (e) {
      // 某些平台（如 harmony）若尚未发布，回退查 android 通道或 installer
      if (plat !== 'android') {
        try {
          checkData = await fetchJsonWithTimeout(
            `${base}/v1/check/${encodeURIComponent(BRAND.appId)}/android/${encodeURIComponent(channel)}` +
              `?current_version=${encodeURIComponent(BRAND.version)}&cohort=${bucket}`,
          )
        } catch {
          checkData = null
        }
      } else if (String(e).includes('HTTP_404') && channel === 'beta') {
        // beta 通道暂未发版时回退检查 stable
        try {
          checkData = await fetchJsonWithTimeout(
            `${base}/v1/check/${encodeURIComponent(BRAND.appId)}/android/stable` +
              `?current_version=${encodeURIComponent(BRAND.version)}&cohort=${bucket}`,
          )
        } catch {
          checkData = null
        }
      } else if (!String(e).includes('HTTP_404')) {
        throw e
      }
    }

    if (checkData) {
      latestVersion = String(checkData.latest_version || BRAND.version)
      rolloutPercent = Number(checkData.rollout_percent ?? 100)
      eligible = Boolean(checkData.eligible)
      hasUpdate = Boolean(checkData.has_update)
      notes = String(checkData.notes || '')
      publishedAt = String(checkData.published_at || '')
      size = Number(checkData.total_size || 0)

      const installerPath = typeof checkData.installer_path === 'string' ? checkData.installer_path : ''
      if (installerPath) {
        downloadUrl = absUrl(base, installerPath)
        try {
          const meta = await fetchJsonWithTimeout(absUrl(base, `${installerPath}/meta`), 8000)
          if (meta.filename) filename = String(meta.filename)
          if (meta.size) size = Number(meta.size)
          if (meta.sha256) sha256 = String(meta.sha256)
          if (meta.latest_download_path) downloadUrl = absUrl(base, String(meta.latest_download_path))
          if (!notes && meta.notes) notes = String(meta.notes)
        } catch {
          /* 元数据拉取失败仍可保留下载链接 */
        }
      } else if (typeof checkData.download_zip_path === 'string') {
        downloadUrl = absUrl(base, checkData.download_zip_path)
      }
    } else {
      // 回退查 installer 元数据（仅发布了安装包直链时也能支持灰度更新）
      const metaPlat = plat === 'harmony' ? 'android' : plat
      const meta = await fetchJsonWithTimeout(
        `${base}/v1/installer/${encodeURIComponent(BRAND.appId)}/${encodeURIComponent(metaPlat)}/latest/meta`,
      )
      latestVersion = String(meta.version || BRAND.version)
      rolloutPercent = Number(meta.rollout_percent ?? 100)
      eligible = rolloutPercent >= 100 || (rolloutPercent > 0 && bucket < rolloutPercent)
      const isNewer = compareVersions(latestVersion, BRAND.version) > 0
      hasUpdate = eligible && isNewer
      notes = String(meta.notes || '')
      publishedAt = String(meta.published_at || '')
      filename = String(meta.filename || `shiguang-${latestVersion}.apk`)
      size = Number(meta.size || 0)
      sha256 = String(meta.sha256 || '')
      downloadUrl = absUrl(
        base,
        String(meta.latest_download_path || `/v1/installer/${BRAND.appId}/${metaPlat}/latest`),
      )
    }

    const isNewer = compareVersions(latestVersion, BRAND.version) > 0
    const status: UpdateStatus = hasUpdate ? 'available' : isNewer && !eligible ? 'rolling' : 'latest'

    const res: UpdateCheckResult = {
      status,
      currentVersion: BRAND.version,
      latestVersion,
      channel,
      platform: plat,
      rolloutPercent,
      bucket,
      eligible,
      hasUpdate,
      notes,
      publishedAt,
      downloadUrl,
      filename: filename || `shiguang-${latestVersion}.apk`,
      size,
      sha256,
      checkedAt: Date.now(),
    }

    updateState.result = res
    lsSet(K_LAST, JSON.stringify(res))
    return res
  } catch (err) {
    const msg =
      err instanceof Error && err.name === 'AbortError'
        ? '检查更新超时，请检查网络连接'
        : '暂时无法连接更新服务器'
    if (!opts?.silent) updateState.error = msg
    return null
  } finally {
    updateState.checking = false
  }
}

/** 启动后静默检查一次（不阻塞首屏、离线静默跳过） */
export function scheduleAutoUpdateCheck(): void {
  if (!UPDATE_SUPPORTED || !updateState.autoCheck) return
  void ensureCohort()
  window.setTimeout(() => {
    void checkForUpdate({ silent: true })
  }, 3500)
}

/** 下载并安装更新（Android 优先应用内下载 + SHA-256 校验 + 拉起安装器） */
export async function performUpdateInstall(
  info: UpdateCheckResult,
): Promise<'installing' | 'need_permission' | 'opened' | 'failed'> {
  if (!info.downloadUrl) return 'failed'

  if (isNative && platform === 'android' && /\.apk(\?|$)/i.test(info.filename)) {
    updateState.downloading = true
    updateState.downloadPercent = 0
    let listener: PluginListenerHandle | null = null
    try {
      listener = await AppUpdaterNative.addListener('downloadProgress', (ev) => {
        updateState.downloadPercent = Math.max(0, Math.min(100, Math.round(ev.percent)))
      })
      const r = await AppUpdaterNative.downloadAndInstall({
        url: info.downloadUrl,
        filename: info.filename,
        sha256: info.sha256 || undefined,
      })
      return r.status === 'need_permission' ? 'need_permission' : 'installing'
    } catch {
      try {
        await AppUpdaterNative.openExternal({ url: info.downloadUrl })
        return 'opened'
      } catch {
        return 'failed'
      }
    } finally {
      updateState.downloading = false
      await listener?.remove().catch(() => {})
    }
  }

  try {
    window.open(info.downloadUrl, '_blank', 'noopener')
    return 'opened'
  } catch {
    return 'failed'
  }
}
