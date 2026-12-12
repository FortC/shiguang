<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, reactive, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import AppBar from '@/components/AppBar.vue'
import Icon from '@/components/Icon.vue'
import Glyph from '@/components/Glyph.vue'
import Sheet from '@/components/Sheet.vue'
import {
  allTags,
  byDate,
  emptyRecord,
  patchSettings,
  state,
  upsertRecord,
  type Rec,
} from '@/stores/app'
import { fromKey, relativeCN, todayKey, weekdayCN } from '@/lib/date'
import { MOODS, WEATHERS } from '@/lib/meta'
import { ATMOSPHERES, atmosphereSVG, atmosphereURL } from '@/lib/atmosphere'
import { fileToCompressedDataURL } from '@/lib/image'
import { haptic, isNative, onBack, PICK_MAX, pickPhotos, type PhotoSource } from '@/lib/native'
import { toast } from '@/lib/toast'
import { askConfirm } from '@/lib/dialog'

const route = useRoute()
const router = useRouter()
const key = computed(() => String(route.params.date))

const existing = byDate.value.get(key.value)
const draft = reactive<Rec>(existing ? JSON.parse(JSON.stringify(existing)) : emptyRecord(key.value))

/**
 * 变更快照只留照片指纹。
 * 多图之后 photos 是几 MB 的 base64，每次打字都 JSON.stringify 一遍会明显卡顿。
 */
function snapOf(r: Rec): string {
  return JSON.stringify({
    ...r,
    photos: r.photos.map(fingerprint),
    videos: (r.videos || []).map(fingerprint),
  })
}

const initialSnapshot = snapOf(draft)

/** 一条记录最多几张：再多横滑找不到头，存储也顶不住 */
const MAX_PHOTOS = 20

/** 这次会话新加的照片：只让它们弹一下入场；动画结束就移出，之后拖动不被动画的终态压住 */
const freshKeys = reactive(new Set<string>())

const fileInput = ref<HTMLInputElement | null>(null)
const photoStrip = ref<HTMLElement | null>(null)
const moodOpen = ref(false)
const weatherOpen = ref(false)
const dateOpen = ref(false)
const tagOpen = ref(false)
const atmoOpen = ref(false)
/** 底图 <img> 解码失败时退回内联 SVG —— 位图解码再不靠谱，矢量也还能画出来 */
const atmoFailed = ref<Record<string, boolean>>({})
const permOpen = ref(false)
const newTag = ref('')
const pickerDate = ref(key.value)
const busy = ref(false)
const saved = ref(false)

/** 本轮取图进度：done 已进列表，total 本轮总共几张 */
const progress = reactive({ done: 0, total: 0 })

const moodLabel = computed(() => MOODS.find((m) => m.key === draft.mood))
const weatherLabel = computed(() => WEATHERS.find((w) => w.key === draft.weather))
const charCount = computed(() => draft.text.length)
const dirty = computed(() => snapOf(draft) !== initialSnapshot)

/* ---------------- 照片 ---------------- */

const photoOpen = ref(false)

/** 加号格上的文案：平时是入口，取图时是进度 */
const addLabel = computed(() => {
  if (busy.value) return progress.total > 1 ? `导入 ${progress.done}/${progress.total}` : '处理中…'
  return draft.photos.length ? '加一张' : '拍照 / 相册'
})

const atLimit = computed(() => draft.photos.length >= MAX_PHOTOS)

/** 打开「添加照片」来源面板（先过一遍用途说明，再让用户选来源） */
function addPhoto() {
  if (busy.value) return
  if (atLimit.value) {
    toast(`一条记录最多 ${MAX_PHOTOS} 张照片`)
    return
  }
  if (!state.settings.permissionExplained) {
    permOpen.value = true
    return
  }
  photoOpen.value = true
}

/** 取图结果：ok 已进列表，dupe 重复，full 到上限 */
type AppendResult = 'ok' | 'dupe' | 'full'

/** dataURL 尾部几十个字符基本唯一，比整串比一遍省得多 */
function fingerprint(src: string): string {
  return `${src.length}:${src.slice(-48)}`
}

/** 所有入图都走这里：统一管上限、去重、滚动定位 */
function appendPhoto(url: string): AppendResult {
  if (atLimit.value) return 'full'
  const fp = fingerprint(url)
  if (draft.photos.some((p) => fingerprint(p) === fp)) return 'dupe'
  draft.photos.push(url)
  freshKeys.add(fp)
  void revealLastPhoto()
  return 'ok'
}

/** 一轮取完，按加了 / 满了 / 重复了给一句反馈，不刷屏 */
function settle(added: number, dupe: number, full: boolean) {
  if (added > 0) {
    haptic('select')
    if (added > 1) toast(`已加入 ${added} 张`)
    return
  }
  if (full) toast(`一条记录最多 ${MAX_PHOTOS} 张照片`)
  else if (dupe) toast('这张已经加过了')
}

