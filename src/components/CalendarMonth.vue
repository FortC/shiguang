<script setup lang="ts">
import { computed } from 'vue'
import { WEEK_CN, monthGrid, todayKey } from '@/lib/date'
import { byDate, state } from '@/stores/app'
import { dayHue, ensureDayHue } from '@/lib/hue'

const props = defineProps<{ year: number; month: number }>()
const emit = defineEmits<{ (e: 'pick', date: string): void }>()

const weekdayLabels = computed(() => {
  const w = [...WEEK_CN]
  return state.settings.mondayFirst ? [...w.slice(1), w[0]] : w
})

const cells = computed(() => monthGrid(props.year, props.month, state.settings.mondayFirst))
const tk = todayKey()

function rec(key: string | null) {
  if (!key) return undefined
  const r = byDate.value.get(key)
  if (r?.photos[0]) ensureDayHue(key, r.photos[0])
  return r
}
function isFuture(key: string | null) {
  return !!key && key > tk
}
function dayNum(key: string) {
  return Number(key.slice(-2))
}
function hue(key: string | null) {
  return key ? dayHue(key) : 'transparent'
}
</script>

<template>
  <div class="cal">
    <div class="week">
      <span v-for="(w, i) in weekdayLabels" :key="i" class="wd">{{ w }}</span>
    </div>
    <div class="grid">
      <button
        v-for="(key, i) in cells"
        :key="i"
        class="cell"
        :class="{
          empty: !key,
          has: !!rec(key),
          shot: !!rec(key)?.photos[0],
          future: isFuture(key),
          today: key === tk,
        }"
        :disabled="!key"
        @click="key && emit('pick', key)"
      >
        <template v-if="key">
          <img
            v-if="rec(key)?.photos[0]"
            class="ph"
            :src="rec(key)!.photos[0]"
            alt=""
            loading="lazy"
            decoding="async"
          />
          <div v-if="rec(key)?.photos[0]" class="veil" />
          <i v-if="rec(key) && !rec(key)?.photos[0]" class="tint" :style="{ background: hue(key) }" />
          <span class="d num">{{ dayNum(key) }}</span>
          <i v-if="rec(key)?.starred" class="star" />
        </template>
      </button>
    </div>
  </div>
</template>

<style scoped>
.cal {
  padding: 0 14px;
}
.week {
  display: grid;
  grid-template-columns: repeat(7, 1fr);
  gap: 4px;
  margin-bottom: 6px;
}
.wd {
  text-align: center;
  font-size: 10px;
  color: var(--ink-3);
  letter-spacing: 0.02em;
}
.grid {
  display: grid;
  grid-template-columns: repeat(7, 1fr);
  gap: 4px;
}
.cell {
  position: relative;
  aspect-ratio: 1 / 1.1;
  border-radius: 11px;
  /* 没有记录的日子不铺底色，只留数字 —— 让有记录的日期自然浮出来 */
  background: transparent;
  overflow: hidden;
  transition: transform var(--dur-1) var(--ease-out), background-color var(--dur-2) ease;
}
.cell:active {
  transform: scale(0.93);
}
.cell.empty {
  background: transparent;
}
/* 未来的日期要显得「还没到」，但不能淡到读不出来 —— 0.38 时数字对底色只有 1.5:1 */
.cell.future {
  opacity: 0.62;
}
.cell.has:not(.shot) {
  background: var(--surface);
  box-shadow: var(--shadow-1);
}
.cell.today:not(.has) {
  background: var(--accent-wash);
}
.cell.today {
  box-shadow: inset 0 0 0 1.6px var(--accent);
}
.d {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 5px;
  text-align: center;
  font-size: 11px;
  font-weight: 500;
  color: var(--ink-3);
  z-index: 3;
  line-height: 1;
}
.cell.has:not(.shot) .d {
  color: var(--ink-2);
}
.cell.shot .d {
  color: #fff;
  text-shadow: 0 1px 5px rgba(0, 0, 0, 0.6);
}
.cell.today .d {
  color: var(--accent);
  font-weight: 700;
}
.cell.shot.today .d {
  color: #fff;
}
.ph {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.veil {
  position: absolute;
  inset: 0;
  z-index: 1;
  background: linear-gradient(180deg, rgba(0, 0, 0, 0) 42%, rgba(0, 0, 0, 0.46) 100%);
}
.tint {
  position: absolute;
  inset: 0;
  opacity: 0.14;
  z-index: 0;
}
.star {
  position: absolute;
  top: 6px;
  right: 6px;
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: var(--accent);
  z-index: 4;
  box-shadow: 0 0 0 2px rgba(255, 255, 255, 0.6);
}
.cell.shot .star {
  box-shadow: 0 0 0 2px rgba(0, 0, 0, 0.24);
}
</style>
