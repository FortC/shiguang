import { reactive } from 'vue'

/* ---------------- 轻提示 ---------------- */

export const toastState = reactive({ text: '', show: false })
let timer: number | undefined

export function toast(text: string, ms = 1800) {
  toastState.text = text
  toastState.show = true
  window.clearTimeout(timer)
  timer = window.setTimeout(() => (toastState.show = false), ms)
}

/* ---------------- 撤销条 ---------------- */

export const snackState = reactive({
  text: '',
  label: '',
  show: false,
  run: null as null | (() => void),
})

let snackTimer: number | undefined

/**
 * 显示带操作按钮的底部提示条，5 秒内可撤销。
 * 例：snack('已删除 1 条记录', '撤销', () => restoreRecords([rec]))
 */
export function snack(text: string, label: string, run: () => void, ms = 5000) {
  snackState.text = text
  snackState.label = label
  snackState.run = run
  snackState.show = true
  window.clearTimeout(snackTimer)
  snackTimer = window.setTimeout(() => {
    snackState.show = false
    snackState.run = null
  }, ms)
}

export function triggerSnack() {
  const fn = snackState.run
  snackState.show = false
  snackState.run = null
  window.clearTimeout(snackTimer)
  fn?.()
}

export function hideSnack() {
  snackState.show = false
  snackState.run = null
  window.clearTimeout(snackTimer)
}
