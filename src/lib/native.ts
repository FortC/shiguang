/**
 * 原生能力层（Capacitor）
 *
 * 设计原则：
 * 1. 所有插件都动态 import —— Web 构建不会把原生代码打进首屏包；
 * 2. 每一个原生调用都有 Web 降级路径，同一份代码在浏览器里依然可用；
 * 3. 原生侧只做"浏览器做不到的事"：拍照、写入相册、分享面板、返回键、触感、状态栏。
 */
import { Capacitor, registerPlugin } from '@capacitor/core'
import type { Router } from 'vue-router'
import { toast } from './toast'
import { blobToCompressedDataURL, PHOTO_MAX_EDGE, PHOTO_QUALITY } from './image'
import {
  isHarmony,
  harmonyExit,
  harmonyHaptic,
  harmonyPickPhoto,
  harmonyPickText,
  harmonySaveImage,
  harmonySaveText,
  harmonySaveVideo,
  harmonySetStatusBar,
  harmonyShareImage,
} from './harmony'

/** 鸿蒙（ArkWeb）也走原生路径，只是插件换成了 ArkTS 侧的桥 */
export const isNative = isHarmony || Capacitor.isNativePlatform()
export const platform = isHarmony ? 'harmony' : Capacitor.getPlatform()

/** 供 CSS 使用：html.native 下切换为全屏、无外框、无文本选中 */
if (isNative) document.documentElement.classList.add('native')

/* ------------------------------------------------------------------ */
/*  返回键拦截栈：Sheet / 弹层可以临时接管返回键                        */
/* ------------------------------------------------------------------ */

type BackHandler = () => boolean
const backHandlers: BackHandler[] = []

export function onBack(fn: BackHandler): () => void {
  backHandlers.push(fn)
  return () => {
    const i = backHandlers.indexOf(fn)
    if (i >= 0) backHandlers.splice(i, 1)
  }
}

function runBack(): boolean {
  for (let i = backHandlers.length - 1; i >= 0; i--) {
    try {
      if (backHandlers[i]()) return true
    } catch {
      /* 忽略单个处理器的异常 */
    }
  }
  return false
}

/* ------------------------------------------------------------------ */
/*  轻触反馈                                                           */
/* ------------------------------------------------------------------ */

export async function haptic(kind: 'light' | 'select' | 'success' = 'light'): Promise<void> {
  if (!isNative) return
  if (isHarmony) {
    harmonyHaptic(kind)
    return
  }
  try {
    const { Haptics, ImpactStyle, NotificationType } = await import('@capacitor/haptics')
    if (kind === 'select') await Haptics.selectionChanged()
    else if (kind === 'success') await Haptics.notification({ type: NotificationType.Success })
    else await Haptics.impact({ style: ImpactStyle.Light })
  } catch {
    /* 设备不支持则静默忽略 */
  }
}

/* ------------------------------------------------------------------ */
/*  初始化：状态栏、返回键、键盘、安全区                                */
/* ------------------------------------------------------------------ */

const ROOT_PATHS = ['/today', '/calendar', '/gallery', '/me']

let started = false

export async function initNative(router: Router): Promise<void> {
  if (!isNative || started) return
  started = true

  if (isHarmony) {
    initHarmony(router)
    return
  }

  const [{ StatusBar, Style }, { App }] = await Promise.all([
    import('@capacitor/status-bar'),
    import('@capacitor/app'),
  ])

  // 状态栏：奶油底 + 深色图标，和纸感界面连成一片
  try {
    await StatusBar.setStyle({ style: Style.Light })
    await StatusBar.setBackgroundColor({ color: '#F5F5F3' })
  } catch {
    /* 新系统上由原生窗口负责 */
  }

  // 返回键：先给弹层，再按路由返回，根页面双击退出
  let lastBackAt = 0
  App.addListener('backButton', ({ canGoBack }) => {
    if (runBack()) return

    const path = router.currentRoute.value.path
    if (ROOT_PATHS.includes(path)) {
      const now = Date.now()
      if (now - lastBackAt < 1600) {
        App.exitApp()
        return
      }
      lastBackAt = now
      toast('再按一次退出拾光')
      haptic('light')
      return
    }

    if (canGoBack) router.back()
    else router.replace('/today')
  })

  // 键盘：把正在编辑的输入框滚到可视区域中间，
  // 避免 Android 上软键盘顶起来后输入框被遮住
  try {
    const { Keyboard } = await import('@capacitor/keyboard')
    Keyboard.addListener('keyboardWillShow', () => {
      window.setTimeout(() => {
        const el = document.activeElement as HTMLElement | null
        if (!el || !/^(INPUT|TEXTAREA)$/.test(el.tagName)) return
        el.scrollIntoView({ block: 'center', behavior: 'smooth' })
      }, 260)
    })
  } catch {
    /* 无键盘插件时忽略 */
  }

  // 从后台回到前台时重新同步一次安全区（分屏、旋转、导航栏切换）
  App.addListener('appStateChange', ({ isActive }) => {
    if (isActive) syncInsets()
  })
}