/** 选定来源后直接调用系统相机 / 相册，不再经过插件自带的深色文字弹层 */
async function pickFrom(source: PhotoSource) {
  photoOpen.value = false
  if (busy.value) return
  const room = MAX_PHOTOS - draft.photos.length
  if (room <= 0) {
    toast(`一条记录最多 ${MAX_PHOTOS} 张照片`)
    return
  }
  haptic('light')
  busy.value = true
  progress.done = 0
  progress.total = 0
  let added = 0
  let dupe = 0
  let full = false
  try {
    // 等弹层收起再拉起系统相机/相册：弹层还在做关闭动画时就 startActivity，
    // 部分机型会把这次跳转吞掉（表现就是「点了没反应」）
    await new Promise((r) => setTimeout(r, isNative ? 240 : 0))
    const r = await pickPhotos({
      source,
      max: Math.min(PICK_MAX, room),
      // 边压边显示：多选 9 张时不用干等到最后才看到第一张
      onPhoto: (url, i, total) => {
        progress.total = total
        progress.done = i + 1
        const res = appendPhoto(url)
        if (res === 'ok') added++
        else if (res === 'dupe') dupe++
        else full = true
      },
    })
    if (r.status === 'ok') {
      settle(added, dupe, full)
    } else if (r.status === 'web') {
      fileInput.value?.click()
    } else if (r.status === 'denied') {
      toast(source === 'camera' ? '没有相机权限，去系统设置里允许后再试' : '相册权限被拒绝了')
    } else if (r.status === 'nocam') {
      toast('这台设备没有可用的相机')
    } else if (r.status === 'error') {
      toast('没能取到照片，换一张试试')
    }
    // status === 'cancel'：用户自己取消，不打扰
  } finally {
    busy.value = false
    progress.done = 0
    progress.total = 0
  }
}

function confirmPermission() {
  patchSettings({ permissionExplained: true })
  permOpen.value = false
  photoOpen.value = true
}

let revealTimer: number | undefined

/**
 * 新照片可能落在横向列表的可视区外，滚过去让用户立刻看到。
 * 连续加 9 张时不能滚 9 次（smooth 会互相打断），等最后一张落定再滚一次。
 */
function revealLastPhoto(): void {
  window.clearTimeout(revealTimer)
  revealTimer = window.setTimeout(async () => {
    await nextTick()
    const strip = photoStrip.value
    if (!strip) return
    // 加号格常驻末尾，把它完整露出来，用户才知道还能接着加
    const cells = strip.querySelectorAll<HTMLElement>('.pcell')
    const anchor = strip.querySelector<HTMLElement>('.padd') ?? cells[cells.length - 1]
    if (!anchor) return
    const target = anchor.offsetLeft + anchor.offsetWidth - strip.clientWidth + 16
    strip.scrollTo({ left: Math.max(0, target), behavior: 'smooth' })
  }, 80)
}

async function onFiles(e: Event) {
  const input = e.target as HTMLInputElement
  const files = Array.from(input.files || [])
  // 先清空，否则下一次选同一批文件不会触发 change
  input.value = ''
  if (!files.length) return
  busy.value = true
  progress.done = 0
  progress.total = files.length
  let added = 0
  let dupe = 0
  let full = false
  let failed = 0
  try {
    for (const f of files) {
      progress.done++
      try {
        const res = appendPhoto(await fileToCompressedDataURL(f))
        if (res === 'ok') added++
        else if (res === 'dupe') dupe++
        else full = true
      } catch {
        failed++
      }
    }
    if (added > 0) settle(added, dupe, full)
    else if (failed) toast('有图片没能读出来，换几张试试')
    else settle(0, dupe, full)
  } finally {
    busy.value = false
    progress.done = 0
    progress.total = 0
  }
}

function removePhoto(i: number) {
  haptic('light')
  draft.photos.splice(i, 1)
}

/** 点照片设为封面（移到第一位），再点一次提示 */
function setMain(i: number) {
  if (Date.now() < tapBlockedUntil) return
  if (i === 0) {
    toast('这是当前封面')
    return
  }
  haptic('select')
  const [p] = draft.photos.splice(i, 1)
  draft.photos.unshift(p)
  toast('已设为封面')
}

/* ---------------- 照片排序 ---------------- */

/** 与 .pcell 的宽高和间距保持一致；改样式时这里要跟着改 */
const CELL_W = 92
const CELL_GAP = 8
const STEP = CELL_W + CELL_GAP

/** 长按多久算「拿起」：太短会和横滑抢手势，太长又显得迟钝 */
const HOLD_MS = 260
/** 长按生效前允许的抖动，超了就当成横滑 / 竖滑，不再抢这一下 */
const SLOP = 8
/** 手指进到距边多少像素开始自动滚动，以及每帧滚多少 */
const EDGE_ZONE = 52
const EDGE_SPEED = 11

const dragFrom = ref(-1)
const dragTo = ref(-1)
/** 拿起那几张相对原位的位移 */
const dragDx = ref(0)
/** 松手后滑向目标格的收尾阶段：这一小段要过渡，拖动过程中不能有 */
const dragSettle = ref(false)

const dragging = computed(() => dragFrom.value >= 0)

let pointerId: number | null = null
let pressIndex = -1
let pressX = 0
let pressY = 0
let lastX = 0
let scrollAtPress = 0
let holdTimer: number | undefined
let scrollRaf = 0
/** 刚拖完的那一下 click 要吞掉，否则松手会被当成「点图设封面」 */
let tapBlockedUntil = 0

function onPointerDown(e: PointerEvent, i: number) {
  if (busy.value || dragSettle.value) return
  if (e.pointerType === 'mouse' && e.button !== 0) return
  // 删除按钮自己有点击，不拿它当拖动手柄
  if ((e.target as HTMLElement | null)?.closest('.rm')) return
  // 上一次按下没等到抬起（例如在条外松手），先清掉残留，否则后面再也拖不动
  if (pointerId !== null) {
    if (dragging.value) return
    cancelPress()
  }

  pointerId = e.pointerId
  pressIndex = i
  pressX = lastX = e.clientX
  pressY = e.clientY
  scrollAtPress = photoStrip.value?.scrollLeft ?? 0

  // 鼠标不会把「按住拖动」当成滚动，等移动了再进入，点一下仍然是设封面
  if (e.pointerType === 'mouse') return
  window.clearTimeout(holdTimer)
  holdTimer = window.setTimeout(() => beginDrag(pressIndex), HOLD_MS)
}

