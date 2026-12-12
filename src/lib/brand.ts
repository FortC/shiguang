/**
 * 品牌、版本与服务端点常量
 *
 * 版本号由 package.json 运行时读取，确保应用内展示、灰度检查与构建清单始终一致。
 */
import pkg from '../../package.json'
import { CLOUD_ENABLED } from './features'

export const BRAND = {
  /** 应用名（桌面图标下的文字、关于页、隐私政策里都用它） */
  name: '拾光',
  /** 英文标识，用于排版装饰 */
  nameEn: 'SHIGUANG',
  /** 一句话定位 */
  slogan: '一天一页，拾起微光',
  /** 副标题，用于引导页 */
  intro: '一本只属于你的照片日记',
  /** 发布服务中的应用标识 */
  appId: 'shiguang',
  /** 运行时从 package.json 读取版本号 */
  version: pkg.version,
  /** 与 Android versionCode / 鸿蒙 versionCode 对齐 */
  build: 17,
  packageId: 'com.shiguang.diary',
  /** 发布人信息 */
  author: 'Caoyuhao',
  email: '1245507952@qq.com',
  /** QQ 号（联系作者） */
  qq: '206630078',
  homepage: 'https://www.clblog.online',
  github: 'https://github.com/FortC/shiguang',
  gitee: 'https://gitee.com/caoyuhao97/shiguang',
  /** 官方 HTTPS 灰度更新与安装包直链入口 */
  updateBaseUrl: 'https://www.clblog.online/dl',
  /** 官方 HTTPS 账号与云端备份接口（存储落在独立发布服务器，默认配额 1 GB，管理员可自定义或设为不限）。去云构建下留空，不把用不到的端点带进包 */
  cloudBaseUrl: CLOUD_ENABLED ? 'https://www.clblog.online/shiguang-api' : '',
  /** 新账号默认云端容量配额：1 GiB（管理员可在管理端按需调整或设为 0 不限） */
  cloudQuotaBytes: 1024 * 1024 * 1024,
  /** 备案号（App 备案通过后填入） */
  beian: '',
  license: 'MIT',
  copyright: '© 2026 Caoyuhao · 拾光',
} as const

/** 协议文本版本：内容有实质修改时改这个日期，会重新征求同意 */
export const DOC_VERSION = '2026-11-29'

/** 本地存储键前缀 */
export const STORAGE_NS = 'shiguang'
