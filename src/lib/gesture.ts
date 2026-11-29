/**
 * 触摸手势
 *
 * 只封装三件事：单指滑动（列表行、翻页）、双指缩放（图墙密度）、长按（进入多选）。
 * 全部基于原生 touch 事件，不引第三方库；竖向滚动始终交给浏览器，
 * 只有在判定为横向手势后才需要调用方阻止默认行为。
 */
import { onBeforeUnmount, onMounted, watch, type Ref } from 'vue'

export type SwipeHandlers = {
  /** 手指移动中，dx/dy 为相对起点的位移 */
  move?: (dx: number, dy: number) => void
  /** 手指抬起，dx/dy 为总位移 */
  end?: (dx: number, dy: number) => void
  /** 手势被判定为横向（调用方可在此锁住滚动） */
  lock?: () => void
}

type SwipeOpts = {
  /** 横向判定阈值（px），超过才锁定为横向手势 */
  threshold?: number
  /** 只允许单向生效，默认双向 */
  axis?: 'x' | 'y'
}

/**
 * 单指滑动。返回一个 refresh 函数（一般不需要用）。
 */
export function useSwipe(
  target: Ref<HTMLElement | null>,
  handlers: SwipeHandlers,
  opts: SwipeOpts = {},
): void {
  const threshold = opts.threshold ?? 8
  const axis = opts.axis ?? 'x'
  let sx = 0
  let sy = 0
  let tracking = false
  let locked = false

  function onStart(e: TouchEvent) {
    if (e.touches.length !== 1) {
      tracking = false
      return
    }
    const t = e.touches[0]
    sx = t.clientX
    sy = t.clientY
    tracking = true
    locked = false
  }

  function onMove(e: TouchEvent) {
    if (!tracking || e.touches.length !== 1) return
    const t = e.touches[0]
    const dx = t.clientX - sx
    const dy = t.clientY - sy
    if (!locked) {
      const over = axis === 'x' ? Math.abs(dx) > threshold && Math.abs(dx) > Math.abs(dy) : Math.abs(dy) > threshold && Math.abs(dy) > Math.abs(dx)
      if (!over) {
        // 竖向意图明确时直接放弃，避免干扰页面滚动
        if (Math.abs(dy) > 14 && Math.abs(dy) > Math.abs(dx)) tracking = false
        return
      }
      locked = true
      handlers.lock?.()
    }
    if (locked) {
      e.preventDefault()
      handlers.move?.(dx, dy)
    }
  }

  function onEnd(e: TouchEvent) {
    if (!tracking) return
    tracking = false
    if (!locked) return
    const t = e.changedTouches[0]
    handlers.end?.(t.clientX - sx, t.clientY - sy)
    locked = false
  }

  let el: HTMLElement | null = null
  function bind(node: HTMLElement | null) {
    if (el === node) return
    unbind()
    el = node
    if (!el) return
    el.addEventListener('touchstart', onStart, { passive: true })
    el.addEventListener('touchmove', onMove, { passive: false })
    el.addEventListener('touchend', onEnd, { passive: true })
    el.addEventListener('touchcancel', onEnd, { passive: true })
  }
  function unbind() {
    if (!el) return
    el.removeEventListener('touchstart', onStart)
    el.removeEventListener('touchmove', onMove)
    el.removeEventListener('touchend', onEnd)
    el.removeEventListener('touchcancel', onEnd)
    el = null
  }

  onMounted(() => bind(target.value))
  watch(target, (node) => bind(node))
  onBeforeUnmount(unbind)
}

/** 双指缩放：回调给出缩放比例（1 = 未缩放） */
export function usePinch(target: Ref<HTMLElement | null>, onScale: (scale: number) => void): void {
  let startDist = 0
  let lastScale = 1

  function dist(e: TouchEvent) {
    const [a, b] = [e.touches[0], e.touches[1]]
    return Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)
  }

  function onStart(e: TouchEvent) {
    if (e.touches.length === 2) {
      startDist = dist(e)
      lastScale = 1
    }
  }
  function onMove(e: TouchEvent) {
    if (e.touches.length !== 2 || !startDist) return
    e.preventDefault()
    lastScale = dist(e) / startDist
  }
  function onEnd() {
    if (startDist && Math.abs(lastScale - 1) > 0.06) onScale(lastScale)
    startDist = 0
    lastScale = 1
  }

  let el: HTMLElement | null = null
  function bind(node: HTMLElement | null) {
    if (el === node) return
    unbind()
    el = node
    if (!el) return
    el.addEventListener('touchstart', onStart, { passive: true })
    el.addEventListener('touchmove', onMove, { passive: false })
    el.addEventListener('touchend', onEnd, { passive: true })
    el.addEventListener('touchcancel', onEnd, { passive: true })
  }
  function unbind() {
    if (!el) return
    el.removeEventListener('touchstart', onStart)
    el.removeEventListener('touchmove', onMove)
    el.removeEventListener('touchend', onEnd)
    el.removeEventListener('touchcancel', onEnd)
    el = null
  }

  onMounted(() => bind(target.value))
  watch(target, (node) => bind(node))
  onBeforeUnmount(unbind)
}

/** 长按：按住不动 480ms 触发，移动超过 10px 取消 */
export function useLongPress(target: Ref<HTMLElement | null>, cb: () => void, ms = 480): void {
  let timer: number | undefined
  let sx = 0
  let sy = 0

  function clear() {
    window.clearTimeout(timer)
    timer = undefined
  }
  function onStart(e: TouchEvent) {
    if (e.touches.length !== 1) return
    sx = e.touches[0].clientX
    sy = e.touches[0].clientY
    clear()
    timer = window.setTimeout(() => {
      timer = undefined
      cb()
    }, ms)
  }
  function onMove(e: TouchEvent) {
    if (!timer || e.touches.length !== 1) return
    const t = e.touches[0]
    if (Math.abs(t.clientX - sx) > 10 || Math.abs(t.clientY - sy) > 10) clear()
  }

  let el: HTMLElement | null = null
  function bind(node: HTMLElement | null) {
    if (el === node) return
    unbind()
    el = node
    if (!el) return
    el.addEventListener('touchstart', onStart, { passive: true })
    el.addEventListener('touchmove', onMove, { passive: true })
    el.addEventListener('touchend', clear, { passive: true })
    el.addEventListener('touchcancel', clear, { passive: true })
  }
  function unbind() {
    if (!el) return
    clear()
    el.removeEventListener('touchstart', onStart)
    el.removeEventListener('touchmove', onMove)
    el.removeEventListener('touchend', clear)
    el.removeEventListener('touchcancel', clear)
    el = null
  }

  onMounted(() => bind(target.value))
  watch(target, (node) => bind(node))
  onBeforeUnmount(unbind)
}
