<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import AppBar from '@/components/AppBar.vue'
import Icon from '@/components/Icon.vue'
import Mark from '@/components/Mark.vue'
import WeekStrip from '@/components/WeekStrip.vue'
import SwipeRow from '@/components/SwipeRow.vue'
import Glyph from '@/components/Glyph.vue'
import Sheet from '@/components/Sheet.vue'
import type { Rec } from '@/stores/app'
import {
  byDate,
  deleteRecord,
  monthStats,
  onThisDay,
  randomMemory,
  recordsDesc,
  restoreRecords,
  state,
  stats,
  toggleStar,
} from '@/stores/app'
import { MONTH_CN, WEEK_FULL, fromKey, relativeCN, todayKey, toKey, weekDays } from '@/lib/date'
import { MOODS, WEATHERS } from '@/lib/meta'
import { snack, toast } from '@/lib/toast'
import { haptic } from '@/lib/native'
import { askConfirm } from '@/lib/dialog'

const router = useRouter()
const tk = ref(todayKey())

function refreshToday() {
  const nowKey = todayKey()
  if (nowKey !== tk.value) {
    const wasOnToday = weekAnchor.value === tk.value
    tk.value = nowKey
    if (wasOnToday) weekAnchor.value = nowKey
  }
}

let dayCheckTimer: number | undefined
onMounted(() => {
  document.addEventListener('visibilitychange', refreshToday)
  dayCheckTimer = window.setInterval(refreshToday, 60_000)
})
onBeforeUnmount(() => {
  document.removeEventListener('visibilitychange', refreshToday)
  window.clearInterval(dayCheckTimer)
})

/* ---------------- 周条 ---------------- */

const weekAnchor = ref(tk.value)
const isThisWeek = computed(() => {
  const a = weekDays(fromKey(weekAnchor.value), state.settings.mondayFirst)
  const b = weekDays(fromKey(tk.value), state.settings.mondayFirst)
  return toKey(a[0]) === toKey(b[0])
})

const weekLabel = computed(() => {
  const ws = weekDays(fromKey(weekAnchor.value), state.settings.mondayFirst)
  const start = ws[0]
  const end = ws[6]
  if (start.getMonth() === end.getMonth()) {
    return `${MONTH_CN[start.getMonth()]} ${start.getDate()} – ${end.getDate()}`
  }
  return `${start.getMonth() + 1}月${start.getDate()}日 – ${end.getMonth() + 1}月${end.getDate()}日`
})

function shiftWeek(d: number) {
  const a = fromKey(weekAnchor.value)
  a.setDate(a.getDate() + d * 7)
  weekAnchor.value = toKey(a)
  haptic('light')
}

function backThisWeek() {
  weekAnchor.value = tk.value
  haptic('select')
}

/* ---------------- 今日 ---------------- */

const todayRec = computed(() => byDate.value.get(tk.value))
const todayMood = computed(() => MOODS.find((m) => m.key === todayRec.value?.mood))
const todayWeather = computed(() => WEATHERS.find((w) => w.key === todayRec.value?.weather))

const todayExcerpt = computed(() => {
  const t = todayRec.value?.text || ''
  return t.replace(/\n+/g, ' ').trim()
})

/** 今日卡片的照片可以横向翻，省得为了看第二张还得先点进详情 */
const tcPhotos = computed(() => todayRec.value?.photos ?? [])
const tcIdx = ref(0)
const tcDx = ref(0)
const tcDrag = ref(false)
let tcSx = 0
let tcSy = 0
let tcAxis: '' | 'x' | 'y' = ''
let tcLastMove = 0

const tcTrackStyle = computed(() => ({
  transform: `translateX(calc(${-tcIdx.value * 100}% + ${tcDx.value}px))`,
}))

watch(tcPhotos, () => {
  tcIdx.value = 0
})

function tcStart(e: TouchEvent) {
  if (e.touches.length !== 1 || tcPhotos.value.length < 2) return
  tcSx = e.touches[0].clientX
  tcSy = e.touches[0].clientY
  tcAxis = ''
  tcDx.value = 0
}

