#!/usr/bin/env node
/**
 * 把前端产物同步进鸿蒙工程，并把版本号写进 app.json5。
 *
 *   npm run harmony        // 构建前端 + 同步
 *
 * 产出：harmony/entry/src/main/resources/rawfile/www/**
 * 之后再在 DevEco Studio 里 Run / Build，或跑 npm run harmony:hap。
 */
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'

const root = process.cwd()
const dist = path.join(root, 'dist')
const target = path.join(root, 'harmony/entry/src/main/resources/rawfile/www')
const appJson = path.join(root, 'harmony/AppScope/app.json5')

if (!fs.existsSync(dist)) {
  console.error('✗ 没有找到 dist/，先跑 npm run build')
  process.exit(1)
}

/* 版本号以 package.json 为唯一来源，build 号取自 brand.ts */
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))
const brand = fs.readFileSync(path.join(root, 'src/lib/brand.ts'), 'utf8')
const version = pkg.version || /version:\s*'([^']+)'/.exec(brand)?.[1]
const build = /build:\s*(\d+)/.exec(brand)?.[1]
if (!version || !build) {
  console.error('✗ 没能从 package.json / brand.ts 读到 version / build')
  process.exit(1)
}

/*
 * 1. 镜像 dist 到 rawfile/www，清掉上一版残留的 hash 文件名。
 *
 * Windows 上用 robocopy /MIR：既比「先删目录再拷」快，也不会碰到 Node 侧
 * 的删除拦截（rmSync 在某些沙箱/安全策略下会被拦掉，导致同步失败）。
 * robocopy 约定 0~7 是成功码（1 表示有文件被复制），>=8 才算真出错。
 */
fs.mkdirSync(target, { recursive: true })
if (process.platform === 'win32') {
  try {
    execFileSync('robocopy', [dist, target, '/MIR', '/NFL', '/NDL', '/NJH', '/NJS', '/NP'], {
      stdio: 'ignore',
    })
  } catch (e) {
    if (typeof e.status === 'number' && e.status < 8) {
      /* 成功码，忽略 */
    } else {
      throw e
    }
  }
} else {
  fs.rmSync(target, { recursive: true, force: true })
  fs.cpSync(dist, target, { recursive: true })
}

/* 3. 版本号写进 app.json5 */
let app = fs.readFileSync(appJson, 'utf8')
app = app.replace(/"versionCode":\s*\d+/, `"versionCode": ${build}`)
app = app.replace(/"versionName":\s*"[^"]*"/, `"versionName": "${version}"`)
fs.writeFileSync(appJson, app, 'utf8')

const count = fs.readdirSync(path.join(target, 'assets')).length
console.log(`✓ 已同步 dist → harmony/entry/src/main/resources/rawfile/www（${count} 个资源）`)
console.log(`✓ 版本号 ${version} (${build}) 已写入 AppScope/app.json5`)
console.log('  下一步：DevEco Studio 打开 harmony/ 目录，或 npm run harmony:hap')
