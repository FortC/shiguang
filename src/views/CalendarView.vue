<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import AppBar from '@/components/AppBar.vue'
import Icon from '@/components/Icon.vue'
import CalendarMonth from '@/components/CalendarMonth.vue'
import YearHeat from '@/components/YearHeat.vue'
import { useSwipe } from '@/lib/gesture'
import { monthGrid, MONTH_CN, fromKey, todayKey } from '@/lib/date'
import { byDate, monthStats, state, stats, yearStats } from '@/stores/app'
import { dayHue, ensureDayHue } from '@/lib/hue'
import { haptic } from '@/lib/native'

const router = useRouter()
const now = new Date()
const year = ref(now.getFullYear())
const month = ref(now.getMonth())
const mode = ref<'month' | 'year'>('month')

const tk = todayKey()
const ms = computed(() => monthStats(year.value, month.value))
const ys = computed(() => yearStats(year.value))

const isThisMonth = computed(
  () => year.value === now.getFullYear() && month.value === now.getMonth(),
)

/* ---------- 月色谱 ---------- */

const monthCells = computed(() =>
  monthGrid(year.value, month.value, state.settings.mondayFirst).filter((k): k is string => !!k),
)

const ribbon = computed(() =>
  monthCells.value.map((key) => {
    const r = byDate.value.get(key)
    if (r?.photos[0]) ensureDayHue(key, r.photos[0])
    return {
      key,
      day: Number(key.slice(-2)),
      has: !!r,
      hue: r ? dayHue(key) : 'transparent',
      future: key > tk,
    }
  }),
)

const recorded = computed(() => ribbon.value.filter((d) => d.has).length)

/* ---------- 本月最佳 ---------- */

const best = computed(() => {
  const list = ms.value.list
  if (!list.length) return undefined
  return [...list].sort((a, b) => {
    if (a.starred !== b.starred) return a.starred ? -1 : 1
    if (a.photos.length !== b.photos.length) return b.photos.length - a.photos.length
    return b.text.length - a.text.length
  })[0]
})

/* ---------- 导航 ---------- */

function shift(delta: number) {
  haptic('light')
  if (mode.value === 'year') {
    year.value += delta
    return
  }
  const d = new Date(year.value, month.value + delta, 1)
  year.value = d.getFullYear()
  month.value = d.getMonth()
}

function goToday() {
  haptic('select')
  year.value = now.getFullYear()
  month.value = now.getMonth()
  mode.value = 'month'
}

const body = ref<HTMLElement | null>(null)
useSwipe(
  body,
  {
    end(dx) {
      if (mode.value !== 'month') return
      if (dx < -48) shift(1)
      else if (dx > 48) shift(-1)
    },
  },
  { threshold: 14 },
)

function pick(date: string) {
  if (byDate.value.has(date)) router.push('/day/' + date)
  else if (date <= tk) router.push('/edit/' + date)
}
</script>

