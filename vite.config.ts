import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { fileURLToPath, URL } from 'node:url'

export default defineConfig({
  base: './',
  plugins: [vue()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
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
})
