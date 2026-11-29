/**
 * 氛围底图
 *
 * 不是「假照片」，而是明确的设计素材：纯渐变 + 一个几何元素，
 * 这里用内联 SVG 描述，构建前由 tools/gen-atmosphere.mjs 光栅化成 WebP，
 * 不带上任何版权素材。
 *
 * 用途：某天没拍照也想留一页时，挑一张做底图 —— 比起在日记里塞一张
 * 图库照片，抽象底图更诚实地表达了「今天没有照片」。
 */

export type Atmosphere = {
  id: string
  name: string
  /** 挑图时显示的代表色 */
  swatch: string
}

export const ATMOSPHERES: Atmosphere[] = [
  { id: 'dawn', name: '日出', swatch: '#E8A344' },
  { id: 'dusk', name: '暮色', swatch: '#8E5C4A' },
  { id: 'amber', name: '琥珀', swatch: '#B87333' },
  { id: 'mist', name: '晨雾', swatch: '#C9CFC9' },
  { id: 'moss', name: '苔', swatch: '#3E5A44' },
  { id: 'dune', name: '沙丘', swatch: '#D2B183' },
  { id: 'night', name: '夜', swatch: '#1A2437' },
  { id: 'bloom', name: '蔷薇', swatch: '#E2ADA6' },
  { id: 'ink', name: '墨', swatch: '#2A2C31' },
  { id: 'frost', name: '霜', swatch: '#DCE6EC' },
  { id: 'copper', name: '铜', swatch: '#8A5228' },
  { id: 'paper', name: '纸', swatch: '#EFE8D9' },
]

const W = 600
const H = 800

/** 生成一圈散点，用固定公式代替随机，保证每次渲染完全一致 */
function stars(n: number, seed: number): string {
  let out = ''
  for (let i = 0; i < n; i++) {
    const x = ((Math.sin(i * 12.9898 + seed) * 43758.5453) % 1 + 1) % 1
    const y = ((Math.sin(i * 78.233 + seed * 3.7) * 43758.5453) % 1 + 1) % 1
    const r = 0.7 + ((i * 7) % 5) * 0.42
    const o = 0.25 + ((i * 13) % 7) / 12
    out += `<circle cx="${(x * W).toFixed(1)}" cy="${(y * H * 0.72).toFixed(1)}" r="${r.toFixed(
      1,
    )}" fill="#fff" opacity="${o.toFixed(2)}"/>`
  }
  return out
}

