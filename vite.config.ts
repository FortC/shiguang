import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { fileURLToPath, URL } from 'node:url'

/**
 * 去云构建：`vite build --mode harmony`（或 SHIGUANG_NO_CLOUD=1）时，
 * 把 @/lib/cloud 换成空实现。
 *
 * 用别名而不是让每个页面自己判断：现有 import 一个字都不用改，
 * 而真正的 cloud.ts（含上传 / 下载 / 鉴权逻辑）不会进产物。
 * 别名必须排在通用 '@' 之前 —— 字符串别名按前缀匹配，写反了会被 '@' 抢先吃掉。
 *
 * 走 mode 而不是只认环境变量：npm 脚本在 Windows 上跑在 cmd.exe 里，
 * `SHIGUANG_NO_CLOUD=1 vite build` 这种前缀写法在 cmd 下不生效。
 */
export default defineConfig(({ mode }) => {
  const noCloud = mode === 'harmony' || process.env.SHIGUANG_NO_CLOUD === '1'

  return {
    base: './',
    plugins: [vue()],
    define: {
      // 文本替换成字面量，rollup 才能把 !__NO_CLOUD__ 折叠成常量并摇掉死分支
      __NO_CLOUD__: JSON.stringify(noCloud),
    },
    resolve: {
      alias: [
        ...(noCloud
          ? [
              {
                find: '@/lib/cloud',
                replacement: fileURLToPath(new URL('./src/lib/cloud.noop.ts', import.meta.url)),
              },
            ]
          : []),
        { find: '@', replacement: fileURLToPath(new URL('./src', import.meta.url)) },
      ],
    },
    server: {
      host: '127.0.0.1',
      port: 5178,
    },
    build: {
      // dist 由 prebuild 里的 tools/clean-dist.mjs 逐个文件清空。
      // vite 自己整目录 rm 在 Windows 上遇到占用会直接失败，
      // 而且某些安全策略会把「一次删几十个文件」当危险操作拦下来。
      emptyOutDir: false,
    },
  }
})
