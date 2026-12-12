/// <reference types="vite/client" />

declare module '*.vue' {
  import type { DefineComponent } from 'vue'
  const component: DefineComponent<{}, {}, any>
  export default component
}

/**
 * 构建期注入的字面量（vite.config.ts 的 define）。
 * 只在 src/lib/features.ts 里使用，不要在别处直接引用。
 */
declare const __NO_CLOUD__: boolean
