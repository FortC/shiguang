<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import Icon from '@/components/Icon.vue'
import { state } from '@/stores/app'
import { fromKey, WEEK_FULL } from '@/lib/date'
import { MOODS } from '@/lib/meta'

const route = useRoute()
const router = useRouter()
const year = computed(() => String(route.params.year))

const pages = computed(() =>
  state.records
    .filter((r) => r.date.startsWith(year.value))
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((r) => {
      const d = fromKey(r.date)
      return {
        rec: r,
        key: r.date,
        day: d.getDate(),
        month: d.getMonth() + 1,
        weekday: WEEK_FULL[d.getDay()],
        mood: MOODS.find((m) => m.key === r.mood)?.label || '',
      }
    }),
)

const idx = ref(0)
const dir = ref(1)
const dragX = ref(0)
const dragging = ref(false)

watch(pages, () => {
  if (idx.value > pages.value.length - 1) idx.value = Math.max(0, pages.value.length - 1)
})

function go(delta: number) {
  const next = idx.value + delta
  if (next < 0 || next >= pages.value.length) return
  dir.value = delta > 0 ? 1 : -1
  idx.value = next
}

let startX = 0
let startY = 0
let locked = false

function onDown(e: PointerEvent) {
  dragging.value = true
  startX = e.clientX
  startY = e.clientY
  locked = false
  ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
}
function onMove(e: PointerEvent) {
  if (!dragging.value) return
  const dx = e.clientX - startX
  const dy = e.clientY - startY
  if (!locked) {
    if (Math.abs(dx) < 6 && Math.abs(dy) < 6) return
    if (Math.abs(dy) > Math.abs(dx)) {
      dragging.value = false
      dragX.value = 0
      return
    }
    locked = true
  }
  dragX.value = dx
}
function onUp() {
  if (!dragging.value) return
  dragging.value = false
  const dx = dragX.value
  dragX.value = 0
  if (dx < -52) go(1)
  else if (dx > 52) go(-1)
}

const trackStyle = computed(() => {
  const base = -idx.value * 100
  const off = dragging.value ? (dragX.value / 400) * 100 : 0
  return {
    transform: `translate3d(calc(${base}% + ${off}%), 0, 0)`,
    transition: dragging.value ? 'none' : 'transform 0.46s cubic-bezier(0.22,0.61,0.36,1)',
  }
})

const summary = computed(() => {
  const list = state.records.filter((r) => r.date.startsWith(year.value))
  return {
    days: list.length,
    photos: list.reduce((n, r) => n + r.photos.length, 0),
    words: list.reduce((n, r) => n + r.text.length, 0),
  }
})
</script>

<template>
  <div class="screen book">
    <div class="topbar">
      <button class="ib press" @click="router.back()"><Icon name="close" :size="18" /></button>
      <div class="tt">
        <span class="serif">{{ year }} 年册</span>
        <i>{{ summary.days }} 天 · {{ summary.photos }} 张 · {{ summary.words }} 字</i>
      </div>
      <button class="ib press" @click="router.push('/gallery')"><Icon name="grid" :size="17" /></button>
    </div>

    <div v-if="!pages.length" class="empty-book">
      <p class="eb-y num">{{ year }}</p>
      <p class="eb-t">这一年还没有留下记录</p>
      <button class="btn-solid press" @click="router.push('/today')">去记录今天</button>
    </div>

    <div
      v-else
      class="stage"
      @pointerdown="onDown"
      @pointermove="onMove"
      @pointerup="onUp"
      @pointercancel="onUp"
    >
      <div class="track" :style="trackStyle">
        <section v-for="(p, i) in pages" :key="p.key" class="page">
          <div class="pg-inner">
            <div class="pg-media">
              <img v-if="p.rec.photos[0]" :src="p.rec.photos[0]" alt="" />
              <div v-else class="pg-noimg serif">无照片</div>
            </div>
            <div class="pg-body">
              <div class="pg-date">
                <span class="pd-n num serif">{{ p.day }}</span>
                <span class="pd-m serif">{{ p.month }} 月 · {{ p.weekday }}</span>
                <span v-if="p.mood" class="pd-mood">{{ p.mood }}</span>
              </div>
              <p class="pg-text serif">{{ p.rec.text || '这一天没有写字，只有一张照片。' }}</p>
              <div v-if="p.rec.tags.length" class="pg-tags">
                <span v-for="t in p.rec.tags" :key="t">#{{ t }}</span>
              </div>
            </div>
            <div class="pg-num num">{{ String(i + 1).padStart(2, '0') }} / {{ String(pages.length).padStart(2, '0') }}</div>
          </div>
        </section>
      </div>

      <button v-if="idx > 0" class="edge l press" @click.stop="go(-1)">
        <Icon name="left" :size="17" />
      </button>
      <button v-if="idx < pages.length - 1" class="edge r press" @click.stop="go(1)">
        <Icon name="right" :size="17" />
      </button>
    </div>

    <div class="progress">
      <i :style="{ width: pages.length ? ((idx + 1) / pages.length) * 100 + '%' : '0%' }" />
    </div>
  </div>