/**
 * 鸿蒙侧初始化。
 *
 * 返回键由 ArkTS 的 onBackPress 调 window.__harmonyBack()，
 * 所以这里把「先弹层、再路由、最后双击退出」的逻辑暴露给原生，
 * 状态栏也跟着主题走。
 */
function initHarmony(router: Router): void {
  let lastBackAt = 0

  const w = window as unknown as {
    __harmonyBack?: () => boolean
    __harmonyToast?: (msg: string) => void
  }

  w.__harmonyToast = (msg: string) => toast(msg)

  w.__harmonyBack = () => {
    if (runBack()) return true

    const path = router.currentRoute.value.path
    if (ROOT_PATHS.includes(path)) {
      const now = Date.now()
      if (now - lastBackAt < 1600) {
        harmonyExit()
        return true
      }
      lastBackAt = now
      toast('再按一次退出拾光')
      haptic('light')
      return true
    }

    // 直接打开某个日期时没有上一页，退回首页而不是把应用关掉
    if (window.history.state?.back) router.back()
    else router.replace('/today')
    return true
  }

  harmonySetStatusBar(false, '#F5F5F3')
  syncInsets()
}

/** 原生侧会把真实安全区写进 CSS 变量；这里只做兜底重排 */
function syncInsets() {
  const root = document.documentElement
  if (!root.style.getPropertyValue('--safe-t')) {
    root.style.setProperty('--safe-t', '0px')
  }
  if (!root.style.getPropertyValue('--safe-b')) {
    root.style.setProperty('--safe-b', '0px')
  }
}

/* ------------------------------------------------------------------ */
/*  相册 / 相机                                                        */
/* ------------------------------------------------------------------ */

/** 照片来源：camera = 系统相机，album = 系统相册 */
export type PhotoSource = 'camera' | 'album'

/** 相册一次最多选几张：朋友圈的 9 张是大家最熟的上限，也免得一次压太久 */
export const PICK_MAX = 9

/** 取图失败的共同原因 */
type PickFailure = { status: 'cancel' } | { status: 'denied' } | { status: 'nocam' } | { status: 'error'; message: string }

export type PhotoPickResult = { status: 'ok'; url: string } | { status: 'web' } | PickFailure

export type PhotoBatchResult =
  | { status: 'ok'; urls: string[]; count: number }
  | { status: 'web' }
  | PickFailure

export type PickOptions = {
  source: PhotoSource
  /** 一次最多几张，1 = 单选（头像等场景） */
  max?: number
  /**
   * 每压好一张就回调一次。允许「边取边显示」——多选 9 张时不必干等两秒。
   * 一旦传了这个回调，返回值的 urls 就是空数组，避免同一张被处理两遍。
   */
  onPhoto?: (url: string, index: number, total: number) => void
}

/** 原生取图超时（毫秒）：防止 Activity 被系统回收后 promise 永挂，把界面卡死 */
const PICK_TIMEOUT = 120_000

/**
 * 取照片，支持一次多张。
 *
 * 这里刻意**不使用** CameraSource.Prompt：Capacitor 的 Prompt 用的是它自带的
 * CameraBottomSheetDialogFragment（纯黑文字、无按压反馈、内部 getRootView 用法有缺陷），
 * 在深色主题下选项几乎看不见，取消时还可能不回调导致整个界面卡在 busy。
 * 改为由应用内自绘选择面板决定来源，这里只负责「相机」或「相册」的直接调用。
 */
export async function pickPhotos(opt: PickOptions): Promise<PhotoBatchResult> {
  const { source, onPhoto } = opt
  const max = Math.max(1, Math.min(PICK_MAX, opt.max ?? PICK_MAX))

  if (!isNative) return { status: 'web' }

  const urls: string[] = []
  const collect = (url: string, index: number, total: number) => {
    urls.push(url)
    onPhoto?.(url, index, total)
  }
  const ok = (): PhotoBatchResult => ({
    status: 'ok',
    urls: onPhoto ? [] : urls,
    count: urls.length,
  })

  if (isHarmony) {
    const r = await harmonyPickPhoto(source, source === 'camera' ? 1 : max, (url, i, t) => collect(url, i, t))
    if (r.ok) {
      if (!urls.length) return { status: 'error', message: 'empty' }
      return ok()
    }
    if (r.reason === 'cancel') return { status: 'cancel' }
    if (r.reason === 'denied') return { status: 'denied' }
    if (r.reason === 'nocam') return { status: 'nocam' }
    return { status: 'error', message: r.reason ?? 'error' }
  }

  // Android / iOS：相册多选走系统选取器；插件版本不支持时自动退回单张
  if (source === 'album' && max > 1) {
    const many = await galleryMany(max)
    if (many && many.length) {
      many.forEach((url, i) => collect(url, i, many.length))
      return ok()
    }
    if (many) return { status: 'cancel' }
  }

  const one = await takeOne(source)
  if (one.status === 'ok') {
    collect(one.url, 0, 1)
    return ok()
  }
  return one
}

