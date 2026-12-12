<script setup lang="ts">
import { computed } from 'vue'
import { useRouter } from 'vue-router'
import AppBar from '@/components/AppBar.vue'
import Icon from '@/components/Icon.vue'
import Glyph from '@/components/Glyph.vue'
import { moodCounts, monthlyTrend, stats, topLocations } from '@/stores/app'
import { MOODS } from '@/lib/meta'
import { fmtCN } from '@/lib/date'

const router = useRouter()

const maxMood = computed(() => Math.max(1, ...moodCounts.value.map((m) => m.count)))
const maxMonth = computed(() => Math.max(1, ...monthlyTrend.value.map((m) => m.days)))
const maxLoc = computed(() => Math.max(1, ...topLocations.value.map((l) => l.count)))

const moodLabel = (k: string) => MOODS.find((m) => m.key === k)?.label || k
</script>

<template>
  <div class="screen">
    <AppBar back title="数据统计" />

    <div class="scroll">
      <section class="hero">
        <p class="kicker">YOUR YEAR IN NUMBERS</p>
        <h1>{{ stats.days }}<span>天</span></h1>
        <p class="hero-sub">
          从 {{ stats.firstDate ? fmtCN(stats.firstDate) : '今天' }} 开始，
          写下了 {{ stats.words.toLocaleString() }} 个字，留下了 {{ stats.photos }} 张照片。
        </p>
      </section>

      <section class="cards">
        <div class="c">
          <b class="num">{{ stats.days }}</b>
          <span>记录天数</span>
        </div>
        <div class="c">
          <b class="num">{{ stats.streak }}</b>
          <span>当前连续</span>
        </div>
        <div class="c">
          <b class="num">{{ stats.longest }}</b>
          <span>最长连续</span>
        </div>
        <div class="c">
          <b class="num">{{ stats.months }}</b>
          <span>覆盖月份</span>
        </div>
      </section>

      <!-- 心情 -->
      <section class="blk">
        <header class="bh">
          <h2>心情分布</h2>
          <span>共 {{ moodCounts.reduce((n, m) => n + m.count, 0) }} 次记录</span>
        </header>
        <div v-if="!moodCounts.length" class="none">还没有记录心情</div>
        <ul v-else class="mbars">
          <li v-for="m in moodCounts" :key="m.key">
            <span class="ml">
              <Glyph kind="mood" :name="m.key" :size="15" />
              {{ moodLabel(m.key) }}
            </span>
            <div class="track">
              <i :style="{ width: (m.count / maxMood) * 100 + '%' }" />
            </div>
            <b class="num">{{ m.count }}</b>
          </li>
        </ul>
      </section>

      <!-- 月度 -->
      <section class="blk">
        <header class="bh">
          <h2>近 12 个月</h2>
          <span>柱高 = 当月记录天数</span>
        </header>
        <div class="chart">
          <div v-for="m in monthlyTrend" :key="m.key" class="col">
            <div class="cbar">
              <i :style="{ height: m.days ? Math.max(4, (m.days / maxMonth) * 100) + '%' : '0%' }" />
            </div>
            <span class="cl">{{ m.label }}</span>
          </div>
        </div>
      </section>

      <!-- 地点 -->
      <section class="blk">
        <header class="bh">
          <h2>常去的地方</h2>
          <span>按记录次数</span>
        </header>
        <div v-if="!topLocations.length" class="none">还没有标注地点</div>
        <ul v-else class="locs">
          <li v-for="(l, i) in topLocations" :key="l.name">
            <span class="li num">{{ String(i + 1).padStart(2, '0') }}</span>
            <span class="ln">{{ l.name }}</span>
            <div class="ltrack"><i :style="{ width: (l.count / maxLoc) * 100 + '%' }" /></div>
            <b class="num">{{ l.count }}</b>
          </li>
        </ul>
      </section>

      <button class="btn-ghost full press" @click="router.push('/search')">
        去翻翻这些日子 <Icon name="right" :size="14" />
      </button>

      <div style="height: 30px" />
    </div>
  </div>
