/**
 * 魔法工坊 · 模板与滤镜定义
 *
 * 这里没有任何素材文件：运镜是相机参数，粒子和漏光是着色器里算出来的，
 * 所以整包体积增量只有几 KB，也不用为「加个新模板」去塞一张 GIF。
 */

/** 进度缓动 */
export type Ease = 'linear' | 'inout' | 'out'

/**
 * 粒子类型，数值与着色器里的分支一一对应，改动要同步 shader.ts
 * 0 无 / 1 光斑 / 2 雪 / 3 雨 / 4 浮尘 / 5 花瓣
 */
export const PARTICLE = { none: 0, bokeh: 1, snow: 2, rain: 3, dust: 4, petal: 5 } as const
export type ParticleKind = keyof typeof PARTICLE

export type Camera = {
  /** 起止缩放：1 = 刚好铺满画面，>1 推近 */
  zoom: [number, number]
  /**
   * 起止平移，单位是图片宽高的比例（0.04 = 挪 4%）。
   * 留白要靠 zoom 撑出来：可见范围是 1/zoom，平移超过 (1 - 1/zoom)/2 就会露出边缘。
   */
  pan: [[number, number], [number, number]]
  /** 起止旋转，弧度 */
  rot: [number, number]
  ease: Ease
}

export type FxTemplate = {
  key: string
  label: string
  desc: string
  camera: Camera
  particle: ParticleKind
  /** 粒子密度 0~1 */
  density: number
  /** 呼吸：整段叠加一个缓慢的缩放起伏 */
  breath: number
  /** 手持晃动幅度（图片比例） */
  shake: number
  /** 色差强度，随进度从 30% 涨到 100% */
  ca: number
  vignette: number
  grain: number
  /** 漏光强度 */
  leak: number
  /** 首尾黑场淡入淡出 */
  fadeInOut: boolean
}

export type FxFilter = {
  key: string
  label: string
  /** 抬暗部 */
  lift: [number, number, number]
  /** 压亮部 */
  gain: [number, number, number]
  gamma: number
  sat: number
  contrast: number
  /** 冷暖：正数偏暖 */
  temp: number
  /** 色调：正数偏绿 */
  tint: number
  /** 褪色：抬黑场、降对比 */
  fade: number
  /** 0~1 黑白 */
  mono: number
}

const N: [number, number, number] = [0, 0, 0]