function tcMove(e: TouchEvent) {
  if (!tcPhotos.value.length || tcPhotos.value.length < 2 || e.touches.length !== 1) return
  const t = e.touches[0]
  const mx = t.clientX - tcSx
  const my = t.clientY - tcSy
  if (!tcAxis) {
    if (Math.abs(mx) < 8 && Math.abs(my) < 8) return
    tcAxis = Math.abs(mx) > Math.abs(my) ? 'x' : 'y'
    tcDrag.value = tcAxis === 'x'
  }
  if (tcAxis !== 'x') return
  tcLastMove = Date.now()
  const n = tcPhotos.value.length
  const edge = (tcIdx.value === 0 && mx > 0) || (tcIdx.value === n - 1 && mx < 0)
  tcDx.value = mx * (edge ? 0.34 : 1)
  if (e.cancelable) e.preventDefault()
}

function tcEnd() {
  if (tcAxis === 'x') {
    const n = tcPhotos.value.length
    if (tcDx.value < -44 && tcIdx.value < n - 1) {
      tcIdx.value += 1
      haptic('light')
    } else if (tcDx.value > 44 && tcIdx.value > 0) {
      tcIdx.value -= 1
      haptic('light')
    }
  }
  tcDx.value = 0
  tcDrag.value = false
  tcAxis = ''
}

/** 刚滑过照片的手不要被当成「点开这一天」 */
function onTodayTap() {
  if (Date.now() - tcLastMove < 320) return
  openDay(tk.value)
}

const joinedDays = computed(() => {
  if (!stats.value.firstDate) return 1
  return Math.max(1, Math.round((Date.now() - fromKey(stats.value.firstDate).getTime()) / 86400000) + 1)
})

const thisMonth = computed(() => {
  const d = new Date()
  return monthStats(d.getFullYear(), d.getMonth())
})

/* ---------------- 日流 ---------------- */

const feed = computed(() => recordsDesc.value.filter((r) => r.date !== tk.value))
const shown = ref(12)
const feedSlice = computed(() => feed.value.slice(0, shown.value))
const hasMore = computed(() => feed.value.length > shown.value)

function openDay(date: string) {
  haptic('light')
  if (byDate.value.has(date)) router.push('/day/' + date)
  else router.push('/edit/' + date)
}

function goWrite() {
  haptic('light')
  router.push('/edit/' + tk.value)
}

/* ---------------- 行操作 ---------------- */

function onStar(r: Rec) {
  const on = toggleStar(r.id)
  haptic('select')
  toast(on ? '已收藏这一天' : '已取消收藏')
}

function onRemove(r: Rec) {
  const removed = deleteRecord(r.id)
  if (!removed) return
  haptic('success')
  snack('已删除 ' + relativeCN(r.date) + '的记录', '撤销', () => {
    restoreRecords([removed])
    toast('已恢复')
  })
}

const menuRec = ref<Rec | null>(null)
const menuOpen = ref(false)

function openMenu(r: Rec) {
  haptic('select')
  menuRec.value = r
  menuOpen.value = true
}

async function menuDelete() {
  const r = menuRec.value
  menuOpen.value = false
  if (!r) return
  const ok = await askConfirm({
    title: '删除这条记录？',
    message: `${fromKey(r.date).getMonth() + 1} 月 ${fromKey(r.date).getDate()} 日的照片和文字都会被删除，可以在 5 秒内撤销。`,
    confirmText: '删除',
    danger: true,
  })
  if (ok) onRemove(r)
}

/* ---------------- 随机回顾 ---------------- */

const recallOpen = ref(false)
const recall = ref<Rec | null>(null)

function openRecall() {
  const r = randomMemory(tk.value)
  if (!r) return toast('还没有可以回顾的记录')
  recall.value = r
  recallOpen.value = true
  haptic('select')
}
</script>

