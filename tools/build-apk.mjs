/**
 * 打正式版 APK：跨平台调用 gradle wrapper，并把产物复制到 release/shiguang-<版本>.apk。
 *
 * 为什么不用 `cd android && gradlew.bat assembleRelease`：
 * 那条 npm 脚本只在 Windows 上成立（Linux / macOS 没有 gradlew.bat），
 * 而且失败时报的是「command not found」，看不出真正原因。
 *
 * 编译目标是 Java 21（build.gradle 的 sourceCompatibility），
 * JDK 低于 21 时 gradle 会甩一句 "invalid source release: 21"，这里提前拦下来并说清楚。
 */
import { spawnSync } from 'node:child_process'
import { copyFileSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const androidDir = path.join(root, 'android')
const isWin = process.platform === 'win32'

function javaMajorVersion(): number | null {
  const javaHome = process.env.JAVA_HOME
  const javaBin = javaHome ? path.join(javaHome, 'bin', isWin ? 'java.exe' : 'java') : 'java'
  const r = spawnSync(javaBin, ['-version'], { encoding: 'utf8' })
  const text = `${r.stdout || ''}${r.stderr || ''}`
  const m = text.match(/version "(\d+)/)
  return m ? Number.parseInt(m[1], 10) : null
}

const major = javaMajorVersion()
if (major !== null && major < 21) {
  console.error(`✗ 当前 JDK 是 ${major}，但编译目标是 Java 21`)
  console.error('  请把 JAVA_HOME 指向 JDK 21+，例如：')
  console.error('    JAVA_HOME="C:/Users/<你>/.jdks/jdk-21" npm run android:apk')
  process.exit(1)
}

const cmd = isWin ? 'cmd.exe' : './gradlew'
const args = isWin
  ? ['/c', 'gradlew.bat', 'assembleRelease', '--console=plain']
  : ['assembleRelease', '--console=plain']

const r = spawnSync(cmd, args, { cwd: androidDir, stdio: 'inherit', env: process.env })
if (r.status !== 0) {
  console.error('✗ gradle 打包失败')
  process.exit(r.status ?? 1)
}

const apk = path.join(androidDir, 'app', 'build', 'outputs', 'apk', 'release', 'app-release.apk')
const version = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')).version
const out = path.join(root, 'release', `shiguang-${version}.apk`)
copyFileSync(apk, out)

const mb = (statSync(out).size / 1024 / 1024).toFixed(1)
console.log(`\n✓ ${out}  (${mb} MB)`)
