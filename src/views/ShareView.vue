<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import AppBar from '@/components/AppBar.vue'
import Icon from '@/components/Icon.vue'
import { byDate, state } from '@/stores/app'
import { fromKey, WEEK_FULL } from '@/lib/date'
import { MOODS, WEATHERS } from '@/lib/meta'
import { DAY_STYLES, renderDayPoster, type DayStyle } from '@/lib/poster'
import { haptic, saveImage, shareImage } from '@/lib/native'
import { toast } from '@/lib/toast'

const route = useRoute()
const router = useRouter()
const key = computed(() => String(route.params.date))
const rec = computed(() => byDate.value.get(key.value))
const style = ref<DayStyle>((route.query.style as DayStyle) || 'paper')
const dataURL = ref('')
const busy = ref(true)

/** 一天有多张照片时，可以点缩略图挑一张放进海报 */
const photoIdx = ref(0)
const photos = computed(() => rec.value?.photos ?? [])

function pickPhoto(i: number) {
  if (i === photoIdx.value) return
  photoIdx.value = i
  haptic('light')
}

async function render() {
  if (!rec.value) {
    busy.value = false
    dataURL.value = ''
    return
  }
  busy.value = true
  try {
    const d = fromKey(key.value)
    const canvas = await renderDayPoster({
      date: key.value,
      weekday: WEEK_FULL[d.getDay()],
      text: rec.value.text,
      photo: photos.value[photoIdx.value] || '',
      photoCount: rec.value.photos.length,
      mood: MOODS.find((m) => m.key === rec.value!.mood)?.label,
      weather: WEATHERS.find((w) => w.key === rec.value!.weather)?.label,
      location: rec.value.location,
      nickname: state.settings.nickname,
      watermark: state.settings.watermark,
      signature: state.settings.signature,
      style: style.value,
    })
    dataURL.value = canvas.toDataURL('image/jpeg', 0.92)
  } catch {
    toast('海报生成失败，可能图片过大')
  }
  busy.value = false
}

onMounted(render)
watch(style, render)
watch(photoIdx, render)

async function save() {
  if (!dataURL.value || busy.value) return
  const r = await saveImage(dataURL.value, `拾光-${key.value}.jpg`)
  if (r === 'saved') toast('已保存到相册')
  else if (r === 'shared') toast('已交给系统分享')
}

async function share() {
  if (!dataURL.value) return
  haptic('light')
  await shareImage(dataURL.value, `拾光-${key.value}.jpg`, '我的照片日记')
}

function goBack() {
  if (typeof window !== 'undefined' && window.history.length > 1) router.back()
  else router.replace('/day/' + key.value)
}
</script>

<template>
  <div class="screen">
    <AppBar back title="分享卡片" />

    <div class="scroll">
      <div class="stage">
        <div class="paper">
          <img v-if="dataURL" :src="dataURL" alt="poster" :class="{ dim: busy }" />
          <div v-else-if="!rec" class="loading serif">这一天还没有记录</div>
          <div v-else class="loading serif">正在生成…</div>
        </div>
        <div v-if="photos.length > 1" class="psel">
          <button
            v-for="(p, i) in photos"
            :key="i"
            class="ps press"
            :class="{ on: i === photoIdx }"
            @click="pickPhoto(i)"
          >
            <img :src="p" alt="" />
          </button>
        </div>
      </div>

      <div class="picks">
        <button
          v-for="s in DAY_STYLES"
          :key="s.key"
          class="pk press"
          :class="{ on: style === s.key }"
          @click="style = s.key"
        >
          <span class="pk-t serif">{{ s.label }}</span>
          <span class="pk-d"><i v-for="(seg, i) in s.desc.split(' · ')" :key="i">{{ seg }}</i></span>
        </button>
      </div>

      <div style="height: 20px" />
    </div>

    <div class="bar">
      <button class="ghost press" @click="goBack">
        <Icon name="left" :size="16" /> 返回
      </button>
      <button class="save press" :disabled="busy || !dataURL" @click="save">保存到相册</button>
      <button class="share press" :disabled="busy || !dataURL" @click="share"><Icon name="share" :size="17" /></button>
    </div>
  </div>
</template>

<style scoped>
.stage {
  padding: 8px 26px 0;
  display: flex;
  flex-direction: column;
  align-items: center;
}
.paper {
  width: 100%;
  border-radius: 6px;
  overflow: hidden;
  background: var(--surface);
  box-shadow: var(--shadow-2);
  min-height: 300px;
  display: grid;
  place-items: center;
}
.paper img {
  width: 100%;
  display: block;
  transition: opacity 0.25s var(--ease-out);
}
.paper img.dim {
  opacity: 0.7;
}
.psel {
  display: flex;
  gap: 8px;
  margin-top: 14px;
  max-width: 100%;
  overflow-x: auto;
  padding: 2px;
  scrollbar-width: none;
}
.psel::-webkit-scrollbar {
  display: none;
}
.ps {
  flex: none;
  width: 42px;
  height: 42px;
  border-radius: 9px;
  overflow: hidden;
  opacity: 0.5;
  box-shadow: 0 0 0 1px var(--line-soft);
  transition: opacity var(--dur-2) var(--ease-out), box-shadow var(--dur-2) var(--ease-out);
}
.ps.on {
  opacity: 1;
  box-shadow: 0 0 0 2px var(--accent);
}
.ps img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}
.loading {
  font-size: 12px;
  color: var(--ink-3);
  letter-spacing: 0.2em;
  padding: 80px 0;
}

.picks {
  display: grid;
  grid-template-columns: repeat(5, 1fr);
  gap: 6px;
  padding: 20px 20px 0;
}
.pk {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: flex-start;
  gap: 4px;
  padding: 10px 3px 9px;
  border-radius: 10px;
  border: 1px solid var(--line-soft);
  background: var(--card);
}
.pk.on {
  border-color: var(--gold);
  background: var(--gold-wash);
}
.pk-t {
  font-size: 11.5px;
  color: var(--ink);
  letter-spacing: 0.06em;
}
/* 说明按「 · 」拆成两行：五张卡等高，也不再把词从中间切断 */
.pk-d {
  font-size: 9px;
  color: var(--ink-3);
  text-align: center;
  line-height: 1.4;
  padding: 0 1px;
  min-height: 2.8em;
  overflow: hidden;
}
.pk-d i {
  display: block;
  font-style: normal;
}
.bar {
  flex: none;
  display: flex;
  gap: 8px;
  padding: 10px 16px calc(12px + var(--safe-b));
  border-top: 1px solid var(--line-soft);
  background: var(--bar-bg);
  backdrop-filter: blur(16px);
}
.ghost {
  height: 46px;
  padding: 0 16px;
  border-radius: var(--r-md);
  border: 1px solid var(--line);
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 12.5px;
  color: var(--ink-2);
  background: var(--card);
}
.save {
  flex: 1;
  height: 46px;
  border-radius: var(--r-md);
  background: var(--btn-solid);
  color: var(--on-solid);
  box-shadow: var(--shadow-1);
  font-size: 13.5px;
  letter-spacing: 0.12em;
}
.share {
  width: 50px;
  height: 46px;
  border-radius: var(--r-md);
  border: 1px solid var(--line);
  display: grid;
  place-items: center;
  color: var(--ink-2);
  background: var(--card);
}
</style>