export const TEMPLATES: FxTemplate[] = [
  {
    key: 'push',
    label: '推近',
    desc: '缓慢推近 · 最百搭',
    camera: { zoom: [1.0, 1.2], pan: [[0, 0], [0, 0]], rot: [0, 0], ease: 'out' },
    particle: 'none',
    density: 0,
    breath: 0,
    shake: 0,
    ca: 0,
    vignette: 0.25,
    grain: 0.15,
    leak: 0,
    fadeInOut: false,
  },
  {
    key: 'pull',
    label: '拉远',
    desc: '从细节退到全景',
    camera: { zoom: [1.25, 1.0], pan: [[0, 0], [0, 0]], rot: [0, 0], ease: 'out' },
    particle: 'none',
    density: 0,
    breath: 0,
    shake: 0,
    ca: 0,
    vignette: 0.25,
    grain: 0.15,
    leak: 0,
    fadeInOut: false,
  },
  {
    key: 'pan',
    label: '横移',
    desc: '镜头自左向右平移',
    camera: { zoom: [1.14, 1.14], pan: [[-0.045, 0], [0.045, 0]], rot: [0, 0], ease: 'inout' },
    particle: 'none',
    density: 0,
    breath: 0,
    shake: 0,
    ca: 0,
    vignette: 0.2,
    grain: 0.15,
    leak: 0,
    fadeInOut: false,
  },
  {
    key: 'rise',
    label: '上升',
    desc: '镜头自下而上摇起',
    camera: { zoom: [1.14, 1.14], pan: [[0, 0.045], [0, -0.045]], rot: [0, 0], ease: 'inout' },
    particle: 'none',
    density: 0,
    breath: 0,
    shake: 0,
    ca: 0,
    vignette: 0.2,
    grain: 0.15,
    leak: 0,
    fadeInOut: false,
  },
  {
    key: 'vertigo',
    label: '眩晕',
    desc: '推近 + 边缘色散',
    camera: { zoom: [1.0, 1.4], pan: [[0, 0], [0, 0]], rot: [0, 0.03], ease: 'inout' },
    particle: 'none',
    density: 0,
    breath: 0,
    shake: 0,
    ca: 1,
    vignette: 0.5,
    grain: 0.2,
    leak: 0,
    fadeInOut: false,
  },
  {
    key: 'breath',
    label: '呼吸',
    desc: '轻微起伏 · 像被风吹动',
    camera: { zoom: [1.06, 1.06], pan: [[0, 0], [0, 0]], rot: [0, 0], ease: 'linear' },
    particle: 'none',
    density: 0,
    breath: 0.035,
    shake: 0,
    ca: 0,
    vignette: 0.3,
    grain: 0.12,
    leak: 0,
    fadeInOut: false,
  },
  {
    key: 'handheld',
    label: '手持',
    desc: '带点晃动的现场感',
    camera: { zoom: [1.1, 1.12], pan: [[0, 0], [0, 0]], rot: [0, 0], ease: 'linear' },
    particle: 'none',
    density: 0,
    breath: 0,
    shake: 0.011,
    ca: 0,
    vignette: 0.35,
    grain: 0.3,
    leak: 0,
    fadeInOut: false,
  },
  {
    key: 'rain',
    label: '落雨',
    desc: '细雨斜落 · 适合阴天',
    camera: { zoom: [1.02, 1.12], pan: [[0, 0], [0, 0]], rot: [0, 0], ease: 'out' },
    particle: 'rain',
    density: 0.55,
    breath: 0,
    shake: 0,
    ca: 0,
    vignette: 0.4,
    grain: 0.2,
    leak: 0,
    fadeInOut: false,
  },
  {
    key: 'snow',
    label: '飘雪',
    desc: '雪片缓缓落下',
    camera: { zoom: [1.02, 1.1], pan: [[0, 0], [0, 0]], rot: [0, 0], ease: 'out' },
    particle: 'snow',
    density: 0.5,
    breath: 0,
    shake: 0,
    ca: 0,
    vignette: 0.3,
    grain: 0.12,
    leak: 0,
    fadeInOut: false,
  },
  {
    key: 'bokeh',
    label: '光斑',
    desc: '暖色光斑浮起 · 适合夜晚',
    camera: { zoom: [1.16, 1.02], pan: [[0, 0], [0, 0]], rot: [0, 0], ease: 'out' },
    particle: 'bokeh',
    density: 0.42,
    breath: 0,
    shake: 0,
    ca: 0.3,
    vignette: 0.45,
    grain: 0.18,
    leak: 0.35,
    fadeInOut: false,
  },
  {
    key: 'petal',
    label: '花瓣',
    desc: '粉色花瓣随风飘',
    camera: { zoom: [1.12, 1.12], pan: [[-0.04, 0.02], [0.04, -0.02]], rot: [0, 0], ease: 'inout' },
    particle: 'petal',
    density: 0.38,
    breath: 0,
    shake: 0,
    ca: 0,
    vignette: 0.2,
    grain: 0.1,
    leak: 0,
    fadeInOut: false,
  },
  {
    key: 'film',
    label: '胶片',
    desc: '漏光 + 颗粒 · 老相机味',
    camera: { zoom: [1.04, 1.16], pan: [[0, 0], [0, 0]], rot: [0, 0], ease: 'linear' },
    particle: 'dust',
    density: 0.3,
    breath: 0,
    shake: 0.004,
    ca: 0.5,
    vignette: 0.6,
    grain: 0.6,
    leak: 1,
    fadeInOut: true,
  },
]