function onPointerMove(e: PointerEvent) {
  if (e.pointerId !== pointerId) return
  const dx = e.clientX - pressX
  const dy = e.clientY - pressY

  if (!dragging.value) {
    const limit = e.pointerType === 'mouse' ? 5 : SLOP
    if (Math.abs(dx) < limit && Math.abs(dy) < limit) return
    // 长按还没生效手就动了：这是滚动，让给原生手势
    if (e.pointerType !== 'mouse' || pressIndex < 0) {
      cancelPress()
      return
    }
    beginDrag(pressIndex)
    if (!dragging.value) return
  }

  lastX = e.clientX
  syncDrag()
}

function onPointerUp(e: PointerEvent) {
  if (e.pointerId !== pointerId) return
  window.clearTimeout(holdTimer)
  const was = dragging.value
  pointerId = null
  pressIndex = -1
  if (was) finishDrag()
}

function cancelPress() {
  window.clearTimeout(holdTimer)
  pressIndex = -1
  pointerId = null
}

/** 拖动期间挡住原生横滑：不 preventDefault 的话 pointermove 会被 pointercancel 掐断 */
function blockScroll(e: TouchEvent) {
  if (dragging.value) e.preventDefault()
}

function beginDrag(i: number) {
  window.clearTimeout(holdTimer)
  // 长按计时器可能在手指抬起之后才到，这时已经不该拿起
  if (pointerId === null || i < 0 || i >= draft.photos.length) return
  dragFrom.value = i
  dragTo.value = i
  dragDx.value = 0
  dragSettle.value = false
  tapBlockedUntil = Date.now() + 420
  // 入场动画带 fill，会压住内联的 transform；拿起时直接收掉，不留半截
  freshKeys.clear()
  haptic('select')

  const el = photoStrip.value?.querySelectorAll<HTMLElement>('.pcell')[i]
  if (el) {
    try {
      el.setPointerCapture(pointerId)
    } catch {
      /* 个别环境不支持捕获，退化成普通事件，手指别移出条外就行 */
    }
  }

  window.addEventListener('touchmove', blockScroll, { passive: false })
  // 指头在条外抬起、或事件被系统吞掉时，这里兜底把拖动收尾，避免卡片一直浮着
  window.addEventListener('pointerup', onWindowUp)
  window.addEventListener('pointercancel', onWindowUp)
  if (!scrollRaf) scrollRaf = requestAnimationFrame(edgeScroll)
}

function onWindowUp(e: PointerEvent) {
  if (e.pointerId !== pointerId || !dragging.value) return
  pointerId = null
  pressIndex = -1
  finishDrag()
}

/** 位移 → 目标位置。滚动也要算进去，否则贴边自动滚动时那张会「粘住」 */
function syncDrag() {
  const strip = photoStrip.value
  if (!strip || !dragging.value) return
  const dx = lastX - pressX + (strip.scrollLeft - scrollAtPress)
  dragDx.value = dx
  const max = draft.photos.length - 1
  dragTo.value = Math.min(max, Math.max(0, dragFrom.value + Math.round(dx / STEP)))
}

/** 拖到两头时自动把照片条带着走，不然第 12 张永远拖不到第 1 位 */
function edgeScroll() {
  scrollRaf = 0
  if (!dragging.value) return
  const strip = photoStrip.value
  if (strip) {
    const r = strip.getBoundingClientRect()
    let v = 0
    if (lastX < r.left + EDGE_ZONE) v = -((r.left + EDGE_ZONE - lastX) / EDGE_ZONE) * EDGE_SPEED
    else if (lastX > r.right - EDGE_ZONE) v = ((lastX - (r.right - EDGE_ZONE)) / EDGE_ZONE) * EDGE_SPEED
    if (v !== 0) {
      const before = strip.scrollLeft
      strip.scrollLeft = before + Math.max(-EDGE_SPEED, Math.min(EDGE_SPEED, v))
      if (strip.scrollLeft !== before) syncDrag()
    }
  }
  scrollRaf = requestAnimationFrame(edgeScroll)
}

function stopAutoScroll() {
  if (scrollRaf) {
    cancelAnimationFrame(scrollRaf)
    scrollRaf = 0
  }
  window.removeEventListener('touchmove', blockScroll)
  window.removeEventListener('pointerup', onWindowUp)
  window.removeEventListener('pointercancel', onWindowUp)
}

function finishDrag() {
  const from = dragFrom.value
  const to = dragTo.value
  stopAutoScroll()

  if (from === to) {
    dragDx.value = 0
    dragSettle.value = true
    window.setTimeout(clearDrag, 150)
    return
  }

  // 先让拿起的那张滑进目标格，再改数组：两件事分两帧，看不见位移
  dragSettle.value = true
  dragDx.value = (to - from) * STEP
  window.setTimeout(() => {
    const [p] = draft.photos.splice(from, 1)
    draft.photos.splice(to, 0, p)
    clearDrag()
    haptic('light')
  }, 170)
}

function clearDrag() {
  dragFrom.value = -1
  dragTo.value = -1
  dragDx.value = 0
  dragSettle.value = false
}

/** 拿起的那张跟手走，其余按目标位置让出空档 */
function cellStyle(i: number): Record<string, string> | undefined {
  const from = dragFrom.value
  if (from < 0) return undefined
  if (i === from) {
    const scale = dragSettle.value ? 1.03 : 1.07
    return { transform: `translate3d(${dragDx.value}px, 0, 0) scale(${scale})` }
  }
  const to = dragTo.value
  let shift = 0
  if (from < to && i > from && i <= to) shift = -STEP
  else if (to < from && i >= to && i < from) shift = STEP
  return shift ? { transform: `translate3d(${shift}px, 0, 0)` } : undefined
}

