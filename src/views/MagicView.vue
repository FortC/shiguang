<script setup lang="ts">
/**
 * 魔法工坊：把一张照片做成一段特效视频，写进当天的日记。
 *
 * 第一层是零模型的模板 + 滤镜（WebGL 实时预览，WebCodecs 离线编码）；
 * 第二层 AI 图生视频留了入口，但端侧推理还没接入，界面上如实标注。
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import AppBar from '@/components/AppBar.vue'
import Icon from '@/components/Icon.vue'
import { byDate, emptyRecord, upsertRecord, type Rec } from '@/stores/app'
import { ATMOSPHERES, atmosphereURL } from '@/lib/atmosphere'
import { blobToDataURL, fileToCompressedDataURL } from '@/lib/image'
import { haptic, isNative, pickPhotos, saveVideo } from '@/lib/native'
import { toast } from '@/lib/toast'
import {
  FILTERS,
  TEMPLATES,
  FxRenderer,
  detectEncodeSupport,
  findFilter,
  findTemplate,
  fitEvenSize,
  frameAt,
  loadImage,
  makeMagicVideo,
} from '@/lib/fx'
import { modelPack, refreshModelPack } from '@/lib/fx/ai'

const route = useRoute()
const router = useRouter()
const key = computed(() => String(route.params.date))
const rec = computed(() => byDate.value.get(key.value))

/** 与编辑页保持一致的上限 */
const MAX_VIDEOS = 3

/* ---------------- 选图 ---------------- */

const picked = ref<string[]>([])
const selected = ref('')
const fileInput = ref<HTMLInputElement | null>(null)

/** 候选图：当天已有的照片 + 这次新选的 + 氛围底图 */
const atmoChoices = computed(() => ATMOSPHERES.map((a) => ({ id: a.id, name: a.name, src: atmosphereURL(a.id) })))

const ownPhotos = computed(() => [...(rec.value?.photos || []), ...picked.value])

function pick(src: string) {
  if (!src || src === selected.value) return
  selected.value = src
  haptic('select')
}

async function fromAlbum() {
  if (!isNative) {
    fileInput.value?.click()
    return
  }
  const r = await pickPhotos({ source: 'album', max: 1 })
  if (r.status === 'ok' && r.urls[0]) {
    picked.value = [r.urls[0], ...picked.value]
    pick(r.urls[0])
  } else if (r.status === 'denied') {
    toast('没有相册权限，去设置里开一下')
  }
}

async function onFile(e: Event) {
  const file = (e.target as HTMLInputElement).files?.[0]
  ;(e.target as HTMLInputElement).value = ''
  if (!file) return
  try {
    const url = await fileToCompressedDataURL(file)
    picked.value = [url, ...picked.value]
    pick(url)
  } catch {
    toast('这张图读不出来，换一张试试')
  }
}

/* ---------------- 预览 ---------------- */

const canvasRef = ref<HTMLCanvasElement | null>(null)
/** 换图就换一块 canvas：WebGL 上下文一旦 loseContext，同一个 canvas 就再也拿不回来 */
const canvasKey = ref(0)
const previewError = ref('')
const tplKey = ref(TEMPLATES[0].key)
const filterKey = ref(FILTERS[0].key)
const duration = ref(3)
const DURATIONS = [3, 5]

let renderer: FxRenderer | null = null
let raf = 0
let startedAt = 0

const tpl = computed(() => findTemplate(tplKey.value))
const filter = computed(() => findFilter(filterKey.value))

function stopPreview() {
  window.cancelAnimationFrame(raf)
  raf = 0
}

function startPreview() {
  stopPreview()
  startedAt = performance.now()
  const loop = () => {
    if (!renderer) return
    const elapsed = (performance.now() - startedAt) / 1000
    const t = (elapsed % duration.value) / duration.value
    renderer.render(frameAt(tpl.value, t, elapsed), filter.value)
    raf = requestAnimationFrame(loop)
  }
  raf = requestAnimationFrame(loop)
}

async function rebuild() {
  stopPreview()
  previewError.value = ''
  renderer?.dispose()
  renderer = null
  if (!selected.value) return
  canvasKey.value++
  await nextTick()
  const canvas = canvasRef.value
  if (!canvas) return
  try {
    const img = await loadImage(selected.value)
    const { width, height } = fitEvenSize(img.naturalWidth, img.naturalHeight, 720)
    canvas.width = width
    canvas.height = height
    renderer = new FxRenderer(canvas)
    renderer.setImage(img, img.naturalWidth, img.naturalHeight)
    startPreview()
  } catch (err) {
    previewError.value = err instanceof Error ? err.message : '预览失败'
  }
}

watch(selected, rebuild)

/* ---------------- 生成 ---------------- */

