/**
 * 把 src/lib/atmosphere.ts 里的 12 张氛围底图光栅化成 public/atmo/*.webp。
 *
 * 为什么要光栅化、而且要位图：
 *
 *   1) 最早在运行时拼 `data:image/svg+xml`，桌面浏览器正常，但鸿蒙 ArkWeb 里
 *      整排 <img> 全裂 —— SVG 类型的 data URI 不可靠。
 *   2) 改成真实 .svg 文件后，fetch 能拿到 200 + 正确的 image/svg+xml + 完整字节，
 *      但 <img> 依然是裂图标，说明 ArkWeb 把 SVG 位图化这条路本身不稳。
 *   3) 位图解码是所有 WebView 都必然实现的路径（相册照片一直是 dataURL 位图，
 *      从没出过问题），canvas 画分享长图时也能直接 drawImage。
 *
 * 光栅化借本机 Chrome：页面里把 SVG 画进 canvas，再 toDataURL 编码成 WebP，
 * 用 --dump-dom 把 data URL 读回来。不依赖任何 npm 包。
 *
 * 为什么是 WebP 而不是 PNG：这些图是整片平滑渐变，PNG 会把 Chrome 的渐变抖动
 * 逐像素存下来，12 张要 1 MB；WebP 有损压同样的视觉只要三分之一。
 *
 * 产物是构建输入的一部分，请连同 public/atmo/*.webp 一起入库。
 */
import {
  mkdirSync,
  writeFileSync,
  existsSync,
  statSync,
  unlinkSync,
  readdirSync,
} from 'node:fs'
import { execFileSync } from 'node:child_process'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { dirname, join } from 'node:path'
import { tmpdir } from 'node:os'
import { ATMOSPHERES, atmosphereSVG } from '../src/lib/atmosphere.ts'

const W = 600
const H = 800
const QUALITY = 0.9

const here = dirname(fileURLToPath(import.meta.url))
const outDir = join(here, '..', 'public', 'atmo')
mkdirSync(outDir, { recursive: true })

/** 逐个探测常见安装位置，也允许用 CHROME_PATH 指定 */
function findChrome() {
  const cands = [
    process.env.CHROME_PATH,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
  ]
  for (const p of cands) {
    if (p && existsSync(p)) return p
  }
  return ''
}

const chrome = findChrome()

// 源文件和本脚本都没动过、产物也齐，就别每次 dev / build 都拉起 12 次 Chrome
const srcFile = join(here, '..', 'src', 'lib', 'atmosphere.ts')
const stamp = Math.max(statSync(srcFile).mtimeMs, statSync(fileURLToPath(import.meta.url)).mtimeMs)
const stale = ATMOSPHERES.filter((a) => {
  const f = join(outDir, `${a.id}.webp`)
  return !existsSync(f) || statSync(f).mtimeMs < stamp
})
if (stale.length === 0) {
  console.log('✓ 底图已是最新，跳过光栅化')
  process.exit(0)
}

if (!chrome) {
  const missing = ATMOSPHERES.filter((a) => !existsSync(join(outDir, `${a.id}.webp`)))
  if (missing.length === 0) {
    console.log('! 没找到 Chrome，沿用已存在的底图（如需重绘请设置 CHROME_PATH）')
    process.exit(0)
  }
  console.error('✗ 没找到 Chrome，且 public/atmo 下缺少：' + missing.map((a) => a.id).join(', '))
  console.error('  设置 CHROME_PATH 指向 chrome/edge 可执行文件后重试')
  process.exit(1)
}

// 清掉早期版本留下的 .svg / .png，避免 dist 里同时存在两套
for (const f of readdirSync(outDir)) {
  if (f.endsWith('.svg') || f.endsWith('.png')) {
    try {
      unlinkSync(join(outDir, f))
    } catch {
      /* 被占用就留着，不影响构建 */
    }
  }
}

const work = join(tmpdir(), 'shiguang-atmo')
mkdirSync(work, { recursive: true })

let total = 0
let fallback = ''

for (const a of ATMOSPHERES) {
  const page = join(work, `${a.id}.html`)
  writeFileSync(
    page,
    `<!doctype html><meta charset="utf-8"><style>html,body{margin:0;background:#000}</style>
${atmosphereSVG(a.id)}
<script>
(async () => {
  const svg = document.querySelector('svg')
  // 直接序列化当前 SVG 节点，保证光栅化的就是源文件里那份定义
  const blob = new Blob([new XMLSerializer().serializeToString(svg)], { type: 'image/svg+xml' })
  const img = new Image()
  img.width = ${W}
  img.height = ${H}
  await new Promise((ok, no) => {
    img.onload = ok
    img.onerror = () => no(new Error('svg decode failed'))
    img.src = URL.createObjectURL(blob)
  })
  const c = document.createElement('canvas')
  c.width = ${W}
  c.height = ${H}
  const g = c.getContext('2d')
  g.drawImage(img, 0, 0, ${W}, ${H})
  let url = c.toDataURL('image/webp', ${QUALITY})
  if (url.indexOf('data:image/webp') !== 0) url = c.toDataURL('image/png')
  document.body.textContent = url
})()
</script>`,
    'utf8',
  )

  const dom = execFileSync(chrome, [
    '--headless=new',
    '--disable-gpu',
    '--hide-scrollbars',
    `--window-size=${W},${H}`,
    '--virtual-time-budget=4000',
    '--dump-dom',
    pathToFileURL(page).href,
  ]).toString()

  const hit = /data:image\/(webp|png);base64,([A-Za-z0-9+/=]+)/.exec(dom)
  if (!hit) {
    console.error(`✗ ${a.id} 没拿到光栅化结果（Chrome 输出里没有 data URL）`)
    process.exit(1)
  }
  if (hit[1] !== 'webp') fallback = hit[1]

  const file = join(outDir, `${a.id}.webp`)
  writeFileSync(file, Buffer.from(hit[2], 'base64'))
  total += statSync(file).size
}

if (fallback) {
  console.error(`✗ 这台 Chrome 不支持编码 webp，落回了 ${fallback}，但文件名仍是 .webp，请改用支持 webp 的 Chrome`)
  process.exit(1)
}

console.log(
  `✓ 已生成 ${ATMOSPHERES.length} 张底图 WebP → public/atmo（合计 ${(total / 1024).toFixed(1)} KB）`,
)