function useAtmosphere(id: string) {
  atmoOpen.value = false
  haptic('light')
  if (appendPhoto(atmosphereURL(id)) === 'full') toast(`一条记录最多 ${MAX_PHOTOS} 张照片`)
}

/** 从照片来源面板切到底图面板（错开一点，避免两个 Sheet 动画叠在一起） */
function gotoAtmosphere() {
  photoOpen.value = false
  window.setTimeout(() => {
    atmoOpen.value = true
  }, 170)
}

/* ---------------- 标签 ---------------- */

function addTag() {
  const t = newTag.value.trim()
  if (!t) return
  if (t.length > 15) {
    toast('标签最多 15 个字')
    return
  }
  if (!draft.tags.includes(t)) draft.tags.push(t)
  newTag.value = ''
}

function removeTag(t: string) {
  draft.tags = draft.tags.filter((x) => x !== t)
}

function quickTag(t: string) {
  if (!draft.tags.includes(t)) draft.tags.push(t)
}

/* ---------------- 保存 ---------------- */

/** 一条记录最多几段视频：每段 1MB 上下，再多备份包就不好搬了 */
const MAX_VIDEOS = 3

function removeVideo(i: number) {
  draft.videos.splice(i, 1)
}

/** 落盘当前草稿，不跳转。返回是否真的存了 */
function persist(): boolean {
  if (!draft.photos.length && !draft.text.trim() && !draft.videos.length) {
    toast('至少放一张照片，或写一句话')
    return false
  }
  const next: Rec = {
    ...draft,
    photos: [...draft.photos],
    videos: [...(draft.videos || [])],
    tags: [...draft.tags],
    date: pickerDate.value,
  }
  // 换了日期时要避免覆盖原日期的记录
  if (next.date !== key.value) {
    const target = byDate.value.get(next.date)
    if (target) {
      toast('目标日期已有记录，换一天试试')
      return false
    }
  }
  upsertRecord(next)
  return true
}

function save() {
  if (!persist()) return
  saved.value = true
  haptic('success')
  toast('已保存')
  router.replace('/day/' + pickerDate.value)
}

/**
 * 进魔法工坊前先把草稿落盘。
 *
 * 工坊要读当天记录里的照片来选图；草稿留在内存里的话，出来时这一页已经重建，
 * 没保存的文字就白写了。
 */
function goMagic() {
  if (dirty.value && !persist()) return
  saved.value = true
  router.push('/magic/' + key.value)
}

let leaving = false

async function guardLeave(): Promise<boolean> {
  if (saved.value || !dirty.value) return true
  const ok = await askConfirm({
    title: '放弃这次编辑？',
    message: '还没有保存的内容会丢失。',
    confirmText: '放弃',
    cancelText: '继续写',
    danger: true,
  })
  return ok
}

const offBack = onBack(() => {
  if (leaving) return false
  if (saved.value || !dirty.value) return false
  leaving = true
  void guardLeave().then((ok) => {
    if (ok) router.back()
    leaving = false
  })
  return true
})

onBeforeUnmount(() => {
  offBack()
  window.clearTimeout(holdTimer)
  window.clearTimeout(revealTimer)
  stopAutoScroll()
})
</script>

