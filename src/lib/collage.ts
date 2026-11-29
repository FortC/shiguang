/**
 * 拼图长图渲染
 *
 * 把多天、多张照片拼成一张可保存/分享的长图。
 * 与「分享卡片」不同，这里不追求版式花哨，而是干净的照片墙 + 一行时间说明，
 * 适合发朋友圈九宫格之外的长图场景。
 */

export type CollageOptions = {
  title?: string
  subtitle?: string
  cols?: number
  watermark?: boolean
  signature?: string
}

const W = 1080
const MARGIN = 56
const GAP = 8
const RADIUS = 6

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.decoding = 'async'
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('image load failed'))
    img.src = src
  })
}

function drawCover(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  x: number,
  y: number,
  w: number,
  h: number,
) {
  const scale = Math.max(w / img.width, h / img.height)
  const dw = img.width * scale
  const dh = img.height * scale
  ctx.drawImage(img, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh)
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
}

/** 分批加载，避免一次性解码几十张大图把内存打满 */
async function loadAll(srcs: string[], batch = 6): Promise<HTMLImageElement[]> {
  const out: HTMLImageElement[] = []
  for (let i = 0; i < srcs.length; i += batch) {
    const part = await Promise.all(srcs.slice(i, i + batch).map((s) => loadImage(s).catch(() => null)))
    for (const p of part) if (p) out.push(p)
    // 让出一帧，保持界面可响应
    await new Promise((r) => setTimeout(r, 0))
  }
  return out
}

export async function renderCollage(srcs: string[], o: CollageOptions = {}): Promise<string> {
  const images = await loadAll(srcs)
  if (!images.length) throw new Error('没有可用图片')

  const cols = Math.max(1, Math.min(5, o.cols || 3))
  const rows = Math.ceil(images.length / cols)
  const cell = (W - MARGIN * 2 - GAP * (cols - 1)) / cols

  const headH = o.title ? 196 : 96
  const footH = o.watermark ? 132 : 64
  const gridH = rows * cell + (rows - 1) * GAP
  const H = headH + gridH + footH

  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = Math.round(H)
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('canvas unavailable')

  // 底色：品牌冷白，打印/转发都不刺眼
  ctx.fillStyle = '#F5F5F3'
  ctx.fillRect(0, 0, W, canvas.height)

  // 顶部标题
  const serif =
    '"Songti SC", "Source Han Serif SC", "Noto Serif CJK SC", "STSong", Georgia, serif'
  const sans =
    '"HarmonyOS Sans SC", "PingFang SC", "Source Han Sans SC", "Noto Sans CJK SC", system-ui, sans-serif'

  if (o.title) {
    ctx.textAlign = 'left'
    ctx.textBaseline = 'alphabetic'
    ctx.fillStyle = '#17181A'
    ctx.font = `600 44px ${sans}`
    ctx.fillText(o.title, MARGIN, 104)

    ctx.fillStyle = '#BB7326'
    ctx.fillRect(MARGIN, 126, 34, 3)

    if (o.subtitle) {
      ctx.fillStyle = '#8A8E96'
      ctx.font = `24px ${sans}`
      ctx.fillText(o.subtitle, MARGIN + 50, 136)
    }
  }

  // 图片网格
  let drawn = 0
  for (let i = 0; i < images.length; i++) {
    const r = Math.floor(i / cols)
    const c = i % cols
    const x = MARGIN + c * (cell + GAP)
    const y = headH + r * (cell + GAP)
    ctx.save()
    roundRect(ctx, x, y, cell, cell, RADIUS)
    ctx.clip()
    drawCover(ctx, images[i], x, y, cell, cell)
    ctx.restore()
    drawn++
  }
  // 最后一行不足时补一列留白，视觉上不突兀（不画占位，靠背景即可）

  // 页脚
  if (o.watermark) {
    const baseY = canvas.height - 52
    ctx.textAlign = 'left'
    ctx.fillStyle = '#BFC3C9'
    ctx.font = `22px ${serif}`
    ctx.fillText(o.signature || '拾光', MARGIN, baseY)

    ctx.textAlign = 'right'
    ctx.fillStyle = '#BFC3C9'
    ctx.font = `20px ${sans}`
    ctx.fillText(`共 ${drawn} 张 · 拾光 · 一天一页`, W - MARGIN, baseY)
  }

  return canvas.toDataURL('image/jpeg', 0.9)
}