<template>
  <div class="screen">
    <AppBar transparent compact>
      <template #left>
        <div class="brand">
          <Mark :size="22" />
          <span>拾光</span>
        </div>
      </template>
      <template #right>
        <button class="ib press" aria-label="搜索" @click="router.push('/search')">
          <Icon name="search" :size="19" />
        </button>
        <button class="ib press" aria-label="随便看看" @click="openRecall">
          <Icon name="sparkle" :size="19" />
        </button>
      </template>
    </AppBar>

    <div class="scroll">
      <!-- 周条 -->
      <section class="week">
        <header class="week-hd">
          <span class="week-lb num">{{ weekLabel }}</span>
          <button v-if="!isThisWeek" class="today-jump press" @click="backThisWeek">回到本周</button>
          <span v-else class="week-kicker kicker">THIS WEEK</span>
        </header>
        <WeekStrip :anchor="weekAnchor" @shift="shiftWeek" @pick="openDay" />
      </section>

      <!-- 今日 -->
      <section class="hero">
        <header class="hero-hd">
          <div>
            <p class="kicker">TODAY</p>
            <h1 class="hero-dt">
              {{ fromKey(tk).getMonth() + 1 }} 月 {{ fromKey(tk).getDate() }} 日
              <span class="wd">{{ WEEK_FULL[fromKey(tk).getDay()] }}</span>
            </h1>
          </div>
          <div class="hero-meta">
            <span v-if="todayMood" class="mi"><Glyph kind="mood" :name="todayRec!.mood" :size="15" />{{ todayMood.label }}</span>
            <span v-if="todayWeather" class="mi"><Glyph kind="weather" :name="todayRec!.weather" :size="15" />{{ todayWeather.label }}</span>
          </div>
        </header>

        <article
          v-if="todayRec"
          class="today-card press"
          :class="{ swiping: tcDrag }"
          @click="onTodayTap"
        >
          <div
            v-if="todayRec.photos.length"
            class="tc-media"
            @touchstart="tcStart"
            @touchmove="tcMove"
            @touchend="tcEnd"
            @touchcancel="tcEnd"
          >
            <div class="tc-track" :class="{ drag: tcDrag }" :style="tcTrackStyle">
              <img v-for="(p, i) in todayRec.photos" :key="i" :src="p" alt="" />
            </div>
            <div class="tc-grad" />
            <span v-if="todayRec.photos.length > 1" class="tc-cnt num">{{ tcIdx + 1 }} / {{ todayRec.photos.length }}</span>
            <p class="tc-text">{{ todayExcerpt || '这一天的光影，都在这张照片里。' }}</p>
            <div v-if="todayRec.photos.length > 1" class="tc-dots">
              <i v-for="(p, i) in todayRec.photos" :key="i" :class="{ on: i === tcIdx }" />
            </div>
          </div>
          <div v-else class="tc-plain">
            <p class="tc-text dark">{{ todayExcerpt }}</p>
          </div>
          <div class="tc-foot">
            <div class="tc-tags">
              <template v-if="todayRec.tags.length">
                <span v-for="t in todayRec.tags.slice(0, 3)" :key="t" class="tg">#{{ t }}</span>
              </template>
              <span v-else-if="todayRec.location" class="tg ghost">{{ todayRec.location }}</span>
              <span v-else-if="todayMood" class="tg ghost">{{ todayMood.label }}</span>
              <span v-else-if="todayWeather" class="tg ghost">{{ todayWeather.label }}</span>
            </div>
            <span class="tc-more">展开 <Icon name="right" :size="13" /></span>
          </div>
        </article>

        <button v-else class="empty-card press" @click="goWrite">
          <span class="ec-ic"><Icon name="camera" :size="22" /></span>
          <b>今天还没有记录</b>
          <i>一张照片，一句话，就够留住今天</i>
          <span class="ec-btn">写今天的</span>
        </button>

        <div class="hero-acts">
          <button class="act press" @click="router.push('/edit/' + tk)">
            <Icon name="edit" :size="16" />{{ todayRec ? '继续编辑' : '纯文字记录' }}
          </button>
          <button class="act press" :disabled="!todayRec" @click="todayRec && router.push('/share/' + tk)">
            <Icon name="share" :size="16" />分享卡片
          </button>
        </div>
      </section>

      <!-- 数据条 -->
      <section class="metrics">
        <div class="m">
          <b class="num">{{ stats.streak }}</b>
          <span>连续记录</span>
        </div>
        <i class="v" />
        <div class="m">
          <b class="num">{{ thisMonth.days }}</b>
          <span>本月天数</span>
        </div>
        <i class="v" />
        <div class="m">
          <b class="num">{{ stats.photos }}</b>
          <span>照片</span>
        </div>
        <i class="v" />
        <div class="m">
          <b class="num">{{ joinedDays }}</b>
          <span>在拾光的第几天</span>
        </div>
      </section>

      <!-- 那年今日 -->
      <section v-if="onThisDay.length" class="otd">
        <header class="sec-hd">
          <h2 class="sec-t">那年今日</h2>
          <span class="sec-s">ON THIS DAY</span>
        </header>
        <div class="otd-rail">
          <button v-for="r in onThisDay" :key="r.id" class="otd-card press" @click="openDay(r.date)">
            <div class="otd-media">
              <img v-if="r.photos[0]" :src="r.photos[0]" alt="" />
              <div v-else class="otd-noimg">{{ fromKey(r.date).getFullYear() }}</div>
              <span class="otd-year num">{{ fromKey(r.date).getFullYear() }}</span>
            </div>
            <p>{{ (r.text || '没有留下文字').replace(/\n+/g, ' ').slice(0, 34) }}</p>
          </button>
        </div>
      </section>

      <!-- 日流 -->
      <section class="feed">
        <header class="sec-hd">
          <h2 class="sec-t">日流</h2>
          <button class="sec-link press" @click="router.push('/search')">
            全部 {{ feed.length }} 天 <Icon name="right" :size="13" />
          </button>
        </header>

        <div v-if="!feed.length" class="feed-empty">
          <p>往后的日子，会一条条堆在这里。</p>
        </div>

        <ul class="rows">
          <li v-for="r in feedSlice" :key="r.id" class="row-li">
            <SwipeRow :starred="r.starred" @open="openDay(r.date)" @star="onStar(r)" @remove="onRemove(r)" @longpress="openMenu(r)">
              <div class="row">
                <div class="row-date">
                  <b class="num">{{ fromKey(r.date).getDate() }}</b>
                  <span>{{ fromKey(r.date).getMonth() + 1 }}月 · 周{{ WEEK_FULL[fromKey(r.date).getDay()].slice(-1) }}</span>
                </div>
                <div class="row-txt">
                  <p class="row-p">{{ (r.text || '只留下了一张照片').replace(/\n+/g, ' ') }}</p>
                  <div class="row-meta">
                    <span v-if="r.mood" class="rm"><Glyph kind="mood" :name="r.mood" :size="13" />{{ MOODS.find((m) => m.key === r.mood)?.label }}</span>
                    <span v-if="r.location" class="rm">{{ r.location }}</span>
                    <span v-for="t in r.tags.slice(0, 2)" :key="t" class="rm tag">#{{ t }}</span>
                  </div>
                </div>
                <div class="row-side">
                  <img v-if="r.photos[0]" :src="r.photos[0]" alt="" class="row-thumb" loading="lazy" decoding="async" />
                  <Icon v-else name="right" :size="15" class="row-arw" />
                  <Icon v-if="r.starred" name="star" :size="11" :fill="true" class="row-star" />
                </div>
              </div>
            </SwipeRow>
          </li>
        </ul>

        <button v-if="hasMore" class="more press" @click="shown += 12">
          载入更早的记录
          <Icon name="arrowDown" :size="14" />
        </button>
      </section>

      <p class="foot">{{ state.settings.watermark ? '拾光 · 一天一页' : '' }}</p>
    </div>

    <!-- 今日已记录时不显示悬浮按钮：上方「继续编辑」已经够用，按钮会压住数据条 -->
    <button v-if="!todayRec" class="fab press" aria-label="记录今天" @click="goWrite">
      <Icon name="plus" :size="23" :stroke="1.9" />
    </button>

    <!-- 行操作 -->
    <Sheet :open="menuOpen" :title="menuRec ? relativeCN(menuRec.date) : ''" @close="menuOpen = false">
      <div class="menu">
        <button class="mrow press" @click="menuOpen = false; router.push('/edit/' + menuRec!.date)">
          <Icon name="edit" :size="18" /><span>编辑记录</span>
        </button>
        <button class="mrow press" @click="menuOpen = false; router.push('/share/' + menuRec!.date)">
          <Icon name="share" :size="18" /><span>生成分享卡片</span>
        </button>
        <button class="mrow press" @click="menuOpen = false; onStar(menuRec!)">
          <Icon name="star" :size="18" :fill="!!menuRec?.starred" /><span>{{ menuRec?.starred ? '取消收藏' : '收藏这一天' }}</span>
        </button>
        <button class="mrow press danger" @click="menuDelete">
          <Icon name="trash" :size="18" /><span>删除记录</span>
        </button>
      </div>
    </Sheet>

    <!-- 随机回顾 -->
    <Sheet :open="recallOpen" title="随便看看" @close="recallOpen = false">
      <div v-if="recall" class="recall">
        <img v-if="recall.photos[0]" :src="recall.photos[0]" alt="" class="recall-img" />
        <div class="recall-body">
          <p class="recall-date">{{ fromKey(recall.date).getFullYear() }} 年 {{ fromKey(recall.date).getMonth() + 1 }} 月 {{ fromKey(recall.date).getDate() }} 日 · {{ relativeCN(recall.date) }}</p>
          <p class="recall-text">{{ recall.text || '只留下了一张照片。' }}</p>
          <div class="recall-acts">
            <button class="btn-ghost press" @click="recallOpen = false; openDay(recall!.date)">打开这一天</button>
            <button class="btn-solid press" @click="recallOpen = false; openRecall()">换一条</button>
          </div>
        </div>
      </div>
    </Sheet>
  </div>