<template>
  <div class="screen">
    <AppBar :title="existing ? '编辑记录' : '写一条记录'">
      <template #left>
        <button class="txt press" @click="guardLeave().then((ok) => ok && router.back())">取消</button>
        <button class="magic press" aria-label="魔法工坊" @click="goMagic">
          <Icon name="sparkle" :size="17" />
        </button>
      </template>
      <template #right>
        <button class="save press" @click="save">保存</button>
      </template>
    </AppBar>

    <div class="scroll">
      <!-- 日期 -->
      <button class="datebar press" @click="dateOpen = true">
        <b class="num">{{ String(fromKey(pickerDate).getDate()).padStart(2, '0') }}</b>
        <div class="db-txt">
          <span class="db1 num">
            {{ fromKey(pickerDate).getFullYear() }} 年
            {{ String(fromKey(pickerDate).getMonth() + 1).padStart(2, '0') }} 月
          </span>
          <span class="db2">{{ weekdayCN(pickerDate) }} · {{ relativeCN(pickerDate) }}</span>
        </div>
        <Icon name="down" :size="15" />
      </button>

      <!-- 照片 -->
      <section class="pt-sec">
        <header class="sec-hd">
          <h2>
            照片
            <em v-if="draft.photos.length" class="sec-n num">{{ draft.photos.length }}</em>
          </h2>
          <button v-if="draft.photos.length" class="add-more press" :disabled="busy" @click="addPhoto">
            <Icon :name="busy ? 'clock' : 'plus'" :size="13" :stroke="2.2" :class="{ spin: busy }" />
            <span>{{ busy ? addLabel : '添加' }}</span>
          </button>
        </header>
        <div
          ref="photoStrip"
          class="photos"
          :class="{ sorting: dragging }"
          @pointermove="onPointerMove"
          @pointerup="onPointerUp"
          @pointercancel="onPointerUp"
        >
          <div
            v-for="(p, i) in draft.photos"
            :key="fingerprint(p)"
            class="pcell"
            :class="{
              fresh: freshKeys.has(fingerprint(p)),
              lift: dragFrom === i,
              settle: dragSettle,
              gap: dragging && dragFrom !== i,
            }"
            :style="cellStyle(i)"
            @pointerdown="onPointerDown($event, i)"
            @animationend="freshKeys.delete(fingerprint(p))"
          >
            <img :src="p" alt="" draggable="false" @click="setMain(i)" />
            <button class="rm press" :aria-label="`删除第 ${i + 1} 张`" @click="removePhoto(i)">
              <Icon name="close" :size="10" :stroke="2.6" />
            </button>
            <span v-if="i === 0 && draft.photos.length > 1 && !dragging" class="main-tag">封面</span>
          </div>
          <!-- 加号格常驻在末尾：加完一张接着点，就是「连续添加」 -->
          <button
            v-if="!atLimit"
            class="padd press"
            :class="{ lone: !draft.photos.length }"
            :disabled="busy"
            @click="addPhoto"
          >
            <span class="padd-ic" :class="{ spin: busy }">
              <Icon
                :name="busy ? 'clock' : draft.photos.length ? 'plus' : 'camera'"
                :size="draft.photos.length ? 19 : 23"
              />
            </span>
            <span class="padd-t">{{ addLabel }}</span>
          </button>
        </div>
        <input ref="fileInput" type="file" accept="image/*" multiple class="file-in" @change="onFiles" />
        <div class="photo-foot">
          <button class="demo-link press" @click="atmoOpen = true">
            {{ draft.photos.length ? '换一张氛围底图' : '用一张氛围底图' }}
          </button>
          <span v-if="draft.photos.length > 1" class="drag-tip">长按照片可拖动排序</span>
        </div>
      </section>

      <!-- 魔法工坊生成的视频 -->
      <section v-if="draft.videos.length" class="pt-sec">
        <header class="sec-hd">
          <h2>
            视频
            <em class="sec-n num">{{ draft.videos.length }}</em>
          </h2>
          <button class="add-more press" @click="goMagic">
            <Icon name="sparkle" :size="13" :stroke="2.2" />
            <span>再做一段</span>
          </button>
        </header>
        <div class="vids">
          <div v-for="(v, i) in draft.videos" :key="fingerprint(v)" class="vcell">
            <video :src="v" muted loop autoplay playsinline preload="metadata" />
            <button class="rm press" :aria-label="`删除第 ${i + 1} 段视频`" @click="removeVideo(i)">
              <Icon name="close" :size="10" :stroke="2.6" />
            </button>
          </div>
        </div>
      </section>

      <!-- 正文 -->
      <section class="editor">
        <textarea
          v-model="draft.text"
          class="ta"
          rows="6"
          maxlength="5000"
          placeholder="今天发生了什么？"
        />
        <div class="ta-foot">
          <span class="num">{{ charCount }}</span>
        </div>
      </section>

      <!-- 元信息 -->
      <section class="meta">
        <button class="row press" @click="moodOpen = true">
          <span class="rl">心情</span>
          <span class="rv" :class="{ on: !!draft.mood }">
            <Glyph v-if="draft.mood" kind="mood" :name="draft.mood" :size="16" />
            {{ moodLabel ? moodLabel.label : '未选择' }}
          </span>
          <Icon name="right" :size="14" />
        </button>
        <button class="row press" @click="weatherOpen = true">
          <span class="rl">天气</span>
          <span class="rv" :class="{ on: !!draft.weather }">
            <Glyph v-if="draft.weather" kind="weather" :name="draft.weather" :size="16" />
            {{ weatherLabel ? weatherLabel.label : '未选择' }}
          </span>
          <Icon name="right" :size="14" />
        </button>
        <div class="row">
          <span class="rl">地点</span>
          <input v-model="draft.location" maxlength="20" class="ri" placeholder="选填，例如 苏州 · 平江路" />
        </div>
        <button class="row press" @click="draft.starred = !draft.starred">
          <span class="rl">标记为高光</span>
          <span class="rv" :class="{ on: draft.starred }">
            <Icon name="star" :size="16" :fill="draft.starred" />{{ draft.starred ? '已标记' : '未标记' }}
          </span>
          <Icon name="right" :size="14" />
        </button>
      </section>

      <!-- 标签 -->
      <section class="tagsec">
        <header class="sec-hd">
          <h2>标签</h2>
          <button class="sec-act press" @click="tagOpen = true">添加</button>
        </header>
        <div v-if="draft.tags.length" class="taglist">
          <button v-for="t in draft.tags" :key="t" class="tchip press" @click="removeTag(t)">
            #{{ t }} <i>×</i>
          </button>
        </div>
      </section>

      <div style="height: 40px" />
    </div>

    <!-- 心情 -->
    <!-- 照片来源：应用内自绘，按钮大、热区足，不依赖系统/插件的小弹层 -->
    <Sheet :open="photoOpen" title="添加照片" @close="photoOpen = false">
      <div class="src-body">
        <div class="src-list">
          <button class="src press" @click="pickFrom('camera')">
            <span class="src-ic hot"><Icon name="camera" :size="21" /></span>
            <span class="src-tx">
              <b>拍一张</b>
            </span>
            <Icon name="right" :size="14" class="src-ar" />
          </button>
          <button class="src press" @click="pickFrom('album')">
            <span class="src-ic"><Icon name="image" :size="21" /></span>
            <span class="src-tx">
              <b>从相册选择</b>
            </span>
            <Icon name="right" :size="14" class="src-ar" />
          </button>
          <button class="src press" @click="gotoAtmosphere">
            <span class="src-ic"><Icon name="sparkle" :size="20" /></span>
            <span class="src-tx">
              <b>用一张氛围底图</b>
            </span>
            <Icon name="right" :size="14" class="src-ar" />
          </button>
        </div>
      </div>
    </Sheet>

    <!-- 氛围底图 -->
    <Sheet :open="atmoOpen" title="挑一张底图" @close="atmoOpen = false">
      <div class="atmo-body">
        <div class="atmo-grid">
          <button
            v-for="a in ATMOSPHERES"
            :key="a.id"
            class="atmo press"
            @click="useAtmosphere(a.id)"
          >
            <img
              v-if="!atmoFailed[a.id]"
              :src="atmosphereURL(a.id)"
              :alt="a.name"
              @error="atmoFailed[a.id] = true"
            />
            <div v-else class="atmo-svg" v-html="atmosphereSVG(a.id)" />
            <span>{{ a.name }}</span>
          </button>
        </div>
      </div>
    </Sheet>

    <Sheet :open="moodOpen" title="此刻的心情" @close="moodOpen = false">
      <div class="grid-opts">
        <button
          v-for="m in MOODS"
          :key="m.key"
          class="gopt press"
          :class="{ on: draft.mood === m.key }"
          @click="draft.mood = draft.mood === m.key ? '' : m.key; moodOpen = false"
        >
          <Glyph kind="mood" :name="m.key" :size="24" />
          <span>{{ m.label }}</span>
        </button>
      </div>
    </Sheet>

    <!-- 天气 -->
    <Sheet :open="weatherOpen" title="今天的天气" @close="weatherOpen = false">
      <div class="grid-opts">
        <button
          v-for="w in WEATHERS"
          :key="w.key"
          class="gopt press"
          :class="{ on: draft.weather === w.key }"
          @click="draft.weather = draft.weather === w.key ? '' : w.key; weatherOpen = false"
        >
          <Glyph kind="weather" :name="w.key" :size="24" />
          <span>{{ w.label }}</span>
        </button>
      </div>
    </Sheet>

    <!-- 日期 -->
    <Sheet :open="dateOpen" title="选择日期" @close="dateOpen = false">
      <div class="datepick">
        <input v-model="pickerDate" type="date" class="dp-input" :max="todayKey()" />
        <button class="btn-solid full press" @click="dateOpen = false">确定</button>
      </div>
    </Sheet>

    <!-- 权限说明 -->
    <Sheet :open="permOpen" title="关于相机与相册" @close="permOpen = false">
      <div class="perm">
        <p class="perm-t">接下来会打开系统的「拍照 / 从相册选择」。</p>
        <ul>
          <li>只读取你主动选中的那张照片；</li>
          <li>照片会被压缩后保存在本机，不上传；</li>
          <li>应用不发起任何网络请求，照片不会离开这台设备。</li>
        </ul>
        <div class="perm-acts">
          <button class="btn-ghost press" @click="permOpen = false">先不用</button>
          <button class="btn-solid press" @click="confirmPermission">继续</button>
        </div>
      </div>
    </Sheet>

    <!-- 添加标签 -->
    <Sheet :open="tagOpen" title="添加标签" @close="tagOpen = false">
      <div class="tag-form">
        <input
          v-model="newTag"
          class="tag-in"
          placeholder="例如：旅行、家人、秋天"
          maxlength="15"
          @keyup.enter="addTag"
        />
        <div class="tag-quick">
          <button v-for="t in allTags.slice(0, 10)" :key="t.name" class="q press" @click="quickTag(t.name)">
            #{{ t.name }}
          </button>
        </div>
        <button class="btn-solid full press" @click="addTag">加入这条记录</button>
      </div>
    </Sheet>
  </div>
