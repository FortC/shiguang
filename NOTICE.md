# 素材与来源说明

这份文档说明「拾光」里每一样东西是从哪来的，方便审核、二次开发者、以及任何关心合规的人核对。

一句话结论：**代码从零编写，视觉素材全部由本项目的源码生成，不含任何第三方图片、图标库或字体文件。**

---

## 一、代码

| 项 | 说明 |
| --- | --- |
| 实现方式 | 独立实现。Vue 3 + TypeScript + Vite，全部组件、状态管理、存储层、手势与动画都是本项目自写 |
| UI 框架 | 无。没有用 Element Plus / Vant / Ant Design 之类的组件库，也没有用 Tailwind 等 CSS 框架 |
| 第三方运行时依赖 | 仅 Vue 3、Vue Router 4（MIT），以及 Android 壳的 Capacitor（MIT） |
| 构建工具 | Vite、TypeScript、vue-tsc（MIT / Apache-2.0） |
| 网络请求 | 无。代码里没有 `fetch` / `XMLHttpRequest` / `WebSocket` 调用任何服务端 |

日记类应用的信息结构（一天一条、日历、图墙、搜索）属于通用产品范式，任何同类应用都会具备，不构成代码层面的复用。

## 二、图标与品牌标记

| 素材 | 来源 |
| --- | --- |
| 界面图标 | `src/components/Icon.vue`、`Glyph.vue` 中手写的 SVG 路径，逐条按 24×24 网格绘制 |
| 应用图标 / 启动图 | `tools/brand/` 下的 SVG 母版，用 `tools/gen_android_assets.py` 切各密度 |
| 品牌标记 | `src/components/Mark.vue`，是上述母版的几何缩写版 |

没有使用 Font Awesome、Material Icons、iconfont 或任何图标库，也没有从其他应用提取资源。

落日标记的含义与画法见 README 第 2.4 节：上冷下暖的光温分布、地平线是弧不是直线、太阳被地平线咬掉约四分之一。

## 三、氛围底图

编辑页「挑一张底图」里的 12 张抽象渐变（日出 / 暮色 / 琥珀 / 晨雾 / 苔 / 沙丘 / 夜 / 蔷薇 / 墨 / 霜 / 铜 / 纸）**不是照片，也不是图库素材**：

1. 由 `src/lib/atmosphere.ts` 用 SVG 描述（渐变、圆、路径）；
2. 由 `tools/gen-atmosphere.mjs` 在构建前用本机 Chrome 光栅化成 WebP，输出到 `public/atmo/`；
3. 12 张合计约 62 KB，随源码一起接受 MIT 协议。

不使用任何摄影作品，因此也不存在肖像权、著作权或图库授权问题。

## 四、字体

**应用不内置任何字体文件**，没有 `@font-face`，也没有从 CDN 加载字体。标题与正文只按名称调用系统已安装的字体：

```
UI    HarmonyOS Sans SC → MiSans → 思源黑体 → Noto Sans CJK → 系统默认
正文  Songti SC → 思源宋体 → Noto Serif CJK → STSong → 系统默认
```

| 字体 | 授权 | 本项目如何使用 |
| --- | --- | --- |
| HarmonyOS Sans | 华为免费商用许可，允许嵌入，要求在软件中注明 | 仅按名调用系统字体，并在应用内「开源许可」页注明 |
| MiSans | 小米免费商用许可，允许嵌入，要求在软件中注明 | 同上 |
| 思源黑体 / 思源宋体 / Noto CJK | SIL Open Font License 1.1 | 仅按名调用 |
| PingFang SC、Songti SC、Microsoft YaHei、SimSun | 操作系统自带，不可随包分发 | 仅按名调用，不打包 |

未使用方正、汉仪、造字工房、字魂等按装机量计费的商业字库。

构建流程内置 `tools/check-fonts.mjs`：一旦出现字体文件、`@font-face` 或外链字体，`npm run build` 会直接失败。这是一道硬性拦截，不依赖人的自觉。

## 五、用户内容

照片与文字由用户自己写入，只保存在本机应用私有存储（IndexedDB），不上传、不分析、不用于训练。分享卡片在本地用 Canvas 合成，不经过任何服务端。

## 六、许可

代码以 MIT 协议开源，可自由使用、修改、再分发。第三方依赖各自的许可见应用内「我的 → 隐私与协议 → 开源许可」。
