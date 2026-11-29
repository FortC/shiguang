#!/usr/bin/env node
/**
 * 清空构建产物目录（默认 dist）。
 *
 *   node tools/clean-dist.mjs          // 清 dist
 *   node tools/clean-dist.mjs release-tmp
 *
 * 为什么不让 vite 自己 emptyOutDir：Windows 上 dist 被预览服务/杀软占用时，
 * vite 的整目录删除会直接抛 EBUSY/EPERM，构建断在第一步。这里逐个文件删，
 * 单个失败不影响其余，最后尽力删空目录。
 */
import fs from 'node:fs'
import path from 'node:path'

const target = path.resolve(process.argv[2] ?? 'dist')

function clear(dir) {
  let entries
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true })
  } catch {
    return
  }
  for (const e of entries) {
    const p = path.join(dir, e.name)
    if (e.isDirectory()) clear(p)
    else {
      try {
        fs.unlinkSync(p)
      } catch {
        /* 被占用就留着，构建会覆盖同名文件 */
      }
    }
  }
  try {
    fs.rmdirSync(dir)
  } catch {
    /* 非空或不存在都无所谓 */
  }
}

clear(target)
console.log(`✓ 已清空 ${path.relative(process.cwd(), target) || '.'}`)