</template>

<style scoped>
.txt {
  padding: 0 10px;
  height: 34px;
  font-size: 13px;
  color: var(--ink-2);
}
.save {
  height: 32px;
  padding: 0 15px;
  margin-right: 6px;
  border-radius: var(--r-pill);
  background: var(--accent);
  color: var(--on-accent);
  font-size: 13px;
  font-weight: 600;
}
/* 魔法按钮：放在左上角「取消」旁边，琥珀色一眼能认出来 */
.magic {
  width: 34px;
  height: 34px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  color: var(--accent);
  background: var(--accent-wash);
}

/* 视频 */
.vids {
  display: flex;
  gap: 8px;
  padding: 0 16px;
  overflow-x: auto;
  scrollbar-width: none;
}
.vids::-webkit-scrollbar {
  display: none;
}
.vcell {
  position: relative;
  flex: none;
  width: 92px;
  height: 108px;
  border-radius: var(--r-md);
  overflow: hidden;
  background: var(--surface-2);
}
.vcell video {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

/* 日期 */
.datebar {
  display: flex;
  align-items: center;
  gap: 12px;
  width: calc(100% - 32px);
  margin: 6px 16px 0;
  padding: 12px 14px;
  border-radius: var(--r-lg);
  background: var(--surface);
  box-shadow: var(--shadow-1);
  text-align: left;
}
.datebar b {
  font-size: 26px;
  font-weight: 600;
  line-height: 1;
  letter-spacing: -0.04em;
  color: var(--accent);
}
.db-txt {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.db1 {
  font-size: 12px;
  font-weight: 600;
  color: var(--ink);
  letter-spacing: 0.04em;
}
.db2 {
  font-size: 10.5px;
  color: var(--ink-3);
}
.datebar > svg {
  color: var(--ink-4);
}

/* 照片 */
.pt-sec {
  position: relative;
  margin-top: 20px;
}
.sec-hd {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 16px;
  margin-bottom: 10px;
}
.sec-hd h2 {
  margin: 0;
  font-size: 13px;
  font-weight: 600;
  color: var(--ink);
}
/* 张数徽标：多图之后，一眼知道这条记了几张 */
.sec-n {
  display: inline-grid;
  place-items: center;
  min-width: 17px;
  height: 17px;
  margin-left: 5px;
  padding: 0 5px;
  border-radius: 9px;
  background: var(--accent-wash);
  color: var(--accent);
  font-size: 10px;
  font-style: normal;
  font-weight: 600;
  vertical-align: 1px;
}
.sec-tip {
  font-size: 10px;
  color: var(--ink-4);
}
.sec-act {
  font-size: 11.5px;
  color: var(--accent);
  font-weight: 600;
}
/* 常驻入口：照片再多也不用滑到末尾去找「添加」 */
.add-more {
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: 3px;
  height: 32px;
  padding: 0 12px 0 9px;
  border-radius: var(--r-pill);
  background: var(--accent-wash);
  color: var(--accent);
  font-size: 11.5px;
  font-weight: 600;
  letter-spacing: 0.02em;
}
/* 视觉 32px 高，热区补到 46px，手指不容易点空 */
.add-more::after {
  content: '';
  position: absolute;
  inset: -7px -6px;
}
.add-more:disabled {
  opacity: 0.55;
}
.photos {
  display: flex;
  gap: 8px;
  overflow-x: auto;
  /* 上下留出余量：拿起的那张会放大并投影，滚动容器不裁掉它才像「浮起来」 */
  padding: 14px 16px 18px;
  margin: -14px 0 -14px;
  scrollbar-width: none;
  -webkit-overflow-scrolling: touch;
}
.photos::-webkit-scrollbar {
  display: none;
}
.pcell {
  position: relative;
  flex: none;
  width: 92px;
  height: 108px;
  border-radius: var(--r-md);
  overflow: hidden;
  background: var(--surface-2);
  /* 长按照片不该弹出「保存图片」菜单，也不该选中文字 */
  -webkit-touch-callout: none;
  user-select: none;
}
/* 只有排序时才给位移加过渡：让位的几张滑过去，松手那一刻整批归位不会有动画残留 */
.photos.sorting .pcell {
  transition:
    transform 0.2s cubic-bezier(0.22, 0.9, 0.28, 1),
    opacity 0.2s ease;
}
/* 拿起的那张必须完全跟手，有过渡就会拖影 */
.photos.sorting .pcell.lift {
  z-index: 6;
  transition: none;
  opacity: 1;
  cursor: grabbing;
  box-shadow:
    0 14px 26px rgba(0, 0, 0, 0.32),
    0 2px 6px rgba(0, 0, 0, 0.18);
}
/* 松手后滑进目标格，这一小段要过渡 */
.photos.sorting .pcell.lift.settle {
  transition: transform 0.17s cubic-bezier(0.2, 0.85, 0.3, 1);
}
/* 其余几张压暗半档，视线自然落在被拖的那张上 */
.photos.sorting .pcell.gap {
  opacity: 0.6;
}
/* 新加进来的一张轻轻弹一下，告诉用户「这张进来了」 */
.pcell.fresh {
  animation: pop-in 0.3s cubic-bezier(0.22, 0.9, 0.28, 1) both;
}
@keyframes pop-in {
  from {
    opacity: 0;
    transform: scale(0.84);
  }
  to {
    opacity: 1;
    transform: scale(1);
  }
}
.pcell img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  -webkit-user-drag: none;
}
.rm {
  position: absolute;
  top: 0;
  right: 0;
  width: 36px;
  height: 36px;
  display: grid;
  place-items: center;
  color: #fff;
}
.rm::before {
  content: '';
  position: absolute;
  inset: 8px;
  border-radius: 50%;
  background: rgba(0, 0, 0, 0.5);
  backdrop-filter: blur(4px);
}
.rm :deep(svg) {
  position: relative;
  z-index: 1;
}
.main-tag {
  position: absolute;
  left: 5px;
  bottom: 5px;
  font-size: 9px;
  color: #fff;
  background: var(--accent);
  padding: 2px 6px;
  border-radius: 4px;
  letter-spacing: 0.04em;
}
/* 添加格：跟照片同尺寸贴在末尾；一张都没有时放宽一点，当主入口
   92×108 仍远超 44px 触控下限，虚线用主色描边，第一眼就能看到 */
.padd {
  flex: none;
  width: 92px;
  height: 108px;
  border-radius: var(--r-md);
  border: 1.5px dashed var(--accent);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 7px;
  color: var(--accent);
  background: var(--accent-wash);
}
.padd.lone {
  width: 104px;
  gap: 8px;
}
.padd:disabled {
  opacity: 0.6;
}
.padd-ic {
  width: 38px;
  height: 38px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  background: var(--surface);
  box-shadow: var(--shadow-1);
}
.padd-t {
  font-size: 10.5px;
  font-weight: 600;
  letter-spacing: 0.02em;
  white-space: nowrap;
}
/* 取图期间转一下，明确告诉用户「在等系统相册/相机」 */
.spin {
  animation: spin 1.1s linear infinite;
}
@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}
/* 文件选择框：不能 display:none，否则部分 WebView 无法用 JS 触发 */
.file-in {
  position: absolute;
  width: 1px;
  height: 1px;
  opacity: 0;
  pointer-events: none;
}
.demo-link {
  display: block;
  margin: 0;
  padding: 8px 2px;
  font-size: 11.5px;
  color: var(--accent);
  letter-spacing: 0.02em;
  text-align: left;
}
/* 底图入口和排序提示同一行：左边是动作，右边是说明，互不抢 */
.photo-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin: 6px 16px 0;
}
.drag-tip {
  flex: none;
  font-size: 10px;
  color: var(--ink-4);
  letter-spacing: 0.02em;
  animation: tip-in 0.35s ease both;
}
@keyframes tip-in {
  from {
    opacity: 0;
    transform: translateY(-2px);
  }
  to {
    opacity: 1;
    transform: none;
  }
}

