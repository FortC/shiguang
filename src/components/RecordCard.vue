<script setup lang="ts">
import { computed } from 'vue'
import { fromKey, WEEK_CN } from '@/lib/date'
import { MOODS, WEATHERS } from '@/lib/meta'
import Glyph from './Glyph.vue'
import type { Rec } from '@/stores/app'

const props = defineProps<{ rec: Rec; showDate?: boolean; compact?: boolean }>()
defineEmits<{ (e: 'open'): void }>()

const d = computed(() => fromKey(props.rec.date))
const moodLabel = computed(() => MOODS.find((m) => m.key === props.rec.mood)?.label || '')
const weatherLabel = computed(() => WEATHERS.find((w) => w.key === props.rec.weather)?.label || '')
</script>

<template>
  <article class="rc press" :class="{ compact }" @click="$emit('open')">
    <div v-if="rec.photos[0]" class="media">
      <img :src="rec.photos[0]" alt="" />
      <span v-if="rec.photos.length > 1" class="cnt num">{{ rec.photos.length }}</span>
      <span v-if="showDate" class="date serif">
        {{ d.getMonth() + 1 }} 月 {{ d.getDate() }} 日
        <i>周{{ WEEK_CN[d.getDay()] }}</i>
      </span>
    </div>
    <div class="body">
      <p v-if="rec.text" class="txt serif">{{ rec.text }}</p>
      <p v-else class="txt serif empty-t">只留下了一张照片，没有说话。</p>
      <div class="meta">
        <span v-if="moodLabel" class="mi">
          <Glyph kind="mood" :name="rec.mood" :size="15" />{{ moodLabel }}
        </span>
        <span v-if="weatherLabel" class="mi">
          <Glyph kind="weather" :name="rec.weather" :size="15" />{{ weatherLabel }}
        </span>
        <span v-if="rec.location" class="mi loc">{{ rec.location }}</span>
      </div>
      <div v-if="rec.tags.length" class="tags">
        <span v-for="t in rec.tags" :key="t" class="tag">#{{ t }}</span>
      </div>
    </div>
  </article>
</template>

<style scoped>
.rc {
  background: var(--card);
  border: 1px solid var(--line-soft);
  border-radius: var(--r-lg);
  overflow: hidden;
  box-shadow: var(--shadow-sm);
}
.media {
  position: relative;
  aspect-ratio: 4 / 3.1;
  overflow: hidden;
  background: var(--paper-deep);
}
.media img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.cnt {
  position: absolute;
  right: 10px;
  top: 10px;
  font-size: 10px;
  color: #fff;
  background: rgba(0, 0, 0, 0.36);
  padding: 2px 7px;
  border-radius: 20px;
  backdrop-filter: blur(6px);
}
.date {
  position: absolute;
  left: 12px;
  bottom: 10px;
  color: #fff;
  font-size: 12px;
  letter-spacing: 0.1em;
  text-shadow: 0 1px 8px rgba(0, 0, 0, 0.5);
}
.date i {
  font-style: normal;
  opacity: 0.78;
  margin-left: 4px;
}
.body {
  padding: 13px 15px 15px;
}
.txt {
  margin: 0;
  font-size: 14px;
  line-height: 1.86;
  color: var(--ink);
  display: -webkit-box;
  -webkit-line-clamp: 4;
  -webkit-box-orient: vertical;
  overflow: hidden;
  letter-spacing: 0.02em;
}
.compact .txt {
  -webkit-line-clamp: 2;
}
.empty-t {
  color: var(--ink-3);
}
.meta {
  display: flex;
  align-items: center;
  gap: 13px;
  margin-top: 10px;
  font-size: 11.5px;
  color: var(--ink-2);
  flex-wrap: wrap;
}
.mi {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}
.loc {
  color: var(--ink-3);
  max-width: 160px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.tags {
  display: flex;
  gap: 9px;
  margin-top: 9px;
  flex-wrap: wrap;
}
.tag {
  font-size: 11px;
  color: var(--gold-deep);
  letter-spacing: 0.04em;
}
</style>