/** 取一张（头像、相机等场景保持单选语义） */
export async function pickPhoto(source: PhotoSource = 'album'): Promise<PhotoPickResult> {
  if (!isNative) return { status: 'web' }
  const r = await pickPhotos({ source, max: 1 })
  if (r.status === 'ok' && r.count > 0) {
    // 未传 onPhoto，urls 必然有值
    return { status: 'ok', url: r.urls[0] }
  }
  if (r.status === 'ok') return { status: 'error', message: 'empty' }
  return r
}

/**
 * Android 相册多选。
 *
 * Capacitor 8.1 才有 chooseFromGallery，返回的是 uri 而不是 base64，
 * 还得自己读成 Blob 再压。整段用 try 包住：插件不支持、系统拦截、
 * 读取失败都返回 null，让调用方安静退回单张，不会把取图链路弄坏。
 */
async function galleryMany(max: number): Promise<string[] | null> {
  try {
    const mod = await import('@capacitor/camera')
    const cam = mod.Camera as unknown as {
      chooseFromGallery?: (o: unknown) => Promise<{
        results?: Array<{ uri?: string; webPath?: string }>
      }>
    }
    if (typeof cam.chooseFromGallery !== 'function') return null

    const res = await cam.chooseFromGallery({
      mediaType: mod.MediaTypeSelection.Photo,
      allowMultipleSelection: max > 1,
      limit: max,
      editable: 'no',
      includeMetadata: false,
    })
    const items = res.results ?? []
    const out: string[] = []
    for (const item of items) {
      const path = item.webPath || (item.uri ? Capacitor.convertFileSrc(item.uri) : '')
      if (!path) continue
      const blob = await (await fetch(path)).blob()
      out.push(await blobToCompressedDataURL(blob))
    }
    return out
  } catch {
    return null
  }
}

/** 单张取图：相机用系统相机，相册用 Camera.getPhoto */
async function takeOne(source: PhotoSource): Promise<PhotoPickResult> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    const { Camera, CameraResultType, CameraSource } = await import('@capacitor/camera')

    const shoot = (async () => {
      const photo = await Camera.getPhoto({
        resultType: CameraResultType.Base64,
        source: source === 'camera' ? CameraSource.Camera : CameraSource.Photos,
        quality: Math.round(PHOTO_QUALITY * 100),
        width: PHOTO_MAX_EDGE,
        correctOrientation: true,
        allowEditing: false,
        // 不让日记照片顺手写进系统相册，避免污染用户图库
        saveToGallery: false,
      })
      if (!photo.base64String) return null
      return `data:image/${photo.format || 'jpeg'};base64,${photo.base64String}`
    })()

    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('PICK_TIMEOUT')), PICK_TIMEOUT)
    })

    const url = await Promise.race([shoot, timeout])
    if (!url) return { status: 'error', message: 'empty' }
    return { status: 'ok', url }
  } catch (err) {
    const msg = String((err as { message?: string })?.message ?? err ?? '')
    // 用户在系统界面按返回 / 取消：插件以 reject 形式返回，属于正常路径
    if (/cancel/i.test(msg)) return { status: 'cancel' }
    if (/denied|permission/i.test(msg)) return { status: 'denied' }
    if (/camera available|resolve camera/i.test(msg)) return { status: 'nocam' }
    return { status: 'error', message: msg }
  } finally {
    if (timer) clearTimeout(timer)
  }
}

/* ------------------------------------------------------------------ */
/*  写入相册 / 分享 / 导出                                             */
/* ------------------------------------------------------------------ */

type MediaStorePlugin = {
  save(options: { base64: string; name: string }): Promise<{ uri: string }>
  saveVideo(options: { base64: string; name: string }): Promise<{ uri: string }>
}

const MediaStore = registerPlugin<MediaStorePlugin>('MediaStore')

/** 保存图片到系统相册（Android MediaStore / Web 下载） */
export async function saveImage(
  dataURL: string,
  filename: string,
): Promise<'saved' | 'shared' | 'failed'> {
  if (!isNative) {
    const a = document.createElement('a')
    a.href = dataURL
    a.download = filename
    document.body.appendChild(a)
    a.click()
    a.remove()
    return 'saved'
  }

  const base64 = dataURL.slice(dataURL.indexOf(',') + 1)

  if (isHarmony) {
    const r = await harmonySaveImage(base64, filename)
    if (r.ok) {
      haptic('success')
      return 'saved'
    }
    // 用户在系统弹窗里取消，或没有相册权限：退回分享面板
    return (await shareImage(dataURL, filename)) ? 'shared' : 'failed'
  }

  try {
    await MediaStore.save({ base64, name: filename })
    haptic('success')
    return 'saved'
  } catch {
    // 老系统或无权限时退化为系统分享面板（可另存到相册/文件）
    return (await shareImage(dataURL, filename)) ? 'shared' : 'failed'
  }
}

