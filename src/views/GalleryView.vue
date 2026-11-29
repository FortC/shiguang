<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import AppBar from '@/components/AppBar.vue'
import Icon from '@/components/Icon.vue'
import Sheet from '@/components/Sheet.vue'
import PhotoViewer from '@/components/PhotoViewer.vue'
import { usePinch } from '@/lib/gesture'
import {
  addTagToRecords,
  allPhotos,
  allTags,
  byDate,
  deleteRecords,
  restoreRecords,
  state,
  stats,
} from '@/stores/app'
import { MONTH_CN, fromKey } from '@/lib/date'
import { toast, snack } from '@/lib/toast'
import { haptic, onBack, saveImage, shareImage } from '@/lib/native'
import { askConfirm } from '@/lib/dialog'
import { renderCollage } from '@/lib/collage'
import { lsGetNumber, lsSet } from '@/lib/storage'

const route = useRoute()
const router = useRouter()

/* ---------------- 布局 ---------------- */

/* 列数偏好：键名由 lib/storage 统一加前缀，旧前缀里的值会自动搬过来 */
const cols = ref<number>(lsGetNumber('wallCols', 3))
watch(cols, (v) => lsSet('wallCols', String(v)))

const mode = ref<'all' | 'star' | 'text'>('all')
const tag = ref<string>(String(route.query.tag || ''))

function setTag(t: string) {
  tag.value = t
  haptic('select')
  router.replace({ query: t ? { tag: t } : {} })
}

/* ---------------- 数据 ---------------- */

const filtered = computed(() => {
  let list = allPhotos.value
  if (mode.value === 'star') list = list.filter((p) => byDate.value.get(p.date)?.starred)
  else if (mode.value === 'text') list = list.filter((p) => (byDate.value.get(p.date)?.text || '').length > 0)
  if (tag.value) list = list.filter((p) => byDate.value.get(p.date)?.tags.includes(tag.value))
  return list
})

const groups = computed(() => {
  const m = new Map<string, typeof filtered.value>()
  for (const p of filtered.value) {
    const k = p.date.slice(0, 7)
    if (!m.has(k)) m.set(k, [])
    m.get(k)!.push(p)
  }
  return [...m.entries()].map(([k, list]) => ({
    key: k,
    label: `${Number(k.slice(0, 4))} 年 ${MONTH_CN[Number(k.slice(5, 7)) - 1]}`,
    list,
  }))
})

/* ---------------- 原图查看 ---------------- */
/* 相册里点开的应该是这张照片本身，而不是它所属那天的日记页 */

const viewerOpen = ref(false)
const viewerIndex = ref(0)

const viewerItems = computed(() => filtered.value.map((p) => ({ src: p.src, date: p.date })))

function openPhoto(id: string) {
  if (selecting.value) {
    toggle(id)
    return
  }
  const i = filtered.value.findIndex((p) => p.id === id)
  if (i < 0) return
  viewerIndex.value = i
  viewerOpen.value = true
  haptic('light')
}

/* ---------------- 多选 ---------------- */

const selecting = ref(false)
const selected = ref<string[]>([])

function enterSelect(key?: string) {
  haptic('select')
  selecting.value = true
  if (key && !selected.value.includes(key)) selected.value = [...selected.value, key]
}

function toggle(key: string) {
  if (!selecting.value) return
  haptic('light')
  selected.value = selected.value.includes(key)
    ? selected.value.filter((k) => k !== key)
    : [...selected.value, key]
}

function exitSelect() {
  selecting.value = false
  selected.value = []
}

function selectAllVisible() {
  haptic('select')
  selected.value = filtered.value.map((p) => p.id)
}

const selectedItems = computed(() => {
  const set = new Set(selected.value)
  return allPhotos.value.filter((p) => set.has(p.id))
})

const selectedDates = computed(() => [...new Set(selectedItems.value.map((p) => p.date))])

async function batchDelete() {
  const n = selectedDates.value.length
  if (!n) return
  const ok = await askConfirm({
    title: `删除 ${n} 天的记录？`,
    message: '这些天的照片和文字都会被删除，可以在 5 秒内撤销。',
    confirmText: '删除',
    danger: true,
  })
  if (!ok) return
  const ids = [...new Set(selectedDates.value.map((d) => byDate.value.get(d)?.id).filter((x): x is string => !!x))]
  const removed = deleteRecords(ids)
  exitSelect()
  haptic('success')
  snack(`已删除 ${removed.length} 天记录`, '撤销', () => {
    restoreRecords(removed)
    toast('已恢复')
  })
}

