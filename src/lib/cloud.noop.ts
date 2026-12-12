/**
 * 去云构建（SHIGUANG_NO_CLOUD=1）时替换 @/lib/cloud 的空实现。
 *
 * 由 vite.config.ts 的 resolve.alias 接管：这样 auth.ts / BackupView 等
 * 现有 import 一个字都不用改，而真正的 cloud.ts 不会被打进产物。
 *
 * 类型用 `export type` 从真模块转出 —— 类型导入在编译期就被擦除，
 * 不会把 cloud.ts 拖进运行时产物，同时省掉在这里重复定义一遍结构。
 *
 * 所有函数都直接抛错而不是静默返回空值：去云版本里如果还有代码路径
 * 调到它们，说明界面 gating 漏了一处，应该在测试里暴露出来，
 * 而不是让用户看到一个「点了没反应」的按钮。
 */
export type {
  AdminOverview,
  AuthResponse,
  CloudSnapshotItem,
  CloudStatusResponse,
  CloudUser,
  SyncProgress,
} from './cloud'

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

function off(): never {
  throw new CloudApiError(0, '此版本不含账号与云端保存', 'CLOUD_DISABLED')
}

/* 账号认证 */
export const apiRegister = off
export const apiLogin = off
export const apiLogout = off
export const apiMe = off
export const apiChangePassword = off

/* 超级管理员 */
export const apiAdminOverview = off
export const apiAdminListUsers = off
export const apiAdminCreateUser = off
export const apiAdminUpdateUser = off
export const apiAdminClearCloudData = off
export const apiAdminDeleteUser = off

/* 云端备份 */
export const apiCloudStatus = off
export const apiDeleteCloudSnapshot = off
export const uploadCloudBackup = off
export const downloadCloudSnapshotAsBackup = off