const ART: Record<string, string> = {
  dawn: `
    <defs>
      <linearGradient id="sky" x1="0" y1="0" x2="0" y2="596" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stop-color="#2B3644"/>
        <stop offset="32%" stop-color="#4E3B2C"/>
        <stop offset="60%" stop-color="#8E6133"/>
        <stop offset="83%" stop-color="#C88C46"/>
        <stop offset="100%" stop-color="#EDB36C"/>
      </linearGradient>
      <radialGradient id="halo" cx="300" cy="596" r="252" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stop-color="#FFE9BC" stop-opacity="0.46"/>
        <stop offset="44%" stop-color="#F7C47C" stop-opacity="0.24"/>
        <stop offset="100%" stop-color="#EFA44C" stop-opacity="0"/>
      </radialGradient>
      <radialGradient id="disc" cx="300" cy="592" r="128" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stop-color="#FFF9E6"/>
        <stop offset="58%" stop-color="#FFE9BE"/>
        <stop offset="100%" stop-color="#FFD79A"/>
      </radialGradient>
      <linearGradient id="gnd" x1="0" y1="596" x2="0" y2="${H}" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stop-color="#9C6734"/>
        <stop offset="9%" stop-color="#5A381B"/>
        <stop offset="32%" stop-color="#2A1A0C"/>
        <stop offset="72%" stop-color="#171008"/>
        <stop offset="100%" stop-color="#120C07"/>
      </linearGradient>
      <radialGradient id="refl" cx="0.5" cy="0.5" r="0.5">
        <stop offset="0%" stop-color="#F2BE78" stop-opacity="0.3"/>
        <stop offset="58%" stop-color="#E5A55E" stop-opacity="0.12"/>
        <stop offset="100%" stop-color="#E5A55E" stop-opacity="0"/>
      </radialGradient>
      <linearGradient id="hl" x1="0" y1="0" x2="${W}" y2="0" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stop-color="#FFEBC8" stop-opacity="0"/>
        <stop offset="28%" stop-color="#FFEBC8" stop-opacity="0.5"/>
        <stop offset="72%" stop-color="#FFEBC8" stop-opacity="0.5"/>
        <stop offset="100%" stop-color="#FFEBC8" stop-opacity="0"/>
      </linearGradient>
    </defs>
    <rect width="${W}" height="${H}" fill="url(#sky)"/>
    <circle cx="300" cy="596" r="252" fill="url(#halo)"/>
    <circle cx="300" cy="592" r="128" fill="url(#disc)"/>
    <rect y="596" width="${W}" height="${H - 596}" fill="url(#gnd)"/>
    <ellipse cx="300" cy="686" rx="268" ry="90" fill="url(#refl)"/>
    <rect y="595.2" width="${W}" height="1.6" fill="url(#hl)"/>`,

  dusk: `
    <defs>
      <linearGradient id="g" x1="0" y1="0" x2="0" y2="${H}" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stop-color="#141B2B"/>
        <stop offset="34%" stop-color="#33304A"/>
        <stop offset="62%" stop-color="#6B4A55"/>
        <stop offset="86%" stop-color="#B0705A"/>
        <stop offset="100%" stop-color="#D98E62"/>
      </linearGradient>
      <linearGradient id="bd" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#F0B98A" stop-opacity="0"/>
        <stop offset="50%" stop-color="#F0B98A" stop-opacity="0.28"/>
        <stop offset="100%" stop-color="#F0B98A" stop-opacity="0"/>
      </linearGradient>
      <linearGradient id="gd" x1="0" y1="660" x2="0" y2="${H}" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stop-color="#7A4C40"/>
        <stop offset="14%" stop-color="#4A2E2D"/>
        <stop offset="46%" stop-color="#221721"/>
        <stop offset="100%" stop-color="#0F0B10"/>
      </linearGradient>
    </defs>
    <rect width="${W}" height="${H}" fill="url(#g)"/>
    <rect y="470" width="${W}" height="140" fill="url(#bd)"/>
    <rect y="660" width="${W}" height="${H - 660}" fill="url(#gd)"/>`,

  amber: `
    <defs>
      <linearGradient id="g" x1="0" y1="0" x2="${W}" y2="${H}" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stop-color="#2E1C10"/>
        <stop offset="46%" stop-color="#7A4A1E"/>
        <stop offset="100%" stop-color="#D89A4E"/>
      </linearGradient>
    </defs>
    <rect width="${W}" height="${H}" fill="url(#g)"/>
    <path d="M-40 690L640 190" stroke="#F6D9A0" stroke-width="1.6" opacity="0.42"/>
    <circle cx="466" cy="176" r="92" fill="none" stroke="#F6D9A0" stroke-width="1.8" opacity="0.5"/>`,

  mist: `
    <defs>
      <linearGradient id="g" x1="0" y1="0" x2="0" y2="${H}" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stop-color="#EFEEEB"/>
        <stop offset="46%" stop-color="#D9DAD4"/>
        <stop offset="78%" stop-color="#B8BEB7"/>
        <stop offset="100%" stop-color="#99A39D"/>
      </linearGradient>
    </defs>
    <rect width="${W}" height="${H}" fill="url(#g)"/>
    <rect y="292" width="${W}" height="72" fill="#fff" opacity="0.52"/>
    <rect y="428" width="${W}" height="46" fill="#fff" opacity="0.38"/>
    <rect y="546" width="${W}" height="28" fill="#fff" opacity="0.26"/>
    <rect y="640" width="${W}" height="16" fill="#fff" opacity="0.18"/>`,

  moss: `
    <defs>
      <radialGradient id="g" cx="34%" cy="24%" r="94%">
        <stop offset="0%" stop-color="#3C5643"/>
        <stop offset="58%" stop-color="#233328"/>
        <stop offset="100%" stop-color="#131D17"/>
      </radialGradient>
      <radialGradient id="gl" cx="0.5" cy="0.5" r="0.5">
        <stop offset="0%" stop-color="#6B9272" stop-opacity="0.4"/>
        <stop offset="62%" stop-color="#5C7F63" stop-opacity="0.16"/>
        <stop offset="100%" stop-color="#5C7F63" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <rect width="${W}" height="${H}" fill="url(#g)"/>
    <circle cx="376" cy="516" r="250" fill="url(#gl)"/>
    <circle cx="376" cy="516" r="128" fill="url(#gl)"/>`,

  dune: `
    <defs>
      <linearGradient id="g" x1="0" y1="0" x2="0" y2="${H}" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stop-color="#F0DEC0"/>
        <stop offset="58%" stop-color="#DABF94"/>
        <stop offset="100%" stop-color="#B8935F"/>
      </linearGradient>
    </defs>
    <rect width="${W}" height="${H}" fill="url(#g)"/>
    <circle cx="428" cy="238" r="60" fill="#FCF1DC" opacity="0.72"/>
    <path d="M-20 604Q300 460 620 604" fill="none" stroke="#A87F4A" stroke-width="2.2" opacity="0.6"/>
    <path d="M-20 676Q300 532 620 676" fill="none" stroke="#A87F4A" stroke-width="1.8" opacity="0.44"/>
    <path d="M-20 748Q300 604 620 748" fill="none" stroke="#A87F4A" stroke-width="1.4" opacity="0.3"/>`,

  night: `
    <defs>
      <linearGradient id="g" x1="0" y1="0" x2="0" y2="${H}" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stop-color="#080B12"/>
        <stop offset="56%" stop-color="#131C2C"/>
        <stop offset="100%" stop-color="#1F2B40"/>
      </linearGradient>
      <linearGradient id="gd" x1="0" y1="648" x2="0" y2="${H}" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stop-color="#1B2740"/>
        <stop offset="22%" stop-color="#121A29"/>
        <stop offset="60%" stop-color="#0A0E17"/>
        <stop offset="100%" stop-color="#06080D"/>
      </linearGradient>
    </defs>
    <rect width="${W}" height="${H}" fill="url(#g)"/>
    ${stars(46, 7)}
    <circle cx="440" cy="176" r="52" fill="none" stroke="#E8DCC0" stroke-width="1.4" opacity="0.5"/>
    <rect y="648" width="${W}" height="${H - 648}" fill="url(#gd)"/>`,

  bloom: `
    <defs>
      <linearGradient id="g" x1="0" y1="0" x2="0" y2="${H}" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stop-color="#FAEEE9"/>
        <stop offset="52%" stop-color="#F2D6D0"/>
        <stop offset="100%" stop-color="#E0B0AA"/>
      </linearGradient>
      <linearGradient id="gd" x1="0" y1="640" x2="0" y2="${H}" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stop-color="#E3B7B1" stop-opacity="0"/>
        <stop offset="100%" stop-color="#C67F79" stop-opacity="0.16"/>
      </linearGradient>
    </defs>
    <rect width="${W}" height="${H}" fill="url(#g)"/>
    <path d="M300 250a168 168 0 0 1 0 336z" fill="#CF8E88" opacity="0.4"/>
    <circle cx="300" cy="418" r="168" fill="none" stroke="#C67F79" stroke-width="1.2" opacity="0.3"/>
    <rect y="640" width="${W}" height="${H - 640}" fill="url(#gd)"/>`,

  ink: `
    <defs>
      <radialGradient id="g" cx="48%" cy="36%" r="76%">
        <stop offset="0%" stop-color="#191A1E"/>
        <stop offset="100%" stop-color="#0C0D0F"/>
      </radialGradient>
    </defs>
    <rect width="${W}" height="${H}" fill="url(#g)"/>
    <path d="M-70 706L666 128" stroke="#F5F3EE" stroke-width="26" opacity="0.05"/>
    <path d="M-70 706L666 128" stroke="#F5F3EE" stroke-width="7" opacity="0.32"/>
    <circle cx="300" cy="416" r="116" fill="none" stroke="#F5F3EE" stroke-width="1.2" opacity="0.18"/>
    <circle cx="300" cy="416" r="5" fill="#F5F3EE" opacity="0.48"/>`,

  frost: `
    <defs>
      <linearGradient id="g" x1="0" y1="0" x2="0" y2="${H}" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stop-color="#F5F8FA"/>
        <stop offset="100%" stop-color="#DCE6EC"/>
      </linearGradient>
    </defs>
    <rect width="${W}" height="${H}" fill="url(#g)"/>
    ${Array.from({ length: 7 }, (_, i) => `<rect x="${(i + 1) * 75}" y="0" width="1" height="${H}" fill="#8FA9B8" opacity="0.2"/>`).join('')}
    ${Array.from({ length: 9 }, (_, i) => `<rect x="0" y="${(i + 1) * 80}" width="${W}" height="1" fill="#8FA9B8" opacity="0.2"/>`).join('')}
    <circle cx="300" cy="400" r="150" fill="#FFFFFF" opacity="0.5"/>`,

  copper: `
    <defs>
      <radialGradient id="g" cx="42%" cy="30%" r="88%">
        <stop offset="0%" stop-color="#7A4C2A"/>
        <stop offset="58%" stop-color="#4E2F1B"/>
        <stop offset="100%" stop-color="#2A1A0F"/>
      </radialGradient>
    </defs>
    <rect width="${W}" height="${H}" fill="url(#g)"/>
    <circle cx="300" cy="400" r="192" fill="none" stroke="#C98A4E" stroke-width="30" opacity="0.4"/>
    <circle cx="300" cy="400" r="120" fill="#C98A4E" opacity="0.14"/>`,

  paper: `
    <rect width="${W}" height="${H}" fill="#F4EFE4"/>
    <rect x="66" y="90" width="468" height="620" fill="none" stroke="#B6A88C" stroke-width="1.3" opacity="0.55"/>
    <rect x="66" y="556" width="468" height="1.6" fill="#B6A88C" opacity="0.5"/>
    <circle cx="300" cy="298" r="52" fill="none" stroke="#8A6E3E" stroke-width="1.5" opacity="0.5"/>
    ${Array.from({ length: 6 }, (_, i) => `<rect x="120" y="${610 + i * 15}" width="${(i % 3 === 2 ? 240 : 360) - i * 12}" height="1.4" fill="#B6A88C" opacity="0.34"/>`).join('')}`,
}

