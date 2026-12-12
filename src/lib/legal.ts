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
 *
 * 去云构建（SHIGUANG_NO_CLOUD=1，如鸿蒙版）下，所有提到账号与云端保存的段落
 * 都会被替换成这个版本真实的行为。协议里描述一个不存在的服务，比少写一段更糟：
 * 用户是照着这份文本决定同意的。
 */
import { BRAND, DOC_VERSION } from './brand'
import { CLOUD_ENABLED } from './features'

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

/**
 * 云端保存的说法：带云版本与去云版本各一套，避免在正文里到处拼条件。
 *
 * 去云分支按「鸿蒙版」的真实行为写：没有账号、没有云端、也不做更新检查
 * （鸿蒙上拉到的安装包是 Android APK，装不上，所以直接关掉了）。
 * 如果以后要给别的平台也做去云构建，这里的文案要跟着重新核对。
 */
const CLOUD = CLOUD_ENABLED
  ? {
      privacyIntro: '同时提供可选的灰度更新检查，以及经管理员开通后的 1 GB 云端保存服务。',
      collect: '账号与云端保存（可选）：当你主动注册/登录账号时，服务端仅保存你的账号名、昵称及加盐哈希后的密码（PBKDF2-SHA256）；仅在账号经超级管理员开通云端保存且你主动点击「立即备份」时，日记文本与照片才通过 HTTPS 上传至发布服务器的独立账号目录（单账号上限 1 GB）。',
      update: '灰度更新检查：仅在开启自动更新检查或手动点击检查更新时，通过 HTTPS 向官方发布服务请求当前版本信息，并携带一个本机随机生成的匿名分组号（0–99），该编号与你的身份及硬件无关。',
      network: '网络与安装应用（可选）：仅用于检查灰度更新、下载官方签名安装包以及你主动发起的账号登录与云端备份；全部请求均强制走 HTTPS，禁止明文 HTTP。',
      writeMedia: '写入相册 / 下载目录：仅在你点击「保存到相册」或「存到手机下载目录」时通过系统 MediaStore 写入 Pictures/拾光 或 Download/拾光备份，Android 10+ 无需全局存储权限。',
      localStore: '本机数据保存在应用私有存储（IndexedDB 与私有快照目录）中，其他应用无法读取。你也可随时将备份导出到手机「Download/拾光备份」目录或分享至网盘。',
      storage: '若已开通并使用云端保存，云端备份保存在官方独立发布服务器的专属隔离目录内，单账号容量上限为 1 GB；你可随时在「数据与备份 → 云端保存」中删除任意快照并自动清理对应照片块。',
      rights: '删除：可单条删除、批量删除、清空本机记录，或随时删除云端快照释放空间。',
      contact: '如对本政策或账号云端服务有疑问',
      termsScope: '本应用核心功能以离线本机存储为主；账号体系与发布服务器云端保存（每账号上限 1 GB）属于可选增值存储能力，由超级管理员按需开通。',
      termsBackup: '我们建议同时结合本机快照、导出文件及（如已开通）云端备份做好多重数据保护。',
      permissionInternet: 'INTERNET（网络访问）：仅用于灰度更新检查、账号登录及已开通用户的 HTTPS 云端备份；应用启用 usesCleartextTraffic="false"，严格禁止明文 HTTP。',
    }
  : {
      privacyIntro: '这个版本不含账号体系，也不检查更新：日记数据不会离开这台设备。',
      collect: '账号与云端保存：这个版本没有账号功能，也不提供云端保存服务，因此不存在任何账号信息或日记数据的上传。',
      update: '更新检查：这个版本不做应用内更新检查，不会向发布服务发送任何请求；升级请通过应用市场或手动安装新版 HAP。',
      network: '网络：应用自身不发起任何网络请求；仅当你在「关于」页点击外部链接（GitHub、个人主页等）时，才会打开相应网页。',
      writeMedia: '写入相册 / 导出文件：仅在你点击「保存到相册」或导出备份时，通过系统相册与文件选择器写入你指定的位置；不申请全局存储权限。',
      localStore: '本机数据保存在应用私有存储（IndexedDB 与私有快照目录）中，其他应用无法读取。你也可随时把备份导出到你指定的位置，或分享至网盘。',
      storage: '这个版本没有云端存储：所有备份都只存在于本机快照目录，或由你亲自导出到下载目录、分享到网盘。',
      rights: '删除：可单条删除、批量删除或清空本机记录。',
      contact: '如对本政策有疑问',
      termsScope: '本应用全部功能以离线本机存储为主，不提供账号体系与云端保存服务。',
      termsBackup: '我们建议同时结合本机快照与导出文件做好多重数据保护。',
      permissionInternet: 'INTERNET（网络访问）：应用自身不发起网络请求，仅用于打开你在「关于」页点击的外部链接。',
    }

