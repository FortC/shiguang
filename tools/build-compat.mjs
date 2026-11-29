/**
 * 打「兼容版」APK：用 2.1.x 的旧密钥签名，供装过 ≤2.1.6 的用户原地升级。
 *
 * 正式版在 v2.2.0 换过密钥（rishi → shiguang），签名不一致的包装不到旧安装上，
 * 而卸载重装会清空 IndexedDB 里的全部记录 —— 这批用户只能靠兼容版过渡。
 * 两个包功能完全一样、包名也相同，所以同一台设备只能装其中一个。
 */
import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const keystore = path.join(root, 'android', 'app', 'legacy-release.jks')

if (!existsSync(keystore)) {
  console.error('✗ 缺少旧密钥库：android/app/legacy-release.jks')
  console.error('  它和 2.1.6 用的是同一把钥匙，丢了这批老用户就再也收不到更新了。')
  process.exit(1)
}

const isWin = process.platform === 'win32'
const cmd = isWin ? 'cmd.exe' : './gradlew'
const args = isWin
  ? ['/c', 'gradlew.bat', 'assembleRelease', '--console=plain']
  : ['assembleRelease', '--console=plain']

const r = spawnSync(cmd, args, {
  cwd: path.join(root, 'android'),
  stdio: 'inherit',
  env: {
    ...process.env,
    SHIGUANG_KEYSTORE_PATH: keystore,
    SHIGUANG_KEY_ALIAS: 'rishi',
    SHIGUANG_KEYSTORE_PASSWORD: 'rishi2026',
    SHIGUANG_KEY_PASSWORD: 'rishi2026',
  },
})

if (r.status !== 0) {
  console.error('✗ gradle 打包失败（确认 JAVA_HOME 指向 JDK 21）')
  process.exit(r.status ?? 1)
}

const apk = path.join(root, 'android', 'app', 'build', 'outputs', 'apk', 'release', 'app-release.apk')
const version = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')).version
const out = path.join(root, 'release', `shiguang-${version}-compat.apk`)
copyFileSync(apk, out)

const mb = (statSync(out).size / 1024 / 1024).toFixed(1)
console.log(`\n✓ ${out}  (${mb} MB，旧密钥签名，可覆盖 2.1.6 及更早版本)`)
