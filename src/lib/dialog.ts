/**
 * 全局确认对话框
 *
 * 不用 window.confirm：它在 Android WebView 里样式不可控、不支持按钮文案，
 * 而且会阻塞渲染。这里用 Promise + 全局状态，任何地方都能 await。
 */
import { reactive } from 'vue'

export type ConfirmOptions = {
  title: string
  message?: string
  confirmText?: string
  cancelText?: string
  danger?: boolean
}

export const confirmState = reactive({
  open: false,
  options: { title: '', message: '', confirmText: '确定', cancelText: '取消', danger: false } as Required<ConfirmOptions>,
  resolve: null as null | ((v: boolean) => void),
})

export function askConfirm(options: ConfirmOptions): Promise<boolean> {
  // 连续弹窗时，先把上一个当作取消
  confirmState.resolve?.(false)
  confirmState.options = {
    title: options.title,
    message: options.message || '',
    confirmText: options.confirmText || '确定',
    cancelText: options.cancelText || '取消',
    danger: !!options.danger,
  }
  confirmState.open = true
  return new Promise<boolean>((resolve) => {
    confirmState.resolve = resolve
  })
}

export function settleConfirm(v: boolean): void {
  confirmState.open = false
  const r = confirmState.resolve
  confirmState.resolve = null
  r?.(v)
}
