/**
 * 海报渲染：全部用 Canvas 原生绘制，输出高清 PNG。
 * 不使用任何第三方绘图库，也不包含任何外部图片素材。
 */

export type DayStyle = 'paper' | 'polaroid' | 'film' | 'cinema' | 'color'

export const DAY_STYLES: { key: DayStyle; label: string; desc: string }[] = [
  { key: 'paper', label: '纸白', desc: '冷白卡面 · 最耐看' },
  { key: 'polaroid', label: '白框', desc: '大留白相框 · 干净' },
  { key: 'film', label: '齿孔', desc: '黑底齿孔 · 颗粒感' },
  { key: 'cinema', label: '宽幕', desc: '2.35:1 · 字幕排版' },
  { key: 'color', label: '取色', desc: '用照片主色铺底' },
]

const SERIF = '"Songti SC","Source Han Serif SC","Noto Serif SC","STSong","SimSun",serif'
const SANS = '"PingFang SC","HarmonyOS Sans SC","Microsoft YaHei",sans-serif'
const MONO = '"Courier New",Courier,monospace'

export type DayOpts = {
  date: string
  weekday: string
  text: string
  photo: string
  photoCount: number
  mood?: string
  weather?: string
  location?: string
  nickname?: string
  watermark: boolean
  signature: string
  style: DayStyle
}

export async function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => resolve(img)
    img.onerror = reject
    img.src = src
  })
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.min(r, w / 2, h / 2)
  ctx.beginPath()
  ctx.moveTo(x + rr, y)
  ctx.arcTo(x + w, y, x + w, y + h, rr)
  ctx.arcTo(x + w, y + h, x, y + h, rr)
  ctx.arcTo(x, y + h, x, y, rr)
  ctx.arcTo(x, y, x + w, y, rr)
  ctx.closePath()
}

function drawCover(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  x: number,
  y: number,
  w: number,
  h: number,
  radius = 0,
) {
  const ir = img.width / img.height
  const br = w / h
  let sw = img.width
  let sh = img.height
  let sx = 0
  let sy = 0
  if (ir > br) {
    sw = img.height * br
    sx = (img.width - sw) / 2
  } else {
    sh = img.width / br
    sy = (img.height - sh) / 2
  }
  ctx.save()
  if (radius) {
    roundRect(ctx, x, y, w, h, radius)
    ctx.clip()
  }
  ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h)
  ctx.restore()
}

/** 换行绘制中文 */
function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxW: number,
  lineH: number,
  maxLines: number,
  align: CanvasTextAlign = 'left',
): number {
  ctx.textAlign = align
  const paras = text.split('\n')
  let line = 0
  let cy = y
  for (const para of paras) {
    if (line >= maxLines) break
    if (!para.trim()) {
      cy += lineH * 0.55
      continue
    }
    let buf = ''
    for (const ch of para) {
      const test = buf + ch
      if (ctx.measureText(test).width > maxW && buf) {
        ctx.fillText(buf, x, cy)
        buf = ch
        cy += lineH
        line++
        if (line >= maxLines) {
          buf = ''
          break
        }
      } else {
        buf = test
      }
    }
    if (buf && line < maxLines) {
      const isLast = line === maxLines - 1
      ctx.fillText(isLast && buf.length < para.length ? buf + '…' : buf, x, cy)
      cy += lineH
      line++
    }
  }
  return cy
}

function dominant(img: HTMLImageElement): string {
  const c = document.createElement('canvas')
  c.width = 24
  c.height = 24
  const g = c.getContext('2d')!
  g.drawImage(img, 0, 0, 24, 24)
  const d = g.getImageData(0, 0, 24, 24).data
  let r = 0
  let gg = 0
  let b = 0
  let n = 0
  for (let i = 0; i < d.length; i += 4) {
    // 过滤极亮/极暗
    const lum = (d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114)
    if (lum < 24 || lum > 246) continue
    r += d[i]
    gg += d[i + 1]
    b += d[i + 2]
    n++
  }
  if (!n) return '#BB7326'
  r = Math.round(r / n)
  gg = Math.round(gg / n)
  b = Math.round(b / n)
  // 压暗一点保证白字可读
  const k = 0.62
  return `rgb(${Math.round(r * k)},${Math.round(gg * k)},${Math.round(b * k)})`
}