const tagSheet = ref(false)
const tagInput = ref('')

function batchTag() {
  tagSheet.value = true
  tagInput.value = ''
}

function applyTag() {
  const t = tagInput.value.trim()
  if (!t) return
  const ids = [...new Set(selectedDates.value.map((d) => byDate.value.get(d)?.id).filter((x): x is string => !!x))]
  addTagToRecords(ids, t)
  tagSheet.value = false
  exitSelect()
  haptic('success')
  toast(`已给 ${ids.length} 天加上 #${t}`)
}

/* ---------------- 拼图长图 ---------------- */

const building = ref(false)

async function batchCollage() {
  if (!selected.value.length) return
  building.value = true
  try {
    const srcs = selected.value
      .map((id) => filtered.value.find((p) => p.id === id)?.src)
      .filter((s): s is string => !!s)
    if (srcs.length > 60) {
      const ok = await askConfirm({
        title: '图片有点多',
        message: `${srcs.length} 张图拼成一张长图会很大（超过 20MB），建议一次不超过 60 张。仍然继续吗？`,
        confirmText: '继续',
      })
      if (!ok) return
    }
    const dates = selectedDates.value.sort()
    const title = dates.length ? `${dates[0].replace(/-/g, '.')} — ${dates[dates.length - 1].replace(/-/g, '.')}` : ''
    const dataURL = await renderCollage(srcs, {
      title,
      subtitle: `${srcs.length} 张照片 · ${dates.length} 天`,
      watermark: state.settings.watermark,
      signature: state.settings.signature || '拾光',
    })
    const name = `拾光-拼图-${dates[0] || 'today'}.jpg`
    const r = await saveImage(dataURL, name)
    if (r === 'saved') toast('已保存到相册')
    else if (r === 'shared') toast('已打开分享面板')
    else await shareImage(dataURL, name)
    exitSelect()
  } catch {
    toast('生成失败，换几张图再试试')
  } finally {
    building.value = false
  }
}

/* ---------------- 捏合调密度 ---------------- */

const gridEl = ref<HTMLElement | null>(null)
usePinch(gridEl, (scale) => {
  if (scale > 1.12) {
    cols.value = cols.value === 3 ? 6 : 9
    haptic('light')
    toast(`${cols.value} 列`)
  } else if (scale < 0.9) {
    cols.value = cols.value === 9 ? 6 : 3
    haptic('light')
    toast(`${cols.value} 列`)
  }
})

/* 长按进入多选：每个格子上挂一个共享定时器 */
let lpTimer: number | undefined

function startLP(id: string) {
  window.clearTimeout(lpTimer)
  lpTimer = window.setTimeout(() => {
    if (!selecting.value) enterSelect(id)
  }, 460)
}

function cancelLP() {
  window.clearTimeout(lpTimer)
}

onBeforeUnmount(() => window.clearTimeout(lpTimer))

/* ---------------- 屏保 ---------------- */

const screensaver = ref(false)
const ssIdx = ref(0)
let ssTimer: number | undefined
let offSSBack: (() => void) | null = null

function startSS() {
  if (!filtered.value.length) return
  screensaver.value = true
  ssIdx.value = 0
  offSSBack?.()
  offSSBack = onBack(() => {
    stopSS()
    return true
  })
  ssTimer = window.setInterval(() => {
    if (!filtered.value.length) {
      stopSS()
      return
    }
    ssIdx.value = (ssIdx.value + 1) % filtered.value.length
  }, 3400)
}
function stopSS() {
  screensaver.value = false
  window.clearInterval(ssTimer)
  offSSBack?.()
  offSSBack = null
}
onBeforeUnmount(() => {
  window.clearInterval(ssTimer)
  offSSBack?.()
})

const ssPhoto = computed(() => filtered.value[ssIdx.value])

const moreOpen = ref(false)
</script>