<template>
  <div class="screen">
    <AppBar title="日历">
      <template #right>
        <button class="txt-btn press" @click="goToday">今天</button>
      </template>
    </AppBar>

    <div class="scroll">
      <header class="hd">
        <div class="hd-left">
          <button class="arw press" aria-label="上一页" @click="shift(-1)">
            <Icon name="left" :size="18" />
          </button>
          <h1 class="ym num">
            {{ mode === 'year' ? year : year }}
            <span class="sep">/</span>
            <span class="mm">{{ mode === 'year' ? '全年' : String(month + 1).padStart(2, '0') }}</span>
            <i>{{ mode === 'year' ? 'YEAR' : MONTH_CN[month] }}</i>
          </h1>
          <button class="arw press" aria-label="下一页" @click="shift(1)">
            <Icon name="right" :size="18" />
          </button>
        </div>
        <div class="seg">
          <button :class="{ on: mode === 'month' }" @click="mode = 'month'">月</button>
          <button :class="{ on: mode === 'year' }" @click="mode = 'year'">年</button>
        </div>
      </header>

      <div ref="body" class="cal-body">
        <CalendarMonth v-if="mode === 'month'" :year="year" :month="month" @pick="pick" />
        <YearHeat v-else :year="year" @pick="pick" />
      </div>

      <!-- 本月概览 -->
      <section v-if="mode === 'month'" class="sum">
        <div class="sum-row">
          <div class="s">
            <b class="num">{{ recorded }}</b>
            <span>天有记录</span>
          </div>
          <i class="v" />
          <div class="s">
            <b class="num">{{ ms.photos }}</b>
            <span>张照片</span>
          </div>
          <i class="v" />
          <div class="s">
            <b class="num">{{ ms.list.length ? Math.round((recorded / monthCells.length) * 100) : 0 }}<em>%</em></b>
            <span>本月覆盖率</span>
          </div>
          <i class="v" />
          <div class="s">
            <b class="num">{{ stats.streak }}</b>
            <span>当前连续</span>
          </div>
        </div>

        <div class="ribbon-wrap">
          <div class="rb-hd">
            <span>月色谱</span>
            <i>颜色取自当天的照片</i>
          </div>
          <div class="ribbon">
            <button
              v-for="d in ribbon"
              :key="d.key"
              class="rb"
              :class="{ on: d.day === fromKey(tk).getDate() && isThisMonth, future: d.future }"
              :style="{ background: d.has ? d.hue : 'var(--surface-2)' }"
              :aria-label="d.key"
              @click="pick(d.key)"
            />
          </div>
        </div>
      </section>

      <!-- 本月最值得回看 -->
      <section v-if="mode === 'month' && best" class="best">
        <header class="sec-hd">
          <h2>本月最值得回看</h2>
          <button class="sec-link press" @click="router.push('/day/' + best!.date)">
            打开 <Icon name="right" :size="12" />
          </button>
        </header>
        <button class="best-card press" @click="router.push('/day/' + best!.date)">
          <img v-if="best.photos[0]" :src="best.photos[0]" alt="" />
          <div v-else class="best-noimg"><Icon name="edit" :size="20" /></div>
          <div class="best-body">
            <p class="best-date num">{{ fromKey(best.date).getMonth() + 1 }} / {{ fromKey(best.date).getDate() }}</p>
            <p class="best-text">{{ (best.text || '这一天只留下了光影。').replace(/\n+/g, ' ') }}</p>
            <div class="best-meta">
              <span v-if="best.photos.length">{{ best.photos.length }} 张照片</span>
              <span v-if="best.starred">已收藏</span>
            </div>
          </div>
        </button>
      </section>

      <!-- 年度 -->
      <section v-else class="year-sum">
        <div class="ys-card">
          <p class="ys-k kicker">{{ year }} IN NUMBERS</p>
          <div class="ys-grid">
            <div><b class="num">{{ ys.days }}</b><span>记录天数</span></div>
            <div><b class="num">{{ ys.photos }}</b><span>照片</span></div>
            <div><b class="num">{{ ys.months }}</b><span>覆盖月份</span></div>
            <div><b class="num">{{ ys.longest }}</b><span>最长连续</span></div>
          </div>
        </div>
        <button class="btn-ghost full press" @click="router.push('/album/' + year)">
          把 {{ year }} 年做成一本画册 <Icon name="right" :size="14" />
        </button>
      </section>

      <button v-if="mode === 'month'" class="bybook press" @click="router.push('/album/' + year)">
        <Icon name="book" :size="17" />
        把 {{ year }} 年 {{ month + 1 }} 月收进画册
      </button>

      <div style="height: 28px" />
    </div>
  </div>
</template>

<style scoped>
.txt-btn {
  padding: 0 12px;
  height: 34px;
  font-size: 12.5px;
  font-weight: 600;
  color: var(--accent);
  border-radius: var(--r-pill);
}

.hd {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 12px 14px 16px;
}
.hd-left {
  display: flex;
  align-items: center;
  gap: 4px;
}
.arw {
  width: 30px;
  height: 30px;
  display: grid;
  place-items: center;
  border-radius: 50%;
  color: var(--ink-3);
  background: var(--surface);
  box-shadow: var(--shadow-1);
}
.arw:active {
  background: var(--surface-2);
}
.ym {
  margin: 0 6px;
  display: flex;
  align-items: baseline;
  gap: 2px;
  font-size: 27px;
  font-weight: 600;
  letter-spacing: -0.03em;
  color: var(--ink);
  line-height: 1;
}
.ym .sep {
  color: var(--ink-4);
  font-weight: 300;
  margin: 0 1px;
}
.ym .mm {
  color: var(--ink);
}
.ym i {
  font-style: normal;
  font-size: 10px;
  font-weight: 600;
  letter-spacing: 0.16em;
  color: var(--ink-4);
  margin-left: 8px;
  text-transform: uppercase;
}