</template>

<style scoped>
.brand {
  display: flex;
  align-items: center;
  gap: 7px;
  padding-left: 6px;
  color: var(--ink);
}
.brand span {
  font-size: 14px;
  font-weight: 600;
  letter-spacing: 0.16em;
}
.ib {
  width: 36px;
  height: 36px;
  display: grid;
  place-items: center;
  color: var(--ink-2);
  border-radius: 50%;
}
.ib:active {
  background: var(--surface-2);
}

/* ---------- 周条 ---------- */
.week {
  padding: 6px 16px 2px;
}
.week-hd {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  padding: 0 2px 10px;
}
.week-lb {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--ink-2);
  letter-spacing: 0.04em;
}
.week-kicker {
  font-size: 9px;
}
.today-jump {
  font-size: 11.5px;
  color: var(--accent);
  font-weight: 600;
}

/* ---------- 今日 ---------- */
.hero {
  padding: 18px 16px 0;
}
.hero-hd {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  margin-bottom: 12px;
  padding: 0 2px;
}
.kicker {
  margin: 0 0 5px;
  font-size: 9.5px;
  letter-spacing: 0.26em;
  color: var(--ink-4);
  font-weight: 600;
}
.hero-dt {
  margin: 0;
  font-size: 23px;
  line-height: 1.15;
  font-weight: 600;
  letter-spacing: -0.01em;
  color: var(--ink);
  display: flex;
  align-items: baseline;
  gap: 8px;
}
.hero-dt .wd {
  font-size: 12px;
  font-weight: 500;
  color: var(--ink-3);
  letter-spacing: 0.04em;
}
.hero-meta {
  display: flex;
  gap: 10px;
  padding-bottom: 3px;
}
.mi {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  font-size: 11.5px;
  color: var(--ink-2);
}