</template>

<style scoped>
.hero {
  padding: 12px 22px 22px;
}
.kicker {
  margin: 0 0 10px;
  font-size: 9px;
  letter-spacing: 0.22em;
  color: var(--ink-4);
  font-weight: 600;
}
.hero h1 {
  margin: 0;
  font-size: 52px;
  line-height: 1;
  font-weight: 600;
  letter-spacing: -0.05em;
  color: var(--ink);
}
.hero h1 span {
  font-size: 15px;
  font-weight: 500;
  color: var(--ink-3);
  margin-left: 6px;
  letter-spacing: 0;
}
.hero-sub {
  margin: 14px 0 0;
  font-size: 12px;
  line-height: 1.85;
  color: var(--ink-2);
}

.cards {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 8px;
  padding: 0 16px;
}
.c {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 5px;
  padding: 14px 2px;
  border-radius: var(--r-md);
  background: var(--surface);
  box-shadow: var(--shadow-1);
}
.c b {
  font-size: 18px;
  font-weight: 600;
  color: var(--ink);
  line-height: 1;
}
.c span {
  font-size: 9px;
  color: var(--ink-3);
  text-align: center;
}

.blk {
  margin: 24px 16px 0;
  padding: 15px 16px 16px;
  border-radius: var(--r-lg);
  background: var(--surface);
  box-shadow: var(--shadow-1);
}
.bh {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  margin-bottom: 14px;
}
.bh h2 {
  margin: 0;
  font-size: 13px;
  font-weight: 600;
  color: var(--ink);
}
.bh span {
  font-size: 9.5px;
  color: var(--ink-4);
}
.none {
  font-size: 11.5px;
  color: var(--ink-4);
  padding: 6px 0;
}

.mbars {
  display: flex;
  flex-direction: column;
  gap: 11px;
}
.mbars li {
  display: flex;
  align-items: center;
  gap: 10px;
}
.ml {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  width: 62px;
  flex: none;
  font-size: 11.5px;
  color: var(--ink-2);
}
.track {
  flex: 1;
  height: 6px;
  border-radius: 3px;
  background: var(--surface-2);
  overflow: hidden;
}
.track i {
  display: block;
  height: 100%;
  border-radius: 3px;
  background: var(--accent);
  opacity: 0.85;
}
.mbars b {
  width: 24px;
  text-align: right;
  font-size: 11px;
  font-weight: 500;
  color: var(--ink-3);
}

.chart {
  display: flex;
  align-items: flex-end;
  gap: 4px;
  height: 120px;
}
.col {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  height: 100%;
}
.cbar {
  flex: 1;
  width: 100%;
  display: flex;
  align-items: flex-end;
  border-radius: 4px;
  background: var(--surface-2);
  overflow: hidden;
}
.cbar i {
  display: block;
  width: 100%;
  border-radius: 4px;
  background: linear-gradient(180deg, var(--accent), var(--accent-deep));
  opacity: 0.9;
}
.cl {
  font-size: 8.5px;
  color: var(--ink-4);
}

.locs {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.locs li {
  display: flex;
  align-items: center;
  gap: 9px;
}
.li {
  font-size: 9.5px;
  color: var(--ink-4);
  width: 16px;
  flex: none;
}
.ln {
  width: 104px;
  flex: none;
  font-size: 11.5px;
  color: var(--ink-2);
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
.ltrack {
  flex: 1;
  height: 4px;
  border-radius: 2px;
  background: var(--surface-2);
  overflow: hidden;
}
.ltrack i {
  display: block;
  height: 100%;
  /* 不用 --jade：界面上的彩色只该来自照片和琥珀，地点排行是次要信息，走中性灰 */
  background: var(--ink-3);
  border-radius: 2px;
}
.locs b {
  font-size: 10.5px;
  color: var(--ink-3);
  font-weight: 500;
}

.full {
  width: calc(100% - 32px);
  margin: 24px 16px 0;
  height: 46px;
}
</style>