<template>
  <div class="screen">
    <!-- 选择模式头部 -->
    <AppBar v-if="selecting" :title="`已选 ${selected.length} 张`">
      <template #left>
        <button class="txt press" @click="exitSelect">取消</button>
      </template>
      <template #right>
        <button class="txt press" @click="selectAllVisible">全选</button>
      </template>
    </AppBar>

    <AppBar v-else transparent>
      <template #left><span class="brand">相册</span></template>
      <template #right>
        <button class="ib press" aria-label="设置" @click="moreOpen = true"><Icon name="layout" :size="19" /></button>
      </template>
    </AppBar>

    <div class="scroll">
      <header class="lead">
        <h1 class="lead-t num">{{ filtered.length }}<span>张照片</span></h1>
        <p class="lead-s">{{ stats.days }} 天 · {{ stats.months }} 个月</p>
      </header>

      <div class="filters">
        <button class="f press" :class="{ on: mode === 'all' && !tag }" @click="mode = 'all'; setTag('')">全部</button>
        <button class="f press" :class="{ on: mode === 'star' }" @click="mode = 'star'; setTag('')">收藏</button>
        <button class="f press" :class="{ on: mode === 'text' }" @click="mode = 'text'; setTag('')">有文字</button>
        <span v-if="allTags.length" class="fdiv" />
        <button
          v-for="t in allTags.slice(0, 10)"
          :key="t.name"
          class="f press"
          :class="{ on: tag === t.name }"
          @click="setTag(t.name)"
        >
          #{{ t.name }}
        </button>
      </div>

      <div v-if="!filtered.length" class="none">
        <Icon name="image" :size="26" />
        <p>这里还空着</p>
        <button class="btn-ghost press" @click="router.push('/today')">去记录今天</button>
      </div>

      <div ref="gridEl" class="grid-wrap">
        <div v-for="g in groups" :key="g.key" class="grp">
          <div class="gh">
            <span>{{ g.label }}</span>
            <i />
            <b class="num">{{ g.list.length }}</b>
          </div>
          <div class="wall" :style="{ gridTemplateColumns: `repeat(${cols}, 1fr)` }">
            <button
              v-for="p in g.list"
              :key="p.id"
              class="cell press"
              :class="{ sel: selected.includes(p.id) }"
              @click="openPhoto(p.id)"
              @touchstart="startLP(p.id)"
              @touchmove="cancelLP"
              @touchend="cancelLP"
              @touchcancel="cancelLP"
            >
              <img :src="p.src" alt="" loading="lazy" decoding="async" />
              <span v-if="cols <= 3" class="cd num">{{ Number(p.date.slice(-2)) }}</span>
              <span v-if="selecting" class="tick" :class="{ on: selected.includes(p.id) }">
                <Icon v-if="selected.includes(p.id)" name="check" :size="11" :stroke="2.6" />
              </span>
            </button>
          </div>
        </div>
      </div>

      <div style="height: 96px" />
    </div>

    <!-- 选中操作条 -->
    <transition name="bar">
      <div v-if="selecting" class="selbar">
        <button class="sb press" :disabled="!selected.length || building" @click="batchCollage">
          <Icon name="layout" :size="18" />
          <span>{{ building ? '生成中' : '拼长图' }}</span>
        </button>
        <button class="sb press" :disabled="!selected.length" @click="batchTag">
          <Icon name="tag" :size="18" /><span>加标签</span>
        </button>
        <button class="sb danger press" :disabled="!selected.length" @click="batchDelete">
          <Icon name="trash" :size="18" /><span>删除</span>
        </button>
      </div>
    </transition>

    <!-- 屏保 -->
    <Teleport to=".viewport" v-if="screensaver">
      <div class="ss" @click="stopSS">
        <transition name="ssf" mode="out-in">
          <img v-if="ssPhoto" :key="ssPhoto.id" :src="ssPhoto.src" class="ssimg" alt="" />
        </transition>
        <div v-if="ssPhoto" class="ss-meta">
          <span class="num">
            {{ fromKey(ssPhoto.date).getFullYear() }}.{{ String(fromKey(ssPhoto.date).getMonth() + 1).padStart(2, '0') }}.{{ String(fromKey(ssPhoto.date).getDate()).padStart(2, '0') }}
          </span>
          <i>{{ ssIdx + 1 }} / {{ filtered.length }}</i>
        </div>
      </div>
    </Teleport>

    <!-- 设置 -->
    <Sheet :open="moreOpen" title="相册设置" @close="moreOpen = false">
      <div class="sb-wrap">
        <p class="sb-t">排列密度</p>
        <div class="dens">
          <button v-for="n in [3, 6, 9]" :key="n" class="dbtn press" :class="{ on: cols === n }" @click="cols = n">
            <span class="dnum num">{{ n }}</span>
            <span class="dlbl">列</span>
          </button>
        </div>
        <div class="hair" style="margin: 16px 0" />
        <button class="srow press" @click="moreOpen = false; startSS()">
          <Icon name="sparkle" :size="18" />
          <span>幻灯模式 · 自动轮播</span>
          <Icon name="right" :size="14" />
        </button>
        <button class="srow press" @click="moreOpen = false; enterSelect()">
          <Icon name="select" :size="18" />
          <span>批量选择</span>
          <Icon name="right" :size="14" />
        </button>
      </div>
    </Sheet>

    <!-- 加标签 -->
    <Sheet :open="tagSheet" title="给选中的日子加标签" @close="tagSheet = false">
      <div class="tag-form">
        <input v-model="tagInput" class="tag-in" placeholder="例如：旅行、家人、秋天" maxlength="15" @keyup.enter="applyTag" />
        <div class="tag-quick">
          <button v-for="t in allTags.slice(0, 8)" :key="t.name" class="q press" @click="tagInput = t.name">#{{ t.name }}</button>
        </div>
        <button class="btn-solid full press" :disabled="!tagInput.trim()" @click="applyTag">
          加到 {{ selectedDates.length }} 天
        </button>
      </div>
    </Sheet>

    <PhotoViewer
      v-model:index="viewerIndex"
      :open="viewerOpen"
      :items="viewerItems"
      @close="viewerOpen = false"
    />
  </div>
