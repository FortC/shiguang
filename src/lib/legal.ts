/**
 * 合规文本
 *
 * 应用市场审核会逐条核对这些内容，写成结构化数据便于阅读与版本升级管理。
 *
 * 核心原则（与代码行为严格一致）：
 * - 离线优先：未登录账号时，所有文字与照片仅写入本机私有存储，不上传任何日记数据；
 * - 灰度更新：仅使用本机随机生成的匿名 UUID 哈希分组（0..99），不上传设备标识符；
 * - 云端保存（可选）：仅在用户主动登录账号且由管理员开通权限后，通过 HTTPS 将去重后的
 *   照片块与加密压缩快照保存至官方发布服务器，单账号容量上限 1 GB；
 * - 零第三方广告、统计分析或推送 SDK。
 */
import { BRAND, DOC_VERSION } from './brand'

export type DocId = 'privacy' | 'terms' | 'permission' | 'license'

export type LegalSection = { h: string; p: string[] }

export type LegalDoc = {
  id: DocId
  title: string
  updated: string
  intro: string
  sections: LegalSection[]
}

const UPDATED = DOC_VERSION

export const LEGAL_DOCS: Record<DocId, LegalDoc> = {
  privacy: {
    id: 'privacy',
    title: '隐私政策',
    updated: UPDATED,
    intro: `「${BRAND.name}」是一款离线优先的开源照片日记应用。核心记录、浏览与本机备份功能无需账号即可完全离线使用；同时提供可选的灰度更新检查，以及经管理员开通后的 1 GB 云端保存服务。这份政策说明数据存放在哪里、何时联网以及你拥有哪些权利。`,
    sections: [
      {
        h: '一、我们收集哪些信息',
        p: [
          '离线使用时：我们不收集任何个人信息，不强制注册登录，不采集设备标识符（IMEI / OAID / Android ID）、通讯录、位置、剪贴板或已安装应用列表。',
          '灰度更新检查：仅在开启自动更新检查或手动点击检查更新时，通过 HTTPS 向官方发布服务请求当前版本信息，并携带一个本机随机生成的匿名分组号（0–99），该编号与你的身份及硬件无关。',
          '账号与云端保存（可选）：当你主动注册/登录账号时，服务端仅保存你的账号名、昵称及加盐哈希后的密码（PBKDF2-SHA256）；仅在账号经超级管理员开通云端保存且你主动点击「立即备份」时，日记文本与照片才通过 HTTPS 上传至发布服务器的独立账号目录（单账号上限 1 GB）。',
        ],
      },
      {
        h: '二、设备权限与用途',
        p: [
          '相机：仅在你点击「拍一张」时调用，用于拍摄日记照片。不拍摄时不会访问。',
          '照片选择：仅在你点击「从相册选择」时调用，只读取你主动选中的图片。',
          '写入相册 / 下载目录：仅在你点击「保存到相册」或「存到手机下载目录」时通过系统 MediaStore 写入 Pictures/拾光 或 Download/拾光备份，Android 10+ 无需全局存储权限。',
          '网络与安装应用（可选）：仅用于检查灰度更新、下载官方签名安装包以及你主动发起的账号登录与云端备份；全部请求均强制走 HTTPS，禁止明文 HTTP。',
        ],
      },
      {
        h: '三、数据存储位置与期限',
        p: [
          '本机数据保存在应用私有存储（IndexedDB 与私有快照目录）中，其他应用无法读取。你也可随时将备份导出到手机「Download/拾光备份」目录或分享至网盘。',
          '若已开通并使用云端保存，云端备份保存在官方独立发布服务器的专属隔离目录内，单账号容量上限为 1 GB；你可随时在「数据与备份 → 云端保存」中删除任意快照并自动清理对应照片块。',
        ],
      },
      {
        h: '四、数据共享与第三方',
        p: [
          '我们不向任何第三方出售、出租或共享你的日记内容与照片。',
          '应用未集成任何第三方广告、埋点统计、推送或崩溃上报 SDK。',
          '当你使用「分享」功能时，图片或备份文件会通过系统分享面板交给你选择的目标应用，数据流向由你自主决定。',
        ],
      },
      {
        h: '五、你的权利',
        p: [
          '查阅与更正：所有记录与本机快照均在应用内直接可见、可编辑。',
          '本地导出与还原：随时可创建本机快照、导出 JSON 备份文件，并支持智能合并或覆盖还原。',
          '删除：可单条删除、批量删除、清空本机记录，或随时删除云端快照释放空间。',
          '撤回同意：可在设置中关闭自动检查更新、退出账号或撤回隐私授权。',
        ],
      },
      {
        h: '六、未成年人保护',
        p: [
          '本应用不面向 14 周岁以下儿童单独提供在线服务。未成年人可在监护人指导下使用本应用的本机记录功能。',
        ],
      },
      {
        h: '七、政策更新',
        p: [
          `当前版本号：${UPDATED}。若未来功能变化导致本政策出现实质修改，我们会在应用内重新征求你的同意。`,
        ],
      },
      {
        h: '八、联系我们',
        p: [
          `如对本政策或账号云端服务有疑问，可联系作者 ${BRAND.author}（${BRAND.email}），或访问 ${BRAND.homepage}。`,
        ],
      },
    ],
  },

  terms: {
    id: 'terms',
    title: '用户协议',
    updated: UPDATED,
    intro: `欢迎使用「${BRAND.name}」。请在使用前阅读本协议。你点击「同意」或实际使用本应用，即表示接受以下条款。`,
    sections: [
      {
        h: '一、协议范围',
        p: [
          '本协议是你与本应用开发者之间关于使用「' + BRAND.name + '」客户端及可选云端备份服务的约定。',
          '本应用核心功能以离线本机存储为主；账号体系与发布服务器云端保存（每账号上限 1 GB）属于可选增值存储能力，由超级管理员按需开通。',
        ],
      },
      {
        h: '二、使用许可',
        p: [
          '我们授予你一项个人的、不可转让的、非独占的许可，允许你在自己的设备上安装并使用本应用。',
          '应用源代码以 ' + BRAND.license + ' 协议开源，你可以自由学习、修改和再分发代码。',
        ],
      },
      {
        h: '三、你的内容与责任',
        p: [
          '你在应用中记录的文字与照片归你所有。我们不主张任何权利。',
          '你应确保录入或上传的内容遵守法律法规，不侵犯他人合法权益。',
          '我们建议同时结合本机快照、导出文件及（如已开通）云端备份做好多重数据保护。',
        ],
      },
      {
        h: '四、云端服务与配额约定',
        p: [
          '每个开通云端保存的账号默认容量上限为 1 GB（1,073,741,824 字节），超出上限时需先清理旧云端快照释放空间。',
          '如账号存在违规滥用行为，管理员有权暂停其云端保存权限或禁用账号。',
        ],
      },
      {
        h: '五、免责声明',
        p: [
          '本应用按「现状」提供。我们会尽力保证本机与云端服务稳定，但不对因不可抗力、硬件损坏或误操作导致的数据丢失承担赔偿责任。',
        ],
      },
      {
        h: '六、知识产权',
        p: [
          '应用的界面设计、图标、插画与文案均为原创。第三方开源组件（Vue、Vue Router、Capacitor、Vite、TypeScript 等）遵循各自开源协议。',
        ],
      },
      {
        h: '七、适用法律',
        p: ['本协议适用中华人民共和国法律。争议应友好协商解决。'],
      },
    ],
  },

  permission: {
    id: 'permission',
    title: '权限说明',
    updated: UPDATED,
    intro: `「${BRAND.name}」只申请完成核心功能所必需的权限，且都遵循「用时才问、可随时关」的原则。`,
    sections: [
      {
        h: '会申请的权限',
        p: [
          'CAMERA（相机）：点击「拍一张」时通过系统相机拍摄日记照片。',
          '照片选择：点击「从相册选择」时仅读取你主动选中的图片。',
          'INTERNET（网络访问）：仅用于灰度更新检查、账号登录及已开通用户的 HTTPS 云端备份；应用启用 usesCleartextTraffic="false"，严格禁止明文 HTTP。',
          'REQUEST_INSTALL_PACKAGES（安装应用，仅 Android）：仅在你主动点击灰度更新安装新版 APK 时用于拉起系统安装器。',
        ],
      },
      {
        h: '不会申请的权限',
        p: [
          '不申请位置、通讯录、短信、通话记录、麦克风、日历、身体传感器等权限；',
          '不读取剪贴板，不获取设备标识符（IMEI / OAID / Android ID），不读取已安装应用列表。',
        ],
      },
      {
        h: '如何管理权限',
        p: [
          `系统设置 → 应用 → ${BRAND.name} → 权限，可以逐项开启或关闭。`,
          '即使完全断网或关闭更新检查，本机记录、查看与本地备份还原功能依然完整可用。',
        ],
      },
    ],
  },

  license: {
    id: 'license',
    title: '开源许可',
    updated: UPDATED,
    intro: `「${BRAND.name}」的源代码以 ${BRAND.license} 协议开源。应用内所有图标、插画、氛围底图均为本项目的原创素材，不使用任何第三方版权图片。`,
    sections: [
      {
        h: 'MIT License',
        p: [
          `Copyright (c) 2026 ${BRAND.author}`,
          'Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:',
          'The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.',
          'THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.',
        ],
      },
      {
        h: '第三方组件',
        p: [
          'Vue 3 — MIT License — https://vuejs.org',
          'Vue Router 4 — MIT License — https://router.vuejs.org',
          'Vite — MIT License — https://vitejs.dev',
          'TypeScript — Apache License 2.0 — https://www.typescriptlang.org',
          'Capacitor — MIT License — https://capacitorjs.com',
          '服务端使用 Python 3 标准库 + SQLite3，零第三方依赖。',
        ],
      },
      {
        h: '字体',
        p: [
          '应用不内置任何字体文件，也不通过 @font-face 或网络加载字体；标题与正文只按名称调用系统已安装的字体。',
          '界面字体优先级为 HarmonyOS Sans SC（华为）→ MiSans（小米）→ 思源黑体 → Noto Sans CJK → 系统默认。构建流程包含自动合规拦截检查。',
        ],
      },
      {
        h: '素材说明',
        p: [
          '应用内所有图标均为本项目手写 SVG 路径，氛围底图为程序化绘制抽象渐变，不含第三方版权素材。',
        ],
      },
    ],
  },
}

export const LEGAL_LIST: { id: DocId; title: string; desc: string }[] = [
  { id: 'privacy', title: '隐私政策', desc: '本机存储、灰度更新与云端保存说明' },
  { id: 'terms', title: '用户协议', desc: '使用许可、内容归属与 1 GB 云端约定' },
  { id: 'permission', title: '权限说明', desc: '申请了什么、没申请什么' },
  { id: 'license', title: '开源许可', desc: 'MIT 协议与第三方组件' },
]
