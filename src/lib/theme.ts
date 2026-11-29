/**
 * 主题：跟随系统 / 强制浅色 / 强制深色
 *
 * 通过 <html data-theme="dark"> 切换，所有颜色都是 CSS 变量，
 * 切换时不重排、不闪白。原生侧状态栏颜色同步更新。
 */
import { isNative } from './native'
import { isHarmony, harmonySetStatusBar } from './harmony'

export type ThemeMode = 'auto' | 'light' | 'dark'
export type Resolved = 'light' | 'dark'

const META_LIGHT = '#F5F5F3'
const META_DARK = '#0F1012'

let media: MediaQueryList | null = null

export function systemTheme(): Resolved {
  if (typeof window === 'undefined' || !window.matchMedia) return 'light'
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

export function resolveTheme(mode: ThemeMode): Resolved {
  return mode === 'auto' ? systemTheme() : mode
}

function syncStatusBar(resolved: Resolved) {
  if (!isNative) return
  if (isHarmony) {
    harmonySetStatusBar(resolved === 'dark', resolved === 'dark' ? META_DARK : META_LIGHT)
    return
  }
  void (async () => {
    try {
      const { StatusBar, Style } = await import('@capacitor/status-bar')
      // 深色背景配浅色图标，浅色背景配深色图标
      await StatusBar.setStyle({ style: resolved === 'dark' ? Style.Dark : Style.Light })
      await StatusBar.setBackgroundColor({ color: resolved === 'dark' ? META_DARK : META_LIGHT })
    } catch {
      /* 新系统由原生窗口背景决定，忽略 */
    }
  })()
}

/** 应用主题；返回实际生效的主题 */
export function applyTheme(mode: ThemeMode): Resolved {
  const resolved = resolveTheme(mode)
  const root = document.documentElement
  root.dataset.theme = resolved
  root.style.colorScheme = resolved
  document.body.style.background = resolved === 'dark' ? META_DARK : META_LIGHT

  const meta = document.querySelector('meta[name="theme-color"]')
  if (meta) meta.setAttribute('content', resolved === 'dark' ? META_DARK : META_LIGHT)

  syncStatusBar(resolved)
  return resolved
}

/** 监听系统主题变化（仅在 mode=auto 时由调用方决定是否响应） */
export function onSystemThemeChange(cb: (t: Resolved) => void): () => void {
  if (typeof window === 'undefined' || !window.matchMedia) return () => {}
  media = window.matchMedia('(prefers-color-scheme: dark)')
  const handler = () => cb(media!.matches ? 'dark' : 'light')
  media.addEventListener('change', handler)
  return () => media?.removeEventListener('change', handler)
}