function grain(ctx: CanvasRenderingContext2D, w: number, h: number, alpha = 0.05) {
  const c = document.createElement('canvas')
  c.width = 160
  c.height = 160
  const g = c.getContext('2d')!
  const d = g.createImageData(160, 160)
  for (let i = 0; i < d.data.length; i += 4) {
    const v = 128 + (Math.random() - 0.5) * 255
    d.data[i] = d.data[i + 1] = d.data[i + 2] = v
    d.data[i + 3] = 255
  }
  g.putImageData(d, 0, 0)
  ctx.save()
  ctx.globalAlpha = alpha
  ctx.globalCompositeOperation = 'overlay'
  for (let y = 0; y < h; y += 160) for (let x = 0; x < w; x += 160) ctx.drawImage(c, x, y)
  ctx.restore()
}

/* =========================================================
   单日海报
   ========================================================= */

export async function renderDayPoster(o: DayOpts): Promise<HTMLCanvasElement> {
  const W = 1080
  const H = 1440
  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  const ctx = canvas.getContext('2d')!
  const img = await loadImage(o.photo)

  const [y, m, d] = o.date.split('-')

  if (o.style === 'paper') {
    ctx.fillStyle = '#F5F5F3'
    ctx.fillRect(0, 0, W, H)
    grain(ctx, W, H, 0.045)

    // 顶部品牌与日期
    ctx.fillStyle = '#BB7326'
    ctx.font = `22px ${SERIF}`
    ctx.textAlign = 'left'
    ctx.fillText('拾 光', 96, 108)
    ctx.fillStyle = '#8A8E96'
    ctx.font = `20px ${SERIF}`
    ctx.textAlign = 'right'
    ctx.fillText(`${y} . ${m} . ${d}`, W - 96, 108)

    ctx.strokeStyle = 'rgba(35,33,28,0.14)'
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.moveTo(96, 132)
    ctx.lineTo(W - 96, 132)
    ctx.stroke()

    const px = 96
    const py = 168
    const pw = W - 192
    const ph = 740
    ctx.save()
    ctx.shadowColor = 'rgba(60,50,30,0.18)'
    ctx.shadowBlur = 40
    ctx.shadowOffsetY = 14
    ctx.fillStyle = '#fff'
    ctx.fillRect(px, py, pw, ph)
    ctx.restore()
    drawCover(ctx, img, px, py, pw, ph)

    // 大日期
    ctx.fillStyle = '#17181A'
    ctx.font = `600 96px ${SERIF}`
    ctx.textAlign = 'left'
    const dayStr = String(Number(d))
    ctx.fillText(dayStr, 96, 1046)
    const dayW = ctx.measureText(dayStr).width
    ctx.font = `22px ${SERIF}`
    ctx.fillStyle = '#8A8E96'
    ctx.fillText(`${o.weekday} · ${Number(m)} 月`, 96 + dayW + 22, 1040)

    // 正文
    ctx.fillStyle = '#22252A'
    ctx.font = `30px ${SERIF}`
    wrapText(ctx, o.text || '这一天，只想安静地看一看。', 96, 1108, W - 192, 52, 3)

    // 元信息 + 水印
    const meta = [o.mood, o.weather, o.location].filter(Boolean).join('   ·   ')
    if (meta) {
      ctx.fillStyle = '#8A8E96'
      ctx.font = `21px ${SANS}`
      ctx.textAlign = 'left'
      ctx.fillText(meta, 96, 1290)
    }
    if (o.watermark) {
      ctx.textAlign = 'right'
      ctx.fillStyle = '#BFC3C9'
      ctx.font = `19px ${SERIF}`
      ctx.fillText(o.signature || `${o.nickname || '拾光'} · 拾光`, W - 96, H - 58)
    }
  }

  if (o.style === 'polaroid') {
    ctx.fillStyle = '#E4E4E1'
    ctx.fillRect(0, 0, W, H)
    grain(ctx, W, H, 0.05)

    const cw = 840
    const chh = 1040
    const cx = (W - cw) / 2
    const cy = 150
    ctx.save()
    ctx.translate(cx + cw / 2, cy + chh / 2)
    ctx.rotate(-0.018)
    ctx.translate(-cw / 2, -chh / 2)
    ctx.shadowColor = 'rgba(50,42,28,0.28)'
    ctx.shadowBlur = 50
    ctx.shadowOffsetY = 18
    ctx.fillStyle = '#FFFFFF'
    ctx.fillRect(0, 0, cw, chh)
    ctx.restore()

    ctx.save()
    ctx.translate(cx + cw / 2, cy + chh / 2)
    ctx.rotate(-0.018)
    ctx.translate(-cw / 2, -chh / 2)
    drawCover(ctx, img, 44, 44, cw - 88, 720)
    ctx.fillStyle = '#8A8E96'
    ctx.font = `30px ${SERIF}`
    ctx.textAlign = 'left'
    wrapText(ctx, o.text || '把这一刻留在这里。', 58, 810, cw - 116, 44, 4)
    ctx.restore()

    ctx.fillStyle = '#55585F'
    ctx.font = `20px ${SERIF}`
    ctx.textAlign = 'center'
    ctx.fillText(`${y} / ${m} / ${d}　${o.weekday}`, W / 2, H - 120)
    if (o.watermark) {
      ctx.fillStyle = 'rgba(107,99,84,0.55)'
      ctx.font = `18px ${SERIF}`
      ctx.fillText(o.signature || `${o.nickname || '拾光'} · 拾光`, W / 2, H - 78)
    }
  }

  if (o.style === 'film') {
    ctx.fillStyle = '#141410'
    ctx.fillRect(0, 0, W, H)
    grain(ctx, W, H, 0.07)
    // 片孔
    const holeY0 = 120
    const holeH = 1180
    const holeW = 26
    const holeGap = 22
    ctx.fillStyle = '#0A0A08'
    for (let side = 0; side < 2; side++) {
      const hx = side === 0 ? 34 : W - 34 - holeW
      for (let yy = holeY0; yy < holeY0 + holeH; yy += holeW + holeGap) {
        roundRect(ctx, hx, yy, holeW, holeW * 0.82, 5)
        ctx.fill()
      }
    }
    drawCover(ctx, img, 88, 120, W - 176, 900)
    // 底部橙字
    ctx.fillStyle = '#E6A957'
    ctx.font = `20px ${MONO}`
    ctx.textAlign = 'left'
    ctx.fillText(`${y}-${m}-${d}  ${o.weekday}`, 88, 1082)
    ctx.fillStyle = '#E8E2D2'
    ctx.font = `28px ${SERIF}`
    wrapText(ctx, o.text || '', 88, 1136, W - 176, 46, 3)
    ctx.fillStyle = '#E6A957'
    ctx.font = `18px ${MONO}`
    ctx.textAlign = 'right'
    ctx.fillText('SHIGUANG 400', W - 88, 1380)
    if (o.watermark) {
      ctx.fillStyle = 'rgba(228,97,63,0.6)'
      ctx.textAlign = 'left'
      ctx.fillText(o.signature || 'shot on SHIGUANG', 88, 1380)
    }
  }

  if (o.style === 'cinema') {
    ctx.fillStyle = '#0B0B0B'
    ctx.fillRect(0, 0, W, H)
    const ph = 660
    const py = 300
    drawCover(ctx, img, 0, py, W, ph)
    // 上下黑边
    ctx.fillStyle = '#000'
    ctx.fillRect(0, 0, W, py)
    ctx.fillRect(0, py + ph, W, H - py - ph)
    // 字幕
    ctx.fillStyle = 'rgba(255,255,255,0.94)'
    ctx.font = `30px ${SERIF}`
    wrapText(ctx, o.text || '', W / 2, py + ph + 130, W - 240, 52, 5, 'center')
    ctx.fillStyle = 'rgba(255,255,255,0.34)'
    ctx.font = `19px ${MONO}`
    ctx.textAlign = 'center'
    ctx.fillText(`${y} ${m} ${d}   ${o.weekday}`, W / 2, py + ph + 60)
    if (o.watermark) {
      ctx.fillStyle = 'rgba(255,255,255,0.26)'
      ctx.font = `16px ${SERIF}`
      ctx.fillText(o.signature || `${o.nickname || '拾光'} · 拾光`, W / 2, H - 48)
    }
  }

  if (o.style === 'color') {
    const bg = dominant(img)
    ctx.fillStyle = bg
    ctx.fillRect(0, 0, W, H)
    grain(ctx, W, H, 0.06)
    const pw = W - 240
    const ph = pw * 1.18
    const px = 120
    const py = 200
    ctx.save()
    ctx.shadowColor = 'rgba(0,0,0,0.32)'
    ctx.shadowBlur = 60
    ctx.shadowOffsetY = 20
    ctx.fillStyle = '#fff'
    ctx.fillRect(px, py, pw, ph)
    ctx.restore()
    drawCover(ctx, img, px, py, pw, ph)
    ctx.fillStyle = 'rgba(255,255,255,0.95)'
    ctx.font = `20px ${SERIF}`
    ctx.textAlign = 'center'
    ctx.fillText(`${y} . ${m} . ${d}`, W / 2, 156)
    ctx.font = `28px ${SERIF}`
    wrapText(ctx, o.text || '', W / 2, py + ph + 84, W - 260, 48, 3, 'center')
    if (o.watermark) {
      ctx.fillStyle = 'rgba(255,255,255,0.5)'
      ctx.font = `18px ${SERIF}`
      ctx.fillText(o.signature || `${o.nickname || '拾光'} · 拾光`, W / 2, H - 62)
    }
  }

  return canvas
}

