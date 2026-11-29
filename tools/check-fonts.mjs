/**
 * 字体合规检查（构建前自动跑）
 *
 * 为什么需要它：这个项目对外宣称「不内置任何字体文件」，靠的是系统字体栈。
 * 但如果哪天有人图省事，把一个 .ttf 丢进 public/、或者加一段 @font-face
 * 指向网上的字体，编译照样成功、界面照样好看 —— 只是那一刻起就变成
 * 「字体软件嵌入」了，商用字体这么用是要付费的（方正是按嵌入量报价的）。
 *
 * 所以把判断提前到构建期：一旦出现字体文件 / @font-face / 外链字体，直接构建失败，
 * 而不是等上架审核或收到律师函才发现。
 *
 * 允许的写法：
 *   font-family: 'HarmonyOS Sans SC', 'PingFang SC', system-ui, sans-serif;
 * 不允许的写法：
 *   @font-face { src: url('/fonts/x.woff2') }
 *   <link href="https://fonts.googleapis.com/css2?family=...">
 *   public/ 下存在 .ttf / .otf / .woff / .woff2 / .eot
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, extname } from 'node:path'

const root = process.cwd()

/** 字体文件后缀 —— 出现即违规 */
const FONT_EXT = new Set(['.ttf', '.otf', '.woff', '.woff2', '.eot', '.ttc'])

/** 只扫这些目录，跳过 node_modules / dist / harmony 构建产物 */
const SCAN_DIRS = ['src', 'public', 'index.html']
const SKIP_DIRS = new Set(['node_modules', 'dist', '.git', 'build', 'oh_modules', 'rawfile'])

/** 外链字体服务的特征串 —— 字体本身不打包，但依赖别人的 CDN 同样有可用性与授权问题 */
const REMOTE_FONT_HOSTS = [
  'fonts.googleapis.com',
  'fonts.gstatic.com',
  'use.typekit.net',
  'typekit',
  'fonts.font.im',
  'at.alicdn.com', // iconfont 的字体文件托管
  'lf1-cdn-tos.bytescm.com',
]

/** 源码里出现即违规的写法 */
const FORBIDDEN_PATTERNS = [
  { re: /@font-face\s*\{/i, why: '@font-face 会把字体文件嵌入应用（或从远端加载）' },
  { re: /url\(\s*['"]?[^)]*\.(?:ttf|otf|woff2?|eot)\b/i, why: 'CSS 里引用了字体文件' },
  { re: /font-family\s*:\s*['"]?\s*(?:方正|汉仪|造字工房|字魂|锐字|義启|华康|文泉驿微米)/, why: '出现了商业字库厂商的字体名' },
]

const problems = []
let checkedFiles = 0

function isTextFile(file) {
  const ext = extname(file).toLowerCase()
  return ['.css', '.scss', '.less', '.vue', '.ts', '.js', '.html', '.json', '.mjs', '.cjs'].includes(ext)
}

function scanFile(abs) {
  if (FONT_EXT.has(extname(abs).toLowerCase())) {
    problems.push({ file: abs, why: '这是字体文件本身，不能随应用分发' })
    return
  }
  if (!isTextFile(abs)) return

  let text
  try {
    text = readFileSync(abs, 'utf8')
  } catch {
    return
  }
  checkedFiles++

  for (const { re, why } of FORBIDDEN_PATTERNS) {
    if (re.test(text)) problems.push({ file: abs, why })
  }
  const lower = text.toLowerCase()
  for (const host of REMOTE_FONT_HOSTS) {
    if (lower.includes(host)) {
      // 只报「字体相关」的引用，避免把普通外链（本项目其实没有）一起算进来
      problems.push({ file: abs, why: `引用了外链字体服务 ${host}` })
      break
    }
  }
}

function walk(abs) {
  let st
  try {
    st = statSync(abs)
  } catch {
    return
  }
  if (st.isFile()) {
    scanFile(abs)
    return
  }
  if (!st.isDirectory()) return
  if (SKIP_DIRS.has(abs.split(/[\\/]/).pop())) return
  for (const name of readdirSync(abs)) walk(join(abs, name))
}

for (const target of SCAN_DIRS) walk(join(root, target))

if (problems.length) {
  console.error('\n✗ 字体合规检查未通过：\n')
  for (const p of problems) {
    console.error(`  ${relative(root, p.file)}\n    → ${p.why}`)
  }
  console.error(
    '\n本项目对外承诺「不内置任何字体文件」，靠系统字体栈渲染：\n' +
      "  font-family: 'HarmonyOS Sans SC', 'PingFang SC', system-ui, sans-serif;\n" +
      '商业字库（方正 / 汉仪 / 造字工房等）嵌入 App 需要按装机量购买授权。\n' +
      '如果确实要内置字体，只能选 SIL OFL 的思源黑体 / 思源宋体 / Noto CJK，\n' +
      '并在「开源许可」页补上对应声明。\n',
  )
  process.exit(1)
}

console.log(`✓ 字体合规：${checkedFiles} 个文本文件，无字体文件、无 @font-face、无外链字体`)