/**
 * 保存视频到系统相册（Android MediaStore.Video / 鸿蒙 PhotoType.VIDEO / Web 下载）。
 *
 * 不能复用 saveImage：图片接口会按 IMAGE 建相册条目，mp4 写进去后系统扫描
 * 解析失败，条目会被清掉，用户在相册里根本找不到。
 */
export async function saveVideo(dataURL: string, filename: string): Promise<'saved' | 'failed'> {
  if (!isNative) {
    const a = document.createElement('a')
    a.href = dataURL
    a.download = filename
    document.body.appendChild(a)
    a.click()
    a.remove()
    return 'saved'
  }

  const base64 = dataURL.slice(dataURL.indexOf(',') + 1)

  if (isHarmony) {
    const r = await harmonySaveVideo(base64, filename)
    if (r.ok) {
      haptic('success')
      return 'saved'
    }
    return 'failed'
  }

  try {
    await MediaStore.saveVideo({ base64, name: filename })
    haptic('success')
    return 'saved'
  } catch {
    return 'failed'
  }
}

/** 调起系统分享面板 */
export async function shareImage(
  dataURL: string,
  filename: string,
  text = '我的照片日记',
): Promise<boolean> {
  if (!isNative) {
    const a = document.createElement('a')
    a.href = dataURL
    a.download = filename
    a.click()
    return true
  }
  if (isHarmony) {
    const r = await harmonyShareImage(dataURL.slice(dataURL.indexOf(',') + 1), filename, text)
    if (r.ok) return true
    toast('分享没有成功，可以直接保存到相册')
    return false
  }
  try {
    const [{ Filesystem, Directory }, { Share }] = await Promise.all([
      import('@capacitor/filesystem'),
      import('@capacitor/share'),
    ])
    const written = await Filesystem.writeFile({
      path: filename,
      data: dataURL.slice(dataURL.indexOf(',') + 1),
      directory: Directory.Cache,
      recursive: true,
    })
    await Share.share({ title: filename, text, files: [written.uri], dialogTitle: '分享这条记录' })
    return true
  } catch {
    toast('分享没有成功，可以直接保存到相册')
    return false
  }
}

/** 导出文本文件（JSON 备份等）：原生走分享面板，Web 走下载 */
export async function saveText(text: string, filename: string, mime = 'application/json'): Promise<boolean> {
  if (!isNative) {
    const blob = new Blob([text], { type: mime })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = filename
    document.body.appendChild(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 4000)
    return true
  }
  if (isHarmony) {
    const r = await harmonySaveText(text, filename)
    if (r.ok) return true
    toast('导出失败，请重试')
    return false
  }
  try {
    const [{ Filesystem, Directory, Encoding }, { Share }] = await Promise.all([
      import('@capacitor/filesystem'),
      import('@capacitor/share'),
    ])
    const written = await Filesystem.writeFile({
      path: filename,
      data: text,
      directory: Directory.Cache,
      encoding: Encoding.UTF8,
      recursive: true,
    })
    await Share.share({ title: filename, files: [written.uri], dialogTitle: '导出备份' })
    return true
  } catch {
    toast('导出失败，请重试')
    return false
  }
}

/** 读取用户选择的文本文件（导入备份） */
export async function pickTextFile(accept = 'application/json'): Promise<string | null> {
  if (isHarmony) {
    const r = await harmonyPickText()
    return r.ok && typeof r.text === 'string' ? r.text : null
  }
  return new Promise((resolve) => {
    let settled = false
    const done = (val: string | null) => {
      if (settled) return
      settled = true
      resolve(val)
    }
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = accept
    input.addEventListener('cancel', () => done(null))
    input.onchange = () => {
      const f = input.files?.[0]
      if (!f) return done(null)
      const reader = new FileReader()
      reader.onload = () => done(String(reader.result ?? ''))
      reader.onerror = () => done(null)
      reader.readAsText(f)
    }
    input.click()
  })
}

/** 退出时隐藏启动屏，衔接首屏 */
export async function hideSplash(): Promise<void> {
  // 鸿蒙的启动页由系统窗口负责，页面加载完自然消失
  if (!isNative || isHarmony) return
  try {
    const { SplashScreen } = await import('@capacitor/splash-screen')
    await SplashScreen.hide()
  } catch {
    /* 忽略 */
  }
}