/**
 * 完整 SVG 源码。由 tools/gen-atmosphere.mjs 在构建前写进 public/atmo/*.svg，
 * 所以运行时拿到的是一条普通文件路径，而不是 dataURL。
 */
export function atmosphereSVG(id: string): string {
  const body = ART[id] || ART.dawn
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${body}</svg>`
}

/**
 * 底图地址（相对路径，交给浏览器按当前文档解析）。
 *
 * 这条链路换过三代，都是被鸿蒙 ArkWeb 逼出来的：
 *
 *   1) 最早在运行时拼 `data:image/svg+xml,...`：桌面完全正常，ArkWeb 里整排裂图。
 *   2) 改成真实 .svg 文件：fetch 明明能拿到 200 + image/svg+xml + 完整字节，
 *      <img> 依然是裂图标 —— SVG 位图化这条路在 ArkWeb 上不可靠。
 *   3) 现在落到 WebP：位图解码是所有 WebView 都必须实现的路径，和相册照片
 *      走的 dataURL 位图同一条道；顺带 canvas 画分享长图时也能直接 drawImage，
 *      不再有 SVG 不能画进 canvas 的隐患。
 *
 * 文件由 tools/gen-atmosphere.mjs 在 dev / build 前光栅化生成，
 * 生成逻辑与这里的 ART 定义同源，视觉完全一致。
 */
export function atmosphereURL(id: string): string {
  return `atmo/${ART[id] ? id : 'dawn'}.webp`
}
