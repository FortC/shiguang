/**
 * 构建期能力开关
 *
 * 鸿蒙版目前不带账号与云端保存：它要一套独立的服务端鉴权与合规口径，
 * 和 Android 版共用一套会互相牵制。所以用构建期常量把它整个切掉，
 * 而不是只在界面上把入口藏起来 —— 后者会让 cloud.ts 照样进包，
 * 也会让隐私政策继续描述一个这个版本里根本不存在的服务。
 *
 * 开关来源：环境变量 SHIGUANG_NO_CLOUD=1，由 vite.config.ts 注入成字面量
 * `__NO_CLOUD__`（define 是文本替换，比运行时读 import.meta.env 可靠：
 * 跨模块的 const 未必会被 rollup 折叠）。
 */

/** 是否构建带账号与云端保存的版本 */
export const CLOUD_ENABLED = !__NO_CLOUD__