/* =========================================================
   一周长图
   ========================================================= */

export type WeekOpts = {
  days: {
    date: string
    weekday: string
    photo: string
    text: string
    has: boolean
  }[]
  weekLabel: string
  nickname: string
  watermark: boolean
  signature: string
}

export async function renderWeekPoster(o: WeekOpts): Promise<HTMLCanvasElement> {
  const W = 900
  const pad = 56
  const headH = 300
  const rowH = 330
  const footH = 180
  const H = headH + o.days.length * rowH + footH
  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  const ctx = canvas.getContext('2d')!

  ctx.fillStyle = '#F5F5F3'
  ctx.fillRect(0, 0, W, H)
  grain(ctx, W, H, 0.04)

  // 头部
  ctx.fillStyle = '#17181A'
  ctx.font = `600 54px ${SERIF}`
  ctx.textAlign = 'left'
  ctx.fillText('WEEKLY', pad, 120)
  ctx.font = `22px ${SERIF}`
  ctx.fillStyle = '#BB7326'
  ctx.fillText('一 周 日 常', pad + 4, 162)
  ctx.textAlign = 'right'
  ctx.fillStyle = '#8A8E96'
  ctx.font = `20px ${SERIF}`
  ctx.fillText(o.weekLabel, W - pad, 118)
  ctx.font = `17px ${SERIF}`
  ctx.fillStyle = '#B0AA9B'
  ctx.fillText(`${o.nickname} · 拾光`, W - pad, 152)
  ctx.strokeStyle = 'rgba(35,33,28,0.14)'
  ctx.beginPath()
  ctx.moveTo(pad, 200)
  ctx.lineTo(W - pad, 200)
  ctx.stroke()

  let y = headH
  for (const d of o.days) {
    const thumbW = 260
    const thumbH = 250
    ctx.fillStyle = '#C9C2AF'
    ctx.font = `15px ${SERIF}`
    ctx.textAlign = 'left'
    ctx.fillText(d.weekday, pad, y + 18)

    ctx.fillStyle = '#17181A'
    ctx.font = `44px ${SERIF}`
    ctx.fillText(String(Number(d.date.slice(-2))), pad, y + 68)

    if (d.has) {
      const img = await loadImage(d.photo)
      drawCover(ctx, img, pad, y + 88, thumbW, thumbH)
      ctx.fillStyle = '#22252A'
      ctx.font = `23px ${SERIF}`
      wrapText(ctx, d.text, pad + thumbW + 34, y + 118, W - pad * 2 - thumbW - 34, 38, 5)
    } else {
      ctx.strokeStyle = '#DDD6C4'
      ctx.setLineDash([5, 6])
      ctx.strokeRect(pad + 0.5, y + 88.5, thumbW, thumbH)
      ctx.setLineDash([])
      ctx.fillStyle = '#BDB7A7'
      ctx.font = `20px ${SERIF}`
      ctx.fillText('这一天没有记录', pad + 34, y + 218)
    }

    ctx.strokeStyle = 'rgba(35,33,28,0.08)'
    ctx.beginPath()
    ctx.moveTo(pad, y + rowH - 26)
    ctx.lineTo(W - pad, y + rowH - 26)
    ctx.stroke()
    y += rowH
  }

  ctx.textAlign = 'center'
  ctx.fillStyle = '#A8A292'
  ctx.font = `20px ${SERIF}`
  ctx.fillText('平淡的日子里总有动人的风景', W / 2, H - 96)
  if (o.watermark) {
    ctx.fillStyle = '#C4BDAB'
    ctx.font = `17px ${SERIF}`
    ctx.fillText(o.signature || `${o.nickname} · 拾光`, W / 2, H - 54)
  }

  return canvas
}