.today-card {
  border-radius: var(--r-xl);
  overflow: hidden;
  background: var(--surface);
  box-shadow: var(--shadow-2);
}
/* 横滑照片时不要整卡缩放，否则跟手的位移会显得发飘 */
.today-card.swiping {
  transform: none;
  opacity: 1;
}
.tc-media {
  position: relative;
  aspect-ratio: 4 / 3.55;
  overflow: hidden;
  background: var(--surface-2);
  touch-action: pan-y;
}
.tc-track {
  display: flex;
  height: 100%;
  transition: transform 0.38s var(--ease-spring);
  will-change: transform;
}
.tc-track.drag {
  transition: none;
}
.tc-track img {
  width: 100%;
  height: 100%;
  flex: none;
  object-fit: cover;
  -webkit-user-select: none;
  user-select: none;
}
.tc-grad {
  position: absolute;
  inset: 0;
  background: linear-gradient(180deg, rgba(0, 0, 0, 0.12) 0%, rgba(0, 0, 0, 0) 34%, rgba(0, 0, 0, 0.62) 100%);
}
.tc-cnt {
  position: absolute;
  top: 12px;
  right: 12px;
  font-size: 10.5px;
  color: #fff;
  background: rgba(0, 0, 0, 0.34);
  padding: 3px 8px;
  border-radius: var(--r-pill);
  backdrop-filter: blur(8px);
}
.tc-text {
  position: absolute;
  left: 16px;
  right: 16px;
  bottom: 24px;
  margin: 0;
  color: #fff;
  font-family: var(--font-read);
  font-size: 15px;
  line-height: 1.72;
  letter-spacing: 0.01em;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  text-shadow: 0 1px 12px rgba(0, 0, 0, 0.4);
}
.tc-dots {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 9px;
  display: flex;
  justify-content: center;
  gap: 5px;
  pointer-events: none;
}
.tc-dots i {
  width: 4px;
  height: 4px;
  border-radius: var(--r-pill);
  background: rgba(255, 255, 255, 0.42);
  transition: all var(--dur-2) var(--ease-out);
}
.tc-dots i.on {
  width: 13px;
  background: #fff;
}
.tc-plain {
  padding: 26px 18px 8px;
}
.tc-text.dark {
  position: static;
  color: var(--ink);
  -webkit-line-clamp: 4;
  text-shadow: none;
}
.tc-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 12px 16px;
}
.tc-tags {
  display: flex;
  gap: 8px;
  overflow: hidden;
}
.tg {
  font-size: 11.5px;
  color: var(--accent);
  white-space: nowrap;
}
.tg.ghost {
  color: var(--ink-3);
}
.tc-more {
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: 1px;
  font-size: 11.5px;
  color: var(--ink-3);
}

