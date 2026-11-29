<script setup lang="ts">
import { computed, ref } from 'vue'
import { WEEK_CN, fromKey, toKey, todayKey, weekDays } from '@/lib/date'
import { byDate, state } from '@/stores/app'
import { dayHue, ensureDayHue } from '@/lib/hue'
import { useSwipe } from '@/lib/gesture'

const props = defineProps<{ anchor: string }>()
const emit = defineEmits<{
  (e: 'pick', date: string): void
  (e: 'shift', delta: number): void
}>()

const el = ref<HTMLElement | null>(null)
const tk = todayKey()

const days = computed(() => weekDays(fromKey(props.anchor), state.settings.mondayFirst))

const list = computed(() =>
  days.value.map((d) => {
    const key = toKey(d)
    const rec = byDate.value.get(key)
    const thumb = rec?.photos[0]
    if (thumb) ensureDayHue(key, thumb)
    return {
      key,
      dow: d.getDay(),
      num: d.getDate(),
      rec,
      thumb,
      today: key === tk,
      future: key > tk,
      hue: dayHue(key),
    }
  }),
)

useSwipe(el, {
  end(dx) {
    if (dx < -42) emit('shift', 1)
    else if (dx > 42) emit('shift', -1)
  },
}, { threshold: 14 })
</script>

<template>
  <div ref="el" class="ws">
    <button
      v-for="d in list"
      :key="d.key"
      class="cell"
      :class="{ today: d.today, future: d.future }"
      @click="emit('pick', d.key)"
    >
      <span class="wd">{{ WEEK_CN[d.dow] }}</span>
      <span class="disc" :class="{ shot: !!d.thumb, today: d.today }">
        <img v-if="d.thumb" :src="d.thumb" alt="" />
        <i v-if="d.thumb" class="veil" />
        <b class="n num">{{ d.num }}</b>
      </span>
      <i class="bar" :style="{ background: d.rec ? d.hue : 'transparent' }" />
    </button>
  </div>
</template>

<style scoped>
.ws {
  display: grid;
  grid-template-columns: repeat(7, 1fr);
  gap: 4px;
  touch-action: pan-y;
}
.cell {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  padding: 2px 0;
}
.wd {
  font-size: 10px;
  color: var(--ink-3);
  letter-spacing: 0.02em;
}
.disc {
  position: relative;
  width: 34px;
  height: 34px;
  border-radius: 12px;
  display: grid;
  place-items: center;
  background: var(--surface-2);
  overflow: hidden;
  transition: transform var(--dur-1) var(--ease-out), background-color var(--dur-2) var(--ease-out);
}
.n {
  position: relative;
  z-index: 2;
  font-size: 14px;
  font-weight: 600;
  color: var(--ink-2);
  line-height: 1;
}
.disc.shot .n {
  color: #fff;
  text-shadow: 0 1px 6px rgba(0, 0, 0, 0.55);
}
.veil {
  position: absolute;
  inset: 0;
  z-index: 1;
  background: linear-gradient(180deg, rgba(0, 0, 0, 0.1), rgba(0, 0, 0, 0.34));
}
img {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
  z-index: 0;
}
.disc.today {
  background: var(--accent);
}
.disc.today .n {
  color: var(--on-accent);
  text-shadow: none;
}
.cell.today .wd {
  color: var(--accent);
  font-weight: 600;
}
.cell:active .disc {
  transform: scale(0.9);
}
.bar {
  width: 14px;
  height: 3px;
  border-radius: 2px;
  transition: background-color var(--dur-3) ease;
}
.cell.future {
  opacity: 0.42;
}
</style>