const encoder = ref<'unknown' | 'webcodecs' | 'mediarecorder' | 'none'>('unknown')
const generating = ref(false)
const progress = ref({ done: 0, total: 0 })
const result = ref<{ url: string; dataURL: string; bytes: number; seconds: number } | null>(null)
let controller: AbortController | null = null

const pct = computed(() =>
  progress.value.total ? Math.round((progress.value.done / progress.value.total) * 100) : 0,
)

function dropResult() {
  if (result.value) URL.revokeObjectURL(result.value.url)
  result.value = null
}

async function generate() {
  if (!selected.value || generating.value) return
  stopPreview()
  dropResult()
  generating.value = true
  progress.value = { done: 0, total: 0 }
  controller = new AbortController()
  try {
    const res = await makeMagicVideo({
      image: selected.value,
      template: tplKey.value,
      filter: filterKey.value,
      duration: duration.value,
      signal: controller.signal,
      onProgress: (done, total) => (progress.value = { done, total }),
    })
    const dataURL = await blobToDataURL(res.blob)
    result.value = {
      url: URL.createObjectURL(res.blob),
      dataURL,
      bytes: res.bytes,
      seconds: res.seconds,
    }
    haptic('success')
  } catch (err) {
    if ((err as Error)?.name === 'AbortError') toast('已取消')
    else toast(err instanceof Error ? err.message : '生成失败')
  } finally {
    generating.value = false
    controller = null
    if (!result.value) startPreview()
  }
}

function cancelGenerate() {
  controller?.abort()
}

/** 写进当天日记：记录不存在就新建一条空的，只带这段视频 */
function writeToDiary() {
  if (!result.value) return
  const base: Rec = rec.value
    ? JSON.parse(JSON.stringify(rec.value))
    : emptyRecord(key.value)
  const videos = base.videos || []
  if (videos.length >= MAX_VIDEOS) {
    toast(`一条记录最多 ${MAX_VIDEOS} 段视频，先删掉一段旧的`)
    return
  }
  base.videos = [...videos, result.value.dataURL]
  upsertRecord(base)
  haptic('success')
  toast('已写进这一天的日记')
  router.replace('/day/' + key.value)
}

async function saveToAlbum() {
  if (!result.value) return
  const ext = result.value.dataURL.startsWith('data:video/webm') ? 'webm' : 'mp4'
  const r = await saveVideo(result.value.dataURL, `拾光-魔法-${key.value}.${ext}`)
  if (r === 'saved') toast('已保存到相册')
  else toast('保存失败，可以先写进日记再从详情页导出')
}

/* ---------------- AI 层 ---------------- */

const aiOpen = ref(false)

onMounted(async () => {
  if (!selected.value) selected.value = ownPhotos.value[0] || atmoChoices.value[0].src
  encoder.value = await detectEncodeSupport()
  await refreshModelPack()
})

onBeforeUnmount(() => {
  stopPreview()
  controller?.abort()
  renderer?.dispose()
  dropResult()
})
</script>