/* 照片来源面板 */
.src-body {
  padding: 2px 16px 20px;
}
.src-list {
  display: flex;
  flex-direction: column;
  gap: 9px;
}
.src {
  display: flex;
  align-items: center;
  gap: 13px;
  width: 100%;
  min-height: 68px;
  padding: 12px 14px;
  border-radius: var(--r-lg);
  background: var(--surface-2);
  text-align: left;
}
.src-ic {
  flex: none;
  width: 42px;
  height: 42px;
  border-radius: 13px;
  display: grid;
  place-items: center;
  background: var(--surface);
  color: var(--ink-2);
  box-shadow: var(--shadow-1);
}
.src-ic.hot {
  background: var(--accent);
  color: var(--on-accent);
  box-shadow: 0 4px 12px -4px var(--accent);
}
.src-tx {
  flex: 1;
  min-width: 0;
}
.src-tx b {
  font-size: 15px;
  font-weight: 600;
  color: var(--ink);
  letter-spacing: -0.01em;
}
.src-ar {
  flex: none;
  color: var(--ink-4);
}

.atmo-body {
  padding: 10px 16px 22px;
}
.atmo-grid {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 10px;
}
.atmo {
  display: flex;
  flex-direction: column;
  gap: 7px;
  padding: 0;
}
.atmo img {
  width: 100%;
  aspect-ratio: 3 / 4;
  object-fit: cover;
  border-radius: 11px;
  display: block;
  background: var(--surface-2);
  box-shadow: var(--shadow-1);
}
.atmo-svg {
  width: 100%;
  aspect-ratio: 3 / 4;
  border-radius: 11px;
  overflow: hidden;
  background: var(--surface-2);
  box-shadow: var(--shadow-1);
}
.atmo-svg :deep(svg) {
  width: 100%;
  height: 100%;
  display: block;
}
.atmo span {
  font-size: 10.5px;
  color: var(--ink-3);
  text-align: center;
  letter-spacing: 0.04em;
}

