/**
 * localStorage 的薄封装
 *
 * 只做两件事：给键加统一的命名空间前缀、把「存不进去」的异常吃掉。
 * 隐私模式或存储配额满的时候 localStorage 会直接抛错，不该让界面跟着崩。
 */
import { STORAGE_NS } from './brand'

function full(key: string): string {
  return `${STORAGE_NS}.${key}`
}

export function lsGet(key: string): string | null {
  try {
    return localStorage.getItem(full(key))
  } catch {
    return null
  }
}

export function lsSet(key: string, value: string): void {
  try {
    localStorage.setItem(full(key), value)
  } catch {
    /* 存不进去也不是致命错误 */
  }
}

export function lsGetNumber(key: string, fallback: number): number {
  const raw = lsGet(key)
  const n = Number(raw)
  return raw !== null && Number.isFinite(n) && n > 0 ? n : fallback
}