</template>

<style scoped>
.book {
  background: var(--bg-deep);
}
.topbar {
  flex: none;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: calc(6px + var(--safe-t)) 12px 6px;
}
.ib {
  width: 34px;
  height: 34px;
  display: grid;
  place-items: center;
  color: var(--ink-2);
  border-radius: 50%;
}
.tt {
  flex: 1;
  text-align: center;
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.tt span {
  font-size: 13px;
  letter-spacing: 0.2em;
  color: var(--ink);
}
.tt i {
  font-style: normal;
  font-size: 9.5px;
  color: var(--ink-3);
  letter-spacing: 0.06em;
}

.stage {
  flex: 1;
  overflow: hidden;
  position: relative;
  touch-action: pan-y;
}
.track {
  display: flex;
  height: 100%;
  will-change: transform;
}
.page {
  width: 100%;
  flex: none;
  height: 100%;
  padding: 8px 20px 4px;
  display: flex;
}
.pg-inner {
  flex: 1;
  background: var(--surface);
  border-radius: 14px;
  box-shadow:
    var(--shadow-2),
    inset 0 0 0 1px var(--line-soft);
  display: flex;
  flex-direction: column;
  overflow: hidden;
  position: relative;
}
.pg-media {
  flex: 1;
  min-height: 0;
  background: var(--paper-deep);
  overflow: hidden;
}
.pg-media img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.pg-noimg {
  width: 100%;
  height: 100%;
  display: grid;
  place-items: center;
  font-size: 11px;
  color: var(--ink-4);
  letter-spacing: 0.3em;
}
.pg-body {
  flex: none;
  padding: 16px 20px 18px;
  max-height: 44%;
  overflow: hidden;
}
.pg-date {
  display: flex;
  align-items: baseline;
  gap: 8px;
}
.pd-n {
  font-size: 30px;
  line-height: 1;
  color: var(--ink);
}
.pd-m {
  font-size: 10.5px;
  color: var(--ink-3);
  letter-spacing: 0.1em;
}
.pd-mood {
  margin-left: auto;
  font-size: 10px;
  color: var(--gold-deep);
  letter-spacing: 0.08em;
}
.pg-text {
  margin: 11px 0 0;
  font-size: 12.5px;
  line-height: 1.92;
  color: var(--ink-2);
  display: -webkit-box;
  -webkit-line-clamp: 4;
  -webkit-box-orient: vertical;
  overflow: hidden;
  white-space: pre-wrap;
}
.pg-tags {
  display: flex;
  gap: 8px;
  margin-top: 9px;
  font-size: 10px;
  color: var(--gold);
}
.pg-num {
  position: absolute;
  right: 16px;
  bottom: 12px;
  font-size: 9px;
  color: var(--ink-4);
  letter-spacing: 0.1em;
}

.edge {
  position: absolute;
  top: 50%;
  transform: translateY(-50%);
  width: 34px;
  height: 34px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  background: var(--sheet-bg);
  color: var(--ink-2);
  box-shadow: var(--shadow-2);
  border: 1px solid var(--line-soft);
  backdrop-filter: blur(6px);
}
.edge.l {
  left: 2px;
}
.edge.r {
  right: 2px;
}

.progress {
  flex: none;
  height: 2px;
  background: var(--line);
  margin: 0 20px calc(18px + var(--safe-b));
  border-radius: 2px;
  overflow: hidden;
}
.progress i {
  display: block;
  height: 100%;
  background: var(--gold-deep);
  transition: width 0.4s ease;
}
.empty-book {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 12px;
  padding: 24px;
  text-align: center;
}
.eb-y {
  margin: 0;
  font-size: 48px;
  font-weight: 600;
  color: var(--ink-4);
  line-height: 1;
}
.eb-t {
  margin: 0 0 8px;
  font-size: 13px;
  color: var(--ink-3);
}
</style>