export const LEGAL_DOCS: Record<DocId, LegalDoc> = {
  privacy: {
    id: 'privacy',
    title: '隐私政策',
    updated: UPDATED,
    intro: `「${BRAND.name}」是一款离线优先的开源照片日记应用。核心记录、浏览与本机备份功能无需账号即可完全离线使用；${CLOUD.privacyIntro}这份政策说明数据存放在哪里、何时联网以及你拥有哪些权利。`,
    sections: [
      {
        h: '一、我们收集哪些信息',
        p: [
          '离线使用时：我们不收集任何个人信息，不强制注册登录，不采集设备标识符（IMEI / OAID / Android ID）、通讯录、位置、剪贴板或已安装应用列表。',
          CLOUD.update,
          CLOUD.collect,
        ],
      },
      {
        h: '二、设备权限与用途',
        p: [
          '相机：仅在你点击「拍一张」时调用，用于拍摄日记照片。不拍摄时不会访问。',
          '照片选择：仅在你点击「从相册选择」时调用，只读取你主动选中的图片。',
          CLOUD.writeMedia,
          CLOUD.network,
        ],
      },
      {
        h: '三、数据存储位置与期限',
        p: [
          CLOUD.localStore,
          CLOUD.storage,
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
          CLOUD.rights,
          CLOUD_ENABLED
            ? '撤回同意：可在设置中关闭自动检查更新、退出账号或撤回隐私授权。'
            : '撤回同意：可随时在设置中撤回隐私授权。',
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
          `${CLOUD.contact}，可联系作者 ${BRAND.author}（邮箱 ${BRAND.email}，QQ ${BRAND.qq}），或访问 ${BRAND.homepage}。`,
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
          CLOUD_ENABLED
            ? '本协议是你与本应用开发者之间关于使用「' + BRAND.name + '」客户端及可选云端备份服务的约定。'
            : '本协议是你与本应用开发者之间关于使用「' + BRAND.name + '」客户端的约定。',
          CLOUD.termsScope,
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
          CLOUD.termsBackup,
        ],
      },
      // 去云构建下这一节整节不存在：没有账号，就没有配额与封禁可言
      ...(CLOUD_ENABLED
        ? [
            {
              h: '四、云端服务与配额约定',
              p: [
                '每个开通云端保存的账号默认容量上限为 1 GB（1,073,741,824 字节），超出上限时需先清理旧云端快照释放空间。',
                '如账号存在违规滥用行为，管理员有权暂停其云端保存权限或禁用账号。',
              ],
            },
          ]
        : []),
      {
        h: CLOUD_ENABLED ? '五、免责声明' : '四、免责声明',
        p: [
          CLOUD_ENABLED
            ? '本应用按「现状」提供。我们会尽力保证本机与云端服务稳定，但不对因不可抗力、硬件损坏或误操作导致的数据丢失承担赔偿责任。'
            : '本应用按「现状」提供。我们会尽力保证本机功能稳定，但不对因不可抗力、硬件损坏或误操作导致的数据丢失承担赔偿责任。',
        ],
      },
      {
        h: CLOUD_ENABLED ? '六、知识产权' : '五、知识产权',
        p: [
          '应用的界面设计、图标、插画与文案均为原创。第三方开源组件（Vue、Vue Router、Capacitor、Vite、TypeScript 等）遵循各自开源协议。',
        ],
      },
      {
        h: CLOUD_ENABLED ? '七、适用法律' : '六、适用法律',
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
          CLOUD.permissionInternet,
          ...(CLOUD_ENABLED
            ? ['REQUEST_INSTALL_PACKAGES（安装应用，仅 Android）：仅在你主动点击灰度更新安装新版 APK 时用于拉起系统安装器。']
            : []),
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
          CLOUD_ENABLED
            ? '即使完全断网或关闭更新检查，本机记录、查看与本地备份还原功能依然完整可用。'
            : '本应用的记录、查看与本地备份还原功能全部在本机完成，断网状态下功能完整可用。',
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
  {
    id: 'privacy',
    title: '隐私政策',
    desc: CLOUD_ENABLED ? '本机存储、灰度更新与云端保存说明' : '本机存储与灰度更新说明',
  },
  {
    id: 'terms',
    title: '用户协议',
    desc: CLOUD_ENABLED ? '使用许可、内容归属与 1 GB 云端约定' : '使用许可与内容归属',
  },
  { id: 'permission', title: '权限说明', desc: '申请了什么、没申请什么' },
  { id: 'license', title: '开源许可', desc: 'MIT 协议与第三方组件' },
]