.empty-card {
  width: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  padding: 28px 20px 24px;
  border-radius: var(--r-xl);
  background: var(--surface);
  box-shadow: var(--shadow-1);
  border: 1px dashed var(--line);
}
.ec-ic {
  width: 46px;
  height: 46px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  background: var(--accent-wash);
  color: var(--accent);
  margin-bottom: 4px;
}
.empty-card b {
  font-size: 15px;
  font-weight: 600;
  color: var(--ink);
}
.empty-card i {
  font-style: normal;
  font-size: 11.5px;
  color: var(--ink-3);
}
.ec-btn {
  margin-top: 12px;
  height: 38px;
  padding: 0 22px;
  border-radius: var(--r-pill);
  background: var(--btn-solid);
  color: var(--on-solid);
  font-size: 12.5px;
  font-weight: 500;
  display: inline-flex;
  align-items: center;
}

.hero-acts {
  display: flex;
  gap: 8px;
  margin-top: 10px;
}
.act {
  flex: 1;
  height: 42px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  font-size: 12.5px;
  color: var(--ink-2);
  border-radius: var(--r-md);
  background: var(--surface);
  box-shadow: inset 0 0 0 1px var(--line-soft);
}
.act:disabled {
  opacity: 0.42;
}

/* ---------- 数据条 ---------- */
.metrics {
  display: flex;
  align-items: center;
  margin: 20px 16px 0;
  padding: 14px 4px;
  border-radius: var(--r-lg);
  background: var(--surface-2);
}
.m {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  padding: 0 2px;
}
.m b {
  font-size: 17px;
  font-weight: 600;
  color: var(--ink);
  line-height: 1;
  letter-spacing: -0.01em;
}
.m span {
  font-size: 9.5px;
  color: var(--ink-3);
  letter-spacing: 0.02em;
  text-align: center;
}
.v {
  width: 1px;
  height: 22px;
  background: var(--line);
}