.cal-body {
  touch-action: pan-y;
}

/* ---------- 概览 ---------- */
.sum {
  margin: 18px 14px 0;
  padding: 14px 4px 12px;
  border-radius: var(--r-lg);
  background: var(--surface);
  box-shadow: var(--shadow-1);
}
.sum-row {
  display: flex;
  align-items: center;
}
.s {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
}
.s b {
  font-size: 17px;
  font-weight: 600;
  color: var(--ink);
  line-height: 1;
}
.s b em {
  font-style: normal;
  font-size: 10px;
  font-weight: 500;
  color: var(--ink-3);
  margin-left: 1px;
}
.s span {
  font-size: 9.5px;
  color: var(--ink-3);
}
.v {
  width: 1px;
  height: 22px;
  background: var(--line-soft);
}

.ribbon-wrap {
  margin-top: 16px;
  padding: 0 14px;
}
.rb-hd {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  margin-bottom: 7px;
}
.rb-hd span {
  font-size: 10.5px;
  color: var(--ink-2);
  font-weight: 500;
}
.rb-hd i {
  font-style: normal;
  font-size: 9.5px;
  color: var(--ink-4);
}
.ribbon {
  display: flex;
  gap: 2px;
}
.rb {
  flex: 1;
  height: 22px;
  border-radius: 3px;
  transition: transform var(--dur-1) var(--ease-out), opacity var(--dur-2) ease;
}
.rb:active {
  transform: scaleY(0.7);
}
.rb.future {
  opacity: 0.45;
}
.rb.on {
  box-shadow: inset 0 0 0 1.6px var(--ink);
}

/* ---------- 本月最佳 ---------- */
.best {
  margin-top: 22px;
}
.sec-hd {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  padding: 0 18px;
  margin-bottom: 10px;
}
.sec-hd h2 {
  margin: 0;
  font-size: 14px;
  font-weight: 600;
  color: var(--ink);
}
.sec-link {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  font-size: 11.5px;
  color: var(--ink-3);
}
.best-card {
  display: flex;
  gap: 12px;
  align-items: center;
  width: calc(100% - 28px);
  margin: 0 14px;
  padding: 11px;
  border-radius: var(--r-lg);
  background: var(--surface);
  box-shadow: var(--shadow-1);
  text-align: left;
}
.best-card img {
  width: 78px;
  height: 78px;
  border-radius: var(--r-sm);
  object-fit: cover;
  flex: none;
}
.best-noimg {
  width: 78px;
  height: 78px;
  border-radius: var(--r-sm);
  background: var(--accent-wash);
  color: var(--accent);
  display: grid;
  place-items: center;
  flex: none;
}
.best-body {
  min-width: 0;
  flex: 1;
}
.best-date {
  margin: 0 0 5px;
  font-size: 10.5px;
  color: var(--accent);
  font-weight: 600;
  letter-spacing: 0.06em;
}
.best-text {
  margin: 0;
  font-family: var(--font-read);
  font-size: 12.5px;
  line-height: 1.65;
  color: var(--ink);
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.best-meta {
  display: flex;
  gap: 9px;
  margin-top: 6px;
  font-size: 10px;
  color: var(--ink-3);
}

/* ---------- 年度 ---------- */
.year-sum {
  padding: 0 16px;
}
.ys-card {
  padding: 16px;
  border-radius: var(--r-lg);
  background: var(--surface);
  box-shadow: var(--shadow-1);
  margin-bottom: 14px;
}
.ys-k {
  margin: 0 0 12px;
  font-size: 9px;
}
.ys-grid {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 8px;
}
.ys-grid div {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
}
.ys-grid b {
  font-size: 19px;
  font-weight: 600;
  color: var(--ink);
  line-height: 1;
}
.ys-grid span {
  font-size: 9.5px;
  color: var(--ink-3);
}
.full {
  width: 100%;
}

.bybook {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 7px;
  width: calc(100% - 28px);
  margin: 16px 14px 0;
  height: 46px;
  border-radius: var(--r-md);
  background: var(--surface);
  box-shadow: inset 0 0 0 1px var(--line-soft);
  font-size: 12.5px;
  color: var(--ink-2);
}
</style>
