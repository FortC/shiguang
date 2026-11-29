#!/usr/bin/env node
/**
 * 命令行打鸿蒙包（不打开 DevEco Studio 也能出 HAP）
 *
 *   npm run harmony:hap            // debug HAP
 *   npm run harmony:hap -- release // release HAP
 *
 * 会自动找 DevEco Studio 的 node / JDK / SDK；找不到就提示你手动指定：
 *   DEVECO_HOME="C:/Program Files/Huawei/DevEco Studio" npm run harmony:hap
 */
import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'

const root = process.cwd()
const project = path.join(root, 'harmony')
const mode = process.argv.includes('release') ? 'release' : 'debug'

const CANDIDATES = [
  process.env.DEVECO_HOME,
  'C:/Program Files/Huawei/DevEco Studio',
  'C:/Program Files/Huawei/DevEco Studio 6',
  '/Applications/DevEco-Studio.app/Contents',
].filter(Boolean)

const home = CANDIDATES.find((p) => fs.existsSync(path.join(p, 'tools/hvigor/hvigor/bin/hvigor.js')))
if (!home) {
  console.error('✗ 没找到 DevEco Studio。请设置 DEVECO_HOME 指向安装目录后重试。')
  process.exit(1)
}

const nodeBin = path.join(home, 'tools/node', process.platform === 'win32' ? 'node.exe' : 'bin/node')
const javaHome = path.join(home, 'jbr')
const sdkHome = path.join(home, 'sdk')

const env = {
  ...process.env,
  JAVA_HOME: javaHome,
  DEVECO_SDK_HOME: sdkHome,
  PATH: [
    path.dirname(nodeBin),
    process.platform === 'win32' ? path.join(javaHome, 'bin') : path.join(javaHome, 'bin'),
    process.env.PATH,
  ].join(path.delimiter),
  'npm_config_@ohos:registry': 'https://repo.harmonyos.com/npm/',
}

const args = [
  path.join('hvigor', 'hvigor-wrapper.js'),
  '--mode',
  'module',
  '-p',
  'product=default',
  '-p',
  `buildMode=${mode}`,
  'assembleHap',
  '--no-daemon',
]

console.log(`→ ${path.basename(home)} · ${mode} · ${path.basename(nodeBin)}`)

const child = spawn(fs.existsSync(nodeBin) ? nodeBin : 'node', args, {
  cwd: project,
  env,
  stdio: 'inherit',
})

child.on('exit', (code) => {
  if (code !== 0) {
    process.exit(code ?? 1)
  }
  const out = path.join(project, 'entry/build/default/outputs/default')
  if (fs.existsSync(out)) {
    const hap = fs.readdirSync(out).find((f) => f.endsWith('.hap'))
    if (hap) {
      const size = (fs.statSync(path.join(out, hap)).size / 1024 / 1024).toFixed(2)
      console.log(`\n✓ ${path.join(out, hap)}  (${size} MB)`)
      if (hap.includes('unsigned')) {
        console.log('  未签名：装机或上架前需要在 DevEco Studio 里配置签名（File → Project Structure → Signing Configs）')
      }
    }
  }
})
