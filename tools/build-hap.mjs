#!/usr/bin/env node
/**
 * 命令行打鸿蒙包（不打开 DevEco Studio 也能出 HAP）
 *
 *   npm run harmony            // 去云构建前端 + 同步进鸿蒙工程
 *   npm run harmony:hap        // debug HAP
 *   npm run harmony:hap -- release
 *
 * 走 DevEco 自带的 hvigorw，而不是工程里的 hvigor-wrapper.js：
 * DevEco 26 起包装脚本已经移到 tools/hvigor/bin/hvigorw.js，
 * 旧路径在新版本上直接不存在。
 *
 * 找不到 DevEco 时手动指定安装目录：
 *   DEVECO_HOME="C:/Program Files/Huawei/DevEco Studio" npm run harmony:hap
 */
import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'

const root = process.cwd()
const project = path.join(root, 'harmony')
const mode = process.argv.includes('release') ? 'release' : 'debug'
const isWin = process.platform === 'win32'

const CANDIDATES = [
  process.env.DEVECO_HOME,
  'C:/Program Files/Huawei/DevEco Studio',
  'C:/Program Files/Huawei/DevEco Studio 6',
  '/Applications/DevEco-Studio.app/Contents',
  '/Applications/DevEco-Studio.app/Contents/Resources',
].filter(Boolean)

/** 新旧两种包装脚本都认，命令行工具（command-line-tools）装法也走同一套 */
function wrapperOf(home) {
  const rel = [
    'tools/hvigor/bin/hvigorw.js',
    'hvigor/bin/hvigorw.js',
    'tools/hvigor/hvigor/bin/hvigor.js',
  ]
  return rel.map((r) => path.join(home, r)).find((p) => fs.existsSync(p))
}

const home = CANDIDATES.find((p) => wrapperOf(p))
if (!home) {
  console.error('✗ 没找到 DevEco Studio / 鸿蒙命令行工具。')
  console.error('  请设置 DEVECO_HOME 指向安装目录后重试，例如：')
  console.error('  DEVECO_HOME="C:/Program Files/Huawei/DevEco Studio" npm run harmony:hap')
  process.exit(1)
}

const wrapper = wrapperOf(home)
const nodeBin = path.join(home, 'tools/node', isWin ? 'node.exe' : 'bin/node')
const javaHome = path.join(home, 'jbr')
const sdkHome = path.join(home, 'sdk')

const env = {
  ...process.env,
  // hvigor 要求 JDK 21+，DevEco 自带的 jbr 一定匹配，别用系统 JAVA_HOME
  JAVA_HOME: javaHome,
  DEVECO_SDK_HOME: sdkHome,
  PATH: [path.dirname(nodeBin), path.join(home, 'tools/ohpm/bin'), path.join(javaHome, 'bin'), process.env.PATH].join(
    path.delimiter,
  ),
  'npm_config_@ohos:registry': 'https://repo.harmonyos.com/npm/',
}

const args = [
  wrapper,
  '--mode',
  'module',
  '-p',
  'product=default',
  '-p',
  `buildMode=${mode}`,
  'assembleHap',
  '--no-daemon',
]

console.log(`→ ${path.basename(home)} · ${mode} · ${path.relative(home, wrapper)}`)

const child = spawn(fs.existsSync(nodeBin) ? nodeBin : 'node', args, {
  cwd: project,
  env,
  stdio: 'inherit',
})

child.on('exit', (code) => {
  if (code !== 0) {
    console.error('✗ hvigor 打包失败')
    process.exit(code ?? 1)
  }

  const out = path.join(project, 'entry/build/default/outputs/default')
  if (!fs.existsSync(out)) {
    console.error('✗ 没找到产物目录，hvigor 似乎没有输出 HAP')
    process.exit(1)
  }
  const hap = fs.readdirSync(out).find((f) => f.endsWith('.hap'))
  if (!hap) {
    console.error('✗ 产物目录里没有 .hap')
    process.exit(1)
  }

  const src = path.join(out, hap)
  const unsigned = hap.includes('unsigned')
  const version = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version
  const name = `shiguang-${version}-${unsigned ? 'unsigned' : mode}.hap`
  const dst = path.join(root, 'release', name)
  fs.mkdirSync(path.dirname(dst), { recursive: true })
  fs.copyFileSync(src, dst)

  const mb = (fs.statSync(dst).size / 1024 / 1024).toFixed(2)
  console.log(`\n✓ ${dst}  (${mb} MB)`)
  if (unsigned) {
    console.log('  未签名：装机或上架前需要在 DevEco Studio 里配置签名')
    console.log('  （File → Project Structure → Signing Configs，勾选自动签名）')
  }
})