export const FILTERS: FxFilter[] = [
  { key: 'none', label: '原片', lift: N, gain: [1, 1, 1], gamma: 1, sat: 1, contrast: 1, temp: 0, tint: 0, fade: 0, mono: 0 },
  { key: 'warm', label: '暖阳', lift: [0.02, 0.01, 0], gain: [1.06, 1.0, 0.92], gamma: 1.05, sat: 1.12, contrast: 1.04, temp: 0.5, tint: 0, fade: 0, mono: 0 },
  { key: 'cool', label: '冷调', lift: [0, 0.01, 0.03], gain: [0.94, 1.0, 1.08], gamma: 1.02, sat: 0.95, contrast: 1.05, temp: -0.6, tint: 0, fade: 0, mono: 0 },
  { key: 'film', label: '胶片', lift: [0.03, 0.02, 0.01], gain: [1.04, 1.0, 0.9], gamma: 1.1, sat: 1.05, contrast: 1.1, temp: 0.3, tint: 0.15, fade: 0.35, mono: 0 },
  { key: 'mono', label: '黑白', lift: N, gain: [1, 1, 1], gamma: 1.05, sat: 1, contrast: 1.18, temp: 0, tint: 0, fade: 0, mono: 1 },
  { key: 'fade', label: '褪色', lift: [0.02, 0.02, 0.03], gain: [0.98, 0.97, 0.94], gamma: 1.12, sat: 0.78, contrast: 0.9, temp: 0.1, tint: 0, fade: 0.8, mono: 0 },
  { key: 'teal', label: '青橙', lift: [0, 0.02, 0.04], gain: [1.08, 0.98, 0.94], gamma: 1.04, sat: 1.18, contrast: 1.1, temp: 0.15, tint: -0.2, fade: 0, mono: 0 },
  { key: 'mist', label: '柔雾', lift: [0.04, 0.04, 0.05], gain: [0.97, 0.98, 1.0], gamma: 1.15, sat: 0.88, contrast: 0.86, temp: -0.15, tint: 0, fade: 0.55, mono: 0 },
]

export function findTemplate(key: string): FxTemplate {
  return TEMPLATES.find((t) => t.key === key) || TEMPLATES[0]
}

export function findFilter(key: string): FxFilter {
  return FILTERS.find((f) => f.key === key) || FILTERS[0]
}

/** 每一帧实际喂给着色器的参数 */
export type Frame = {
  t: number
  time: number
  zoom: number
  panX: number
  panY: number
  rot: number
  ca: number
  vignette: number
  grain: number
  leak: number
  particle: number
  density: number
  black: number
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v
}

export function easeAt(t: number, kind: Ease): number {
  const x = clamp01(t)
  if (kind === 'out') return 1 - (1 - x) * (1 - x)
  if (kind === 'inout') return x * x * (3 - 2 * x)
  return x
}

/**
 * 算出一帧的全部参数。
 *
 * time 用真实秒数而不是 t * 时长：粒子和颗粒要按真实时间流动，
 * 这样预览循环播放和导出时的运动速度才一致。
 */
export function frameAt(tpl: FxTemplate, t: number, time: number): Frame {
  const e = easeAt(t, tpl.camera.ease)
  const mix = (a: number, b: number) => a + (b - a) * e
  let zoom = mix(tpl.camera.zoom[0], tpl.camera.zoom[1])
  let panX = mix(tpl.camera.pan[0][0], tpl.camera.pan[1][0])
  let panY = mix(tpl.camera.pan[0][1], tpl.camera.pan[1][1])
  const rot = mix(tpl.camera.rot[0], tpl.camera.rot[1])

  if (tpl.breath) zoom *= 1 + Math.sin(time * 1.6) * tpl.breath
  if (tpl.shake) {
    panX += Math.sin(time * 3.1) * tpl.shake + Math.sin(time * 7.3 + 1.2) * tpl.shake * 0.5
    panY += Math.cos(time * 2.7) * tpl.shake + Math.sin(time * 6.1 + 0.4) * tpl.shake * 0.5
  }

  const edge = tpl.fadeInOut ? 0.07 : 0
  const black = edge
    ? Math.max(1 - clamp01(t / edge), 1 - clamp01((1 - t) / edge))
    : 0

  return {
    t,
    time,
    zoom,
    panX,
    panY,
    rot,
    ca: tpl.ca * (0.3 + 0.7 * e),
    vignette: tpl.vignette,
    grain: tpl.grain,
    leak: tpl.leak,
    particle: PARTICLE[tpl.particle],
    density: tpl.density,
    black,
  }
}