/* ---------- 那年今日 ---------- */
.otd {
  margin-top: 24px;
}
.sec-hd {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  padding: 0 18px;
  margin-bottom: 11px;
}
.sec-t {
  margin: 0;
  font-size: 15px;
  font-weight: 600;
  color: var(--ink);
  letter-spacing: 0.02em;
}
.sec-s {
  font-size: 9px;
  letter-spacing: 0.24em;
  color: var(--ink-4);
  font-weight: 600;
}
.sec-link {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  font-size: 11.5px;
  color: var(--ink-3);
}
.otd-rail {
  display: flex;
  gap: 10px;
  overflow-x: auto;
  padding: 0 16px 4px;
  scrollbar-width: none;
}
.otd-rail::-webkit-scrollbar {
  display: none;
}
.otd-card {
  flex: none;
  width: 132px;
  text-align: left;
}
.otd-media {
  position: relative;
  width: 132px;
  height: 132px;
  border-radius: var(--r-md);
  overflow: hidden;
  background: var(--surface-2);
}
.otd-media img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.otd-noimg {
  display: grid;
  place-items: center;
  height: 100%;
  font-family: var(--font-read);
  font-size: 24px;
  color: var(--ink-4);
}
.otd-year {
  position: absolute;
  left: 8px;
  bottom: 7px;
  font-size: 10px;
  color: #fff;
  background: rgba(0, 0, 0, 0.38);
  border-radius: var(--r-pill);
  padding: 2px 7px;
  backdrop-filter: blur(6px);
}
.otd-card p {
  margin: 7px 2px 0;
  font-size: 11px;
  line-height: 1.55;
  color: var(--ink-3);
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

/* ---------- 日流 ---------- */
.feed {
  margin-top: 24px;
}
.rows {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 0 12px;
}
.row-li {
  list-style: none;
}
.row {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 13px 13px 13px 12px;
}
.row-date {
  flex: none;
  width: 44px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  border-right: 1px solid var(--line-soft);
  padding-right: 10px;
}
.row-date b {
  font-size: 20px;
  font-weight: 600;
  line-height: 1;
  color: var(--ink);
  letter-spacing: -0.02em;
}
.row-date span {
  font-size: 9px;
  color: var(--ink-4);
  white-space: nowrap;
  letter-spacing: 0.01em;
}
.row-txt {
  flex: 1;
  min-width: 0;
}
.row-p {
  margin: 0;
  font-size: 13px;
  line-height: 1.6;
  color: var(--ink);
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.row-meta {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 5px;
  overflow: hidden;
}
.rm {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  font-size: 10.5px;
  color: var(--ink-3);
  white-space: nowrap;
}
.rm.tag {
  color: var(--accent);
}
.row-side {
  flex: none;
  position: relative;
}
.row-thumb {
  width: 56px;
  height: 56px;
  border-radius: var(--r-sm);
  object-fit: cover;
  background: var(--surface-2);
}
.row-arw {
  color: var(--ink-4);
}
.row-star {
  position: absolute;
  right: -2px;
  bottom: -2px;
  color: var(--accent);
  background: var(--surface);
  border-radius: 50%;
  padding: 2px;
  box-sizing: content-box;
}
.more {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  width: calc(100% - 24px);
  margin: 10px 12px 0;
  height: 44px;
  border-radius: var(--r-md);
  background: var(--surface);
  box-shadow: inset 0 0 0 1px var(--line-soft);
  font-size: 12.5px;
  color: var(--ink-2);
}
.feed-empty {
  text-align: center;
  padding: 40px 0;
  font-size: 12px;
  color: var(--ink-4);
}

.foot {
  text-align: center;
  font-size: 10px;
  color: var(--ink-4);
  letter-spacing: 0.2em;
  padding: 26px 0 22px;
  min-height: 20px;
}

.fab {
  position: absolute;
  right: 16px;
  bottom: calc(var(--tab-h) + 18px + var(--safe-b));
  width: 52px;
  height: 52px;
  border-radius: 18px;
  display: grid;
  place-items: center;
  color: var(--on-accent);
  background: var(--accent);
  box-shadow: 0 12px 26px -10px rgba(187, 115, 38, 0.55);
  z-index: 12;
}

/* ---------- 弹层 ---------- */
.menu {
  padding: 2px 14px 8px;
}
.mrow {
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  padding: 15px 6px;
  font-size: 13.5px;
  border-bottom: 1px solid var(--line-soft);
  color: var(--ink);
  text-align: left;
}
.mrow:last-child {
  border-bottom: 0;
}
.mrow.danger {
  color: var(--danger);
}

.recall {
  padding: 4px 16px 12px;
}
.recall-img {
  width: 100%;
  aspect-ratio: 4 / 3;
  object-fit: cover;
  border-radius: var(--r-md);
}
.recall-body {
  padding-top: 14px;
}
.recall-date {
  margin: 0 0 8px;
  font-size: 11px;
  color: var(--ink-3);
  letter-spacing: 0.04em;
}
.recall-text {
  margin: 0;
  font-family: var(--font-read);
  font-size: 14px;
  line-height: 1.9;
  color: var(--ink);
  white-space: pre-wrap;
  max-height: 168px;
  overflow: hidden;
}
.recall-acts {
  display: flex;
  gap: 9px;
  margin-top: 18px;
}
.recall-acts > * {
  flex: 1;
  height: 44px;
}
</style>