</template>

<style scoped>
.brand {
  font-size: 15px;
  font-weight: 600;
  letter-spacing: 0.06em;
  padding-left: 8px;
  color: var(--ink);
}
.ib {
  width: 36px;
  height: 36px;
  display: grid;
  place-items: center;
  color: var(--ink-2);
  border-radius: 50%;
}
.txt {
  padding: 0 10px;
  height: 34px;
  font-size: 13px;
  color: var(--accent);
  font-weight: 600;
}

.lead {
  padding: 4px 18px 12px;
}
.lead-t {
  margin: 0;
  font-size: 30px;
  font-weight: 600;
  letter-spacing: -0.03em;
  color: var(--ink);
  line-height: 1.1;
}
.lead-t span {
  font-size: 12px;
  font-weight: 500;
  color: var(--ink-3);
  margin-left: 6px;
  letter-spacing: 0;
}
.lead-s {
  margin: 7px 0 0;
  font-size: 10.5px;
  color: var(--ink-4);
  letter-spacing: 0.02em;
}

.filters {
  display: flex;
  align-items: center;
  gap: 6px;
  overflow-x: auto;
  padding: 0 18px 14px;
  scrollbar-width: none;
}
.filters::-webkit-scrollbar {
  display: none;
}
.f {
  flex: none;
  height: 30px;
  padding: 0 13px;
  border-radius: var(--r-pill);
  font-size: 12px;
  color: var(--ink-2);
  background: var(--surface);
  box-shadow: inset 0 0 0 1px var(--line-soft);
}
.f.on {
  background: var(--ink);
  color: var(--bg);
  box-shadow: none;
}
.fdiv {
  flex: none;
  width: 1px;
  height: 16px;
  background: var(--line);
}

.none {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  padding: 70px 20px;
  color: var(--ink-4);
}
.none p {
  margin: 0;
  font-size: 12.5px;
}

