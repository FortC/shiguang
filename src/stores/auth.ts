/**
 * 账号与云端权限状态管理
 *
 * 离线优先：无账号也可完整使用拾光本机全部功能；
 * 登录账号且经超级管理员开通云端保存权限后，可享受发布服务器上的 1 GB 独立云端备份空间。
 */
import { computed, reactive } from 'vue'
import {
  apiChangePassword,
  apiLogin,
  apiLogout,
  apiMe,
  apiRegister,
  CloudApiError,
  type CloudUser,
} from '@/lib/cloud'
import { CLOUD_ENABLED } from '@/lib/features'
import { lsGet, lsSet } from '@/lib/storage'

const K_TOKEN = 'auth.token'
const K_USER = 'auth.user'

/**
 * 去云构建下不读本机残留的会话。
 *
 * 鸿蒙版是全新安装，本来不会有 token；但「同一个 WebView 源被复用过」
 * 或日后从带云版本迁移数据时，残留 token 会让界面以为登录了，
 * 而实际接口全是空实现 —— 那比直接不显示账号更糟。
 */
function loadToken(): string {
  if (!CLOUD_ENABLED) return ''
  return lsGet(K_TOKEN) || ''
}

function loadCachedUser(): CloudUser | null {
  if (!CLOUD_ENABLED) return null
  const raw = lsGet(K_USER)
  if (!raw) return null
  try {
    return JSON.parse(raw) as CloudUser
  } catch {
    return null
  }
}

export const authState = reactive({
  token: loadToken(),
  user: loadCachedUser() as CloudUser | null,
  loading: false,
  syncedOnce: false,
})

function saveSession(token: string, user: CloudUser | null): void {
  authState.token = token
  authState.user = user
  lsSet(K_TOKEN, token)
  lsSet(K_USER, user ? JSON.stringify(user) : '')
}

export function clearSession(): void {
  saveSession('', null)
}

export function updateCachedUser(user: CloudUser): void {
  authState.user = user
  lsSet(K_USER, JSON.stringify(user))
}

export const isLoggedIn = computed(() => Boolean(authState.token && authState.user))
export const isSuperAdmin = computed(() => authState.user?.role === 'superadmin')
export const isCloudEnabled = computed(() => Boolean(authState.user?.cloud_enabled))
export const isUnlimitedQuota = computed(() => Boolean(authState.user && authState.user.quota_bytes <= 0))
export const cloudUsageRatio = computed(() => {
  const u = authState.user
  if (!u || !u.quota_bytes || u.quota_bytes <= 0) return 0
  return Math.min(1, Math.max(0, u.used_bytes / u.quota_bytes))
})

export async function refreshAuthProfile(silent = true): Promise<CloudUser | null> {
  if (!authState.token) return null
  authState.loading = true
  try {
    const res = await apiMe(authState.token)
    updateCachedUser(res.user)
    authState.syncedOnce = true
    return res.user
  } catch (err) {
    if (err instanceof CloudApiError && (err.status === 401 || err.status === 403)) {
      clearSession()
    }
    if (!silent) throw err
    return authState.user
  } finally {
    authState.loading = false
  }
}

export async function loginAccount(username: string, password: string): Promise<CloudUser> {
  authState.loading = true
  try {
    const res = await apiLogin(username, password)
    saveSession(res.access_token, res.user)
    authState.syncedOnce = true
    return res.user
  } finally {
    authState.loading = false
  }
}

export async function registerAccount(
  username: string,
  password: string,
  nickname: string,
): Promise<CloudUser> {
  authState.loading = true
  try {
    const res = await apiRegister(username, password, nickname)
    saveSession(res.access_token, res.user)
    authState.syncedOnce = true
    return res.user
  } finally {
    authState.loading = false
  }
}

export async function logoutAccount(): Promise<void> {
  const token = authState.token
  clearSession()
  if (token) {
    try {
      await apiLogout(token)
    } catch {
      /* 离线退出时本地已清会话 */
    }
  }
}

export async function changeAccountPassword(oldPassword: string, newPassword: string): Promise<CloudUser> {
  if (!authState.token) throw new CloudApiError(401, '请先登录', 'UNAUTHORIZED')
  authState.loading = true
  try {
    const res = await apiChangePassword(authState.token, oldPassword, newPassword)
    saveSession(res.access_token, res.user)
    return res.user
  } finally {
    authState.loading = false
  }
}