/* 正文 */
.editor {
  margin: 22px 16px 0;
  padding: 16px 16px 10px;
  border-radius: var(--r-lg);
  background: var(--surface);
  box-shadow: var(--shadow-1);
}
.ta {
  width: 100%;
  min-height: 150px;
  font-family: var(--font-read);
  font-size: 15.5px;
  line-height: 1.95;
  color: var(--ink);
}
.ta::placeholder {
  color: var(--ink-4);
}
.ta-foot {
  display: flex;
  justify-content: flex-end;
  font-size: 10px;
  color: var(--ink-4);
  padding-top: 4px;
}

/* 元信息 */
.meta {
  margin: 14px 16px 0;
  padding: 2px 14px;
  border-radius: var(--r-lg);
  background: var(--surface);
  box-shadow: var(--shadow-1);
}
.row {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  min-height: 50px;
  border-bottom: 1px solid var(--line-soft);
  text-align: left;
  color: var(--ink);
  background: none;
}
.row:last-child {
  border-bottom: 0;
}
.rl {
  flex: 1;
  font-size: 13px;
}
.rv {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 12.5px;
  color: var(--ink-4);
}
.rv.on {
  color: var(--accent);
}
.row > svg {
  color: var(--ink-4);
}
.ri {
  flex: 1.5;
  text-align: right;
  font-size: 12.5px;
  color: var(--ink-2);
}
.ri::placeholder {
  color: var(--ink-4);
}

/* 标签 */
.tagsec {
  margin-top: 20px;
}
.taglist {
  display: flex;
  flex-wrap: wrap;
  gap: 7px;
  padding: 0 16px;
}
.tchip {
  height: 30px;
  padding: 0 11px;
  border-radius: var(--r-pill);
  background: var(--accent-wash);
  color: var(--accent);
  font-size: 12px;
}
.tchip i {
  font-style: normal;
  opacity: 0.55;
  margin-left: 3px;
}
/* 弹层 */
.grid-opts {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 8px;
  padding: 4px 16px 16px;
}
.gopt {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 7px;
  padding: 15px 0;
  border-radius: var(--r-md);
  background: var(--surface-2);
  color: var(--ink-2);
  font-size: 11.5px;
}
.gopt.on {
  background: var(--accent-wash);
  color: var(--accent);
  box-shadow: inset 0 0 0 1px var(--accent);
}

.datepick {
  padding: 6px 18px 20px;
}
.dp-input {
  width: 100%;
  height: 50px;
  padding: 0 14px;
  border-radius: var(--r-md);
  background: var(--surface-2);
  font-size: 15px;
  color: var(--ink);
}
.full {
  width: 100%;
}

.perm {
  padding: 6px 20px 20px;
}
.perm-t {
  margin: 0 0 10px;
  font-size: 13.5px;
  color: var(--ink);
}
.perm ul {
  margin: 0;
  padding-left: 18px;
  list-style: disc;
  color: var(--ink-3);
  font-size: 12px;
  line-height: 2;
}
.perm-acts {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 9px;
  margin-top: 20px;
}

.tag-form {
  padding: 4px 18px 18px;
}
.tag-in {
  width: 100%;
  height: 46px;
  padding: 0 14px;
  border-radius: var(--r-md);
  background: var(--surface-2);
  font-size: 14px;
  color: var(--ink);
}
.tag-in::placeholder {
  color: var(--ink-4);
}
.tag-quick {
  display: flex;
  flex-wrap: wrap;
  gap: 7px;
  margin: 12px 0 18px;
}
.q {
  height: 28px;
  padding: 0 11px;
  border-radius: var(--r-pill);
  background: var(--surface-2);
  font-size: 11.5px;
  color: var(--ink-2);
}
</style>