.grid-wrap {
  touch-action: pan-y;
}
.grp {
  padding: 0 12px 18px;
}
.gh {
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 0 4px 8px;
}
.gh span {
  font-size: 11.5px;
  color: var(--ink-2);
  font-weight: 500;
  letter-spacing: 0.04em;
}
.gh i {
  flex: 1;
  height: 1px;
  background: var(--line-soft);
}
.gh b {
  font-size: 10px;
  color: var(--ink-4);
  font-weight: 400;
}
.wall {
  display: grid;
  gap: 3px;
}
.cell {
  position: relative;
  aspect-ratio: 1;
  border-radius: 5px;
  overflow: hidden;
  background: var(--surface-2);
  transition: transform var(--dur-1) var(--ease-out);
}
.cell:active {
  transform: scale(0.96);
}
.cell img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.cell.sel img {
  transform: scale(0.9);
  border-radius: 8px;
  transition: transform var(--dur-2) var(--ease-spring);
}
.cd {
  position: absolute;
  left: 6px;
  bottom: 4px;
  font-size: 9px;
  color: rgba(255, 255, 255, 0.92);
  text-shadow: 0 1px 5px rgba(0, 0, 0, 0.7);
}
.tick {
  position: absolute;
  top: 5px;
  right: 5px;
  width: 19px;
  height: 19px;
  border-radius: 50%;
  border: 1.5px solid rgba(255, 255, 255, 0.85);
  background: rgba(0, 0, 0, 0.2);
  display: grid;
  place-items: center;
  color: #fff;
  backdrop-filter: blur(4px);
}
.tick.on {
  background: var(--accent);
  border-color: var(--accent);
}

.selbar {
  position: absolute;
  left: 12px;
  right: 12px;
  bottom: calc(12px + var(--safe-b));
  display: flex;
  gap: 6px;
  padding: 8px;
  border-radius: var(--r-lg);
  background: var(--bar-bg);
  backdrop-filter: blur(20px) saturate(1.4);
  box-shadow: var(--shadow-3);
  z-index: 30;
}
.sb {
  flex: 1;
  height: 50px;
  border-radius: var(--r-md);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 3px;
  font-size: 10.5px;
  color: var(--ink-2);
  background: var(--surface);
}
.sb:disabled {
  opacity: 0.38;
}
.sb.danger {
  color: var(--danger);
}
.bar-enter-active,
.bar-leave-active {
  transition: transform var(--dur-2) var(--ease-spring), opacity var(--dur-2) ease;
}
.bar-enter-from,
.bar-leave-to {
  transform: translateY(24px);
  opacity: 0;
}

/* 屏保 */
.ss {
  position: absolute;
  inset: 0;
  z-index: 90;
  background: #060607;
  display: grid;
  place-items: center;
  overflow: hidden;
}
.ssimg {
  width: 100%;
  height: 100%;
  object-fit: cover;
  position: absolute;
  inset: 0;
}
.ssf-enter-active,
.ssf-leave-active {
  transition: opacity 1.1s ease, transform 1.5s ease;
}
.ssf-enter-from {
  opacity: 0;
  transform: scale(1.05);
}
.ssf-leave-to {
  opacity: 0;
}
.ss-meta {
  position: absolute;
  left: 24px;
  bottom: 44px;
  color: rgba(255, 255, 255, 0.94);
  display: flex;
  flex-direction: column;
  gap: 4px;
  text-shadow: 0 2px 10px rgba(0, 0, 0, 0.6);
}
.ss-meta span {
  font-size: 13px;
  letter-spacing: 0.22em;
}
.ss-meta i {
  font-style: normal;
  font-size: 10px;
  color: rgba(255, 255, 255, 0.5);
  letter-spacing: 0.1em;
}
/* 设置弹层 */
.sb-wrap {
  padding: 6px 20px 20px;
}
.sb-t {
  margin: 0 0 10px;
  font-size: 11.5px;
  color: var(--ink-3);
}
.dens {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 8px;
}
.dbtn {
  display: flex;
  align-items: baseline;
  justify-content: center;
  gap: 3px;
  padding: 14px 0;
  border-radius: var(--r-md);
  background: var(--surface-2);
  color: var(--ink-2);
  box-shadow: inset 0 0 0 1px transparent;
}
.dbtn.on {
  background: var(--accent-wash);
  color: var(--accent);
  box-shadow: inset 0 0 0 1px var(--accent);
}
.dnum {
  font-size: 18px;
  font-weight: 600;
}
.dlbl {
  font-size: 10px;
  color: var(--ink-3);
}
.srow {
  display: flex;
  align-items: center;
  gap: 11px;
  width: 100%;
  padding: 13px 2px;
  font-size: 13px;
  color: var(--ink);
}
.srow span {
  flex: 1;
  text-align: left;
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
.full {
  width: 100%;
}
</style>