<template>
  <div class="screen">
    <AppBar title="魔法工坊" back>
      <template #right>
        <button class="txt press" @click="router.back()">完成</button>
      </template>
    </AppBar>

    <div class="scroll">
      <!-- 预览 -->
      <section class="pv">
        <div class="frame">
          <video
            v-if="result"
            :src="result.url"
            class="view"
            autoplay
            loop
            muted
            playsinline
          />
          <canvas v-else :key="canvasKey" ref="canvasRef" class="view" />
          <div v-if="!selected" class="ph">
            <Icon name="image" :size="26" />
            <p>先挑一张照片</p>
          </div>
          <div v-if="previewError && !result" class="ph">
            <Icon name="info" :size="22" />
            <p>{{ previewError }}</p>
          </div>
          <span v-if="result" class="badge">成片 · {{ result.seconds }} 秒</span>
          <span v-else-if="selected" class="badge">{{ tpl.label }} · {{ filter.label }}</span>
        </div>

        <div v-if="generating" class="prog">
          <div class="pbar"><i :style="{ width: pct + '%' }" /></div>
          <span class="num">{{ pct }}%</span>
          <button class="link press" @click="cancelGenerate">取消</button>
        </div>
        <p v-else-if="encoder === 'none'" class="warn">
          当前设备不支持视频编码，可以换浏览器或系统版本再试
        </p>
      </section>

      <!-- 选图 -->
      <section class="blk">
        <header class="hd"><h2>用哪一张</h2></header>
        <div class="strip">
          <button class="thumb add press" @click="fromAlbum">
            <Icon name="plus" :size="18" />
            <span>相册</span>
          </button>
          <button
            v-for="(src, i) in ownPhotos"
            :key="'p' + i"
            class="thumb press"
            :class="{ on: src === selected }"
            @click="pick(src)"
          >
            <img :src="src" alt="" />
          </button>
          <button
            v-for="a in atmoChoices"
            :key="a.id"
            class="thumb press"
            :class="{ on: a.src === selected }"
            @click="pick(a.src)"
          >
            <img :src="a.src" alt="" />
          </button>
        </div>
        <input ref="fileInput" type="file" accept="image/*" class="file-in" @change="onFile" />
      </section>

      <!-- 模板 -->
      <section class="blk">
        <header class="hd">
          <h2>模板</h2>
          <span class="sub">{{ tpl.desc }}</span>
        </header>
        <div class="grid">
          <button
            v-for="t in TEMPLATES"
            :key="t.key"
            class="tpl press"
            :class="{ on: t.key === tplKey }"
            @click="tplKey = t.key"
          >
            <b>{{ t.label }}</b>
            <span>{{ t.desc }}</span>
          </button>
        </div>
      </section>

      <!-- 滤镜 -->
      <section class="blk">
        <header class="hd">
          <h2>滤镜</h2>
          <span class="sub">{{ filter.label }}</span>
        </header>
        <div class="chips">
          <button
            v-for="f in FILTERS"
            :key="f.key"
            class="chip press"
            :class="{ on: f.key === filterKey }"
            @click="filterKey = f.key"
          >
            {{ f.label }}
          </button>
        </div>
      </section>

      <!-- 时长 -->
      <section class="blk">
        <header class="hd"><h2>时长</h2></header>
        <div class="chips">
          <button
            v-for="d in DURATIONS"
            :key="d"
            class="chip press"
            :class="{ on: d === duration }"
            @click="duration = d"
          >
            {{ d }} 秒
          </button>
        </div>
      </section>

      <!-- AI 层 -->
      <section class="blk">
        <button class="ai press" @click="aiOpen = !aiOpen">
          <span class="ai-ic"><Icon name="wand" :size="17" /></span>
          <span class="ai-txt">
            <b>AI 让照片动起来</b>
            <em>{{ modelPack.state === 'ready' ? '模型包已就绪' : '即将支持 · 需要下载模型包' }}</em>
          </span>
          <Icon :name="aiOpen ? 'up' : 'down'" :size="15" />
        </button>
        <div v-if="aiOpen" class="ai-note">
          <p>
            这一层用 MobileI2V（MIT 许可、270M 参数）在手机本地把照片变成 17 帧视频，不联网、不上传。
          </p>
          <p>
            目前的进度：官方只放出了 Core ML 转换脚本和 iOS demo，没有 Android 实现，也没有现成的端侧权重。
            接入前要先自己把权重转成移动端格式，并补上 VAE 编解码器，所以这一版还没有开启。
          </p>
          <p class="dim">模型包会按需下载，不打进安装包；下载通道和接口已经铺好，插件到位即可启用。</p>
        </div>
      </section>

      <div style="height: 24px" />
    </div>

    <!-- 底部操作 -->
    <div class="foot">
      <template v-if="result">
        <button class="ghost press" @click="dropResult">重做</button>
        <button class="ghost press" @click="saveToAlbum">存相册</button>
        <button class="solid press" @click="writeToDiary">
          <Icon name="check" :size="16" /> 写进今天
        </button>
      </template>
      <template v-else>
        <button class="solid wide press" :disabled="!selected || generating" @click="generate">
          <Icon :name="generating ? 'clock' : 'sparkle'" :size="17" :class="{ spin: generating }" />
          {{ generating ? `正在生成 ${pct}%` : '生成视频' }}
        </button>
      </template>
    </div>
  </div>
</template>

<style scoped>
.txt {
  font-size: 13.5px;
  color: var(--ink-2);
  padding: 6px 8px;
}
/* 骨架用全局的 .screen / .scroll，这里只补内边距 */
.scroll {
  min-height: 0;
  padding: 4px 14px 0;
}

/* 预览 */
.pv {
  margin-bottom: 6px;
}
.frame {
  position: relative;
  border-radius: var(--r-lg);
  overflow: hidden;
  background: var(--surface-2);
  aspect-ratio: 4 / 5;
  display: grid;
  place-items: center;
}
/* 画布和视频都按自身比例缩进框里：写死 height:100% 会让 3:4 的图在 4:5 的框里被裁掉一截 */
.view {
  max-width: 100%;
  max-height: 100%;
  width: auto;
  height: auto;
  display: block;
}
.ph {
  position: absolute;
  inset: 0;
  display: grid;
  place-content: center;
  justify-items: center;
  gap: 8px;
  color: var(--ink-3);
  font-size: 12.5px;
}
.badge {
  position: absolute;
  left: 10px;
  top: 10px;
  padding: 4px 9px;
  border-radius: var(--r-pill);
  background: rgba(16, 17, 19, 0.46);
  backdrop-filter: blur(8px);
  color: #fff;
  font-size: 11px;
  letter-spacing: 0.04em;
}
.prog {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-top: 10px;
  font-size: 12px;
  color: var(--ink-2);
}
.pbar {
  flex: 1;
  height: 4px;
  border-radius: 2px;
  background: var(--surface-3);
  overflow: hidden;
}
.pbar i {
  display: block;
  height: 100%;
  background: var(--accent);
  transition: width 0.12s linear;
}
.link {
  color: var(--ink-3);
  font-size: 12px;
}
.warn {
  margin: 10px 2px 0;
  font-size: 12px;
  color: var(--warn);
}

