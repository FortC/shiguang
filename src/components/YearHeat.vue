<script setup lang="ts">
import { computed } from 'vue'
import { monthGrid, MONTH_CN, toKey } from '@/lib/date'
import { byDate, state } from '@/stores/app'

const props = defineProps<{ year: number }>()
const emit = defineEmits<{ (e: 'pick', date: string): void }>()

const months = computed(() =>
  Array.from({ length: 12 }, (_, m) => ({
    m,
    cells: monthGrid(props.year, m, state.settings.mondayFirst),
  })),
)

const today = toKey(new Date())

function has(key: string | null) {
  return !!key && byDate.value.has(key)
}
</script>

<template>
  <div class="yh">
    <div v-for="mm in months" :key="mm.m" class="blk">
      <div class="mh serif">{{ MONTH_CN[mm.m] }}</div>
      <div class="mg">
        <button
          v-for="(k, i) in mm.cells"
          :key="i"
          class="c"
          :class="{ e: !k, h: has(k), t: k === today, f: !!k && k > today }"
          :disabled="!k"
          @click="k && emit('pick', k)"
        />
      </div>
    </div>
  </div>
</template>

<style scoped>
.yh {
  padding: 4px 18px 8px;
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 16px 12px;
}
.blk {
}
.mh {
  font-size: 10.5px;
  color: var(--ink-3);
  letter-spacing: 0.1em;
  margin-bottom: 5px;
}
.mg {
  display: grid;
  grid-template-columns: repeat(7, 1fr);
  gap: 2px;
}
.c {
  aspect-ratio: 1;
  border-radius: 2px;
  background: var(--surface-3);
  transition: transform 0.15s ease;
}
.c.e {
  background: transparent;
}
.c.h {
  background: var(--accent);
}
.c.f {
  opacity: 0.34;
}
.c.t {
  background: var(--accent-wash);
  box-shadow: 0 0 0 1.6px var(--accent) inset;
}
.c.t.h {
  background: var(--accent-deep);
  box-shadow: none;
}
.c:active {
  transform: scale(0.8);
}
</style>