/* 区块 */
.blk {
  margin-top: 18px;
}
.hd {
  display: flex;
  align-items: baseline;
  gap: 8px;
  margin-bottom: 9px;
}
.hd h2 {
  margin: 0;
  font-size: 13px;
  font-weight: 600;
  color: var(--ink);
  letter-spacing: 0.02em;
}
.sub {
  font-size: 11.5px;
  color: var(--ink-3);
}

/* 选图条 */
.strip {
  display: flex;
  gap: 8px;
  overflow-x: auto;
  padding-bottom: 4px;
  scrollbar-width: none;
}
.strip::-webkit-scrollbar {
  display: none;
}
.thumb {
  flex: none;
  width: 62px;
  height: 62px;
  border-radius: var(--r-sm);
  overflow: hidden;
  background: var(--surface-2);
  box-shadow: inset 0 0 0 1px var(--line-soft);
  display: grid;
  place-items: center;
}
.thumb img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}
.thumb.on {
  box-shadow: 0 0 0 2px var(--accent);
}
.thumb.add {
  color: var(--ink-3);
  font-size: 10.5px;
  gap: 2px;
  align-content: center;
}
.file-in {
  display: none;
}

/* 模板 */
.grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 8px;
}
.tpl {
  text-align: left;
  padding: 10px 10px 9px;
  border-radius: var(--r-md);
  background: var(--surface);
  box-shadow: inset 0 0 0 1px var(--line-soft);
  display: grid;
  gap: 3px;
}
.tpl b {
  font-size: 13px;
  font-weight: 600;
  color: var(--ink);
}
.tpl span {
  font-size: 10.5px;
  color: var(--ink-3);
  line-height: 1.35;
}
.tpl.on {
  box-shadow: inset 0 0 0 1.5px var(--accent);
  background: var(--accent-wash);
}

/* 滤镜与时长 */
.chips {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.chip {
  padding: 8px 14px;
  border-radius: var(--r-pill);
  background: var(--surface);
  box-shadow: inset 0 0 0 1px var(--line-soft);
  font-size: 12.5px;
  color: var(--ink-2);
}
.chip.on {
  background: var(--accent-wash);
  box-shadow: inset 0 0 0 1.5px var(--accent);
  color: var(--accent-deep);
}

/* AI */
.ai {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 12px 12px;
  border-radius: var(--r-md);
  background: var(--surface);
  box-shadow: inset 0 0 0 1px var(--line-soft);
  text-align: left;
}
.ai-ic {
  width: 32px;
  height: 32px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  background: var(--accent-wash);
  color: var(--accent);
  flex: none;
}
.ai-txt {
  flex: 1;
  min-width: 0;
  display: grid;
  gap: 2px;
}
.ai-txt b {
  font-size: 13px;
  font-weight: 600;
  color: var(--ink);
}
.ai-txt em {
  font-style: normal;
  font-size: 11.5px;
  color: var(--ink-3);
}
.ai-note {
  margin-top: 8px;
  padding: 12px 14px;
  border-radius: var(--r-md);
  background: var(--surface-2);
  font-size: 12px;
  line-height: 1.7;
  color: var(--ink-2);
}
.ai-note p {
  margin: 0 0 8px;
}
.ai-note p:last-child {
  margin-bottom: 0;
}
.ai-note .dim {
  color: var(--ink-3);
}

/* 底部 */
.foot {
  flex: none;
  display: flex;
  gap: 9px;
  padding: 10px 14px calc(12px + var(--safe-b));
  background: var(--bar-bg);
  backdrop-filter: blur(16px);
  border-top: 1px solid var(--line-soft);
}
.solid {
  flex: 1;
  height: 46px;
  border-radius: var(--r-md);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 7px;
  font-size: 13.5px;
  font-weight: 500;
  color: var(--on-solid);
  background: var(--btn-solid);
}
.solid.wide {
  flex: 1;
}
.solid:disabled {
  opacity: 0.5;
}
.ghost {
  height: 46px;
  padding: 0 16px;
  border-radius: var(--r-md);
  background: var(--surface);
  box-shadow: inset 0 0 0 1px var(--line-soft);
  font-size: 13px;
  color: var(--ink-2);
}
.spin {
  animation: spin 1s linear infinite;
}
@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}
</style>
