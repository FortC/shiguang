<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import AppBar from '@/components/AppBar.vue'
import Icon from '@/components/Icon.vue'
import { byDate, state } from '@/stores/app'
import { fromKey, toKey, weekDays, weekOfYear } from '@/lib/date'
import { renderWeekPoster } from '@/lib/poster'
import { saveImage } from '@/lib/native'
import { toast } from '@/lib/toast'

const router = useRouter()
const anchor = ref(new Date())
const dataURL = ref('')
const busy = ref(true)
const watermark = ref(true)

const days = computed(() => {
  const ws = weekDays(anchor.value, state.settings.mondayFirst)
  const names = state.settings.mondayFirst
    ? ['一', '二', '三', '四', '五', '六', '日']
    : ['日', '一', '二', '三', '四', '五', '六']
  return ws.map((d, i) => {
    const k = toKey(d)
    const r = byDate.value.get(k)
    return {
      date: k,
      weekday: '周' + names[i],
      has: !!r,
      photo: r?.photos[0] || '',
      text: r?.text || '',
      record: r,
    }
  })
})

const weekLabel = computed(() => {
  const first = days.value[0].date
  const last = days.value[6].date
  const a = fromKey(first)
  const b = fromKey(last)
  return `${a.getMonth() + 1}.${a.getDate()} — ${b.getMonth() + 1}.${b.getDate()} · 第 ${weekOfYear(
    a,
    state.settings.mondayFirst,
  )} 周`
})

const count = computed(() => days.value.filter((d) => d.has).length)

async function render() {
  busy.value = true
  try {
    const canvas = await renderWeekPoster({
      days: days.value.map((d) => ({
        date: d.date,
        weekday: d.weekday,
        photo: d.photo,
        text: d.text,
        has: d.has,
      })),
      weekLabel: weekLabel.value,
      nickname: state.settings.nickname,
      watermark: watermark.value,
      signature: state.settings.signature,
    })
    dataURL.value = canvas.toDataURL('image/jpeg', 0.92)
  } catch {
    toast('长图生成失败')
  }
  busy.value = false
}

onMounted(render)
watch([days, watermark], render)

function shiftWeek(delta: number) {
  const d = new Date(anchor.value)
  d.setDate(d.getDate() + delta * 7)
  anchor.value = d
}

async function save() {
  if (!dataURL.value || busy.value) return
  const r = await saveImage(dataURL.value, `拾光-一周日常-${days.value[0].date}.jpg`)
  if (r === 'saved') toast('已保存长图到相册')
  else if (r === 'shared') toast('已交给系统分享')
}

</script>

<template>
  <div class="screen">
    <AppBar back title="一周日常" />

    <div class="scroll">
      <div class="wk-nav">
        <button class="arw press" @click="shiftWeek(-1)"><Icon name="left" :size="16" /></button>
        <div class="wlabel">
          <p class="wl1 serif">{{ weekLabel }}</p>
          <p class="wl2">已记录 {{ count }} / 7 天</p>
        </div>
        <button class="arw press" @click="shiftWeek(1)" :disabled="days[6].date >= toKey(new Date())">
          <Icon name="right" :size="16" />
        </button>
      </div>

      <div class="list">
        <button
          v-for="d in days"
          :key="d.date"
          class="row press"
          @click="d.has ? router.push('/day/' + d.date) : router.push('/edit/' + d.date)"
        >
          <div class="rw-l">
            <span class="rwd serif">{{ d.weekday }}</span>
            <span class="rwn num serif">{{ Number(d.date.slice(-2)) }}</span>
          </div>
          <div class="rw-m" :class="{ none: !(d.has && d.photo) }">
            <img v-if="d.has && d.photo" :src="d.photo" alt="" />
            <div v-else class="rw-empty serif">未记录</div>
          </div>
          <div class="rw-r">
            <p v-if="d.has" class="rwt serif">{{ d.text || '只有照片，没有文字。' }}</p>
            <p v-else class="rwh">点一下补上这一天</p>
          </div>
        </button>
      </div>

      <div class="preview">
        <p class="pv-h serif">长图预览</p>
        <div class="pv-box">
          <img v-if="dataURL && !busy" :src="dataURL" alt="week poster" />
          <div v-else class="pv-load serif">生成中…</div>
        </div>
      </div>

      <label class="wm">
        <input v-model="watermark" type="checkbox" />
        <span>显示水印</span>
      </label>

      <div style="height: 24px" />
    </div>

    <div class="bar">
      <button class="save press" :disabled="busy" @click="save">保存一周长图</button>
    </div>
  </div>
</template>

<style scoped>
.wk-nav {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px 20px 6px;
}
.arw {
  width: 30px;
  height: 30px;
  display: grid;
  place-items: center;
  border-radius: 50%;
  border: 1px solid var(--line);
  background: var(--card);
  color: var(--ink-2);
  flex: none;
}
.arw:disabled {
  opacity: 0.4;
}
.wlabel {
  flex: 1;
  text-align: center;
}
.wl1 {
  margin: 0;
  font-size: 13.5px;
  letter-spacing: 0.1em;
  color: var(--ink);
}
.wl2 {
  margin: 4px 0 0;
  font-size: 10.5px;
  color: var(--ink-3);
  letter-spacing: 0.08em;
}

.list {
  padding: 14px 20px 0;
}
.row {
  display: grid;
  grid-template-columns: 42px 62px 1fr;
  gap: 12px;
  align-items: center;
  width: 100%;
  padding: 11px 0;
  border-bottom: 1px solid var(--line-soft);
  text-align: left;
}
.rw-l {
  display: flex;
  flex-direction: column;
  gap: 1px;
}
.rwd {
  font-size: 9.5px;
  color: var(--ink-3);
  letter-spacing: 0.06em;
}
.rwn {
  font-size: 20px;
  color: var(--ink);
}
.rw-m {
  width: 62px;
  height: 62px;
  border-radius: 7px;
  overflow: hidden;
  background: var(--paper-deep);
}
.rw-m img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
/* 没记录的日子只留一圈虚线：整屏灰方块太重，虚线更像「这里还空着」 */
.rw-m.none {
  background: transparent;
}
.rw-empty {
  width: 100%;
  height: 100%;
  display: grid;
  place-items: center;
  font-size: 9.5px;
  color: var(--ink-3);
  border: 1px dashed var(--line);
  border-radius: 7px;
  letter-spacing: 0.08em;
}
.rw-r {
  min-width: 0;
}
.rwt {
  margin: 0;
  font-size: 12px;
  line-height: 1.7;
  color: var(--ink-2);
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.rwh {
  margin: 0;
  font-size: 11px;
  color: var(--ink-3);
}

.preview {
  padding: 24px 20px 0;
}
.pv-h {
  font-size: 12px;
  color: var(--ink-2);
  letter-spacing: 0.16em;
  margin: 0 0 10px;
}
.pv-box {
  border-radius: 8px;
  overflow: hidden;
  background: var(--surface);
  box-shadow: var(--shadow-2);
  min-height: 200px;
  display: grid;
  place-items: center;
}
.pv-box img {
  width: 100%;
  display: block;
}
.pv-load {
  padding: 60px 0;
  font-size: 11px;
  color: var(--ink-3);
  letter-spacing: 0.2em;
}

.wm {
  display: flex;
  align-items: center;
  gap: 8px;
  justify-content: center;
  margin-top: 18px;
  font-size: 11.5px;
  color: var(--ink-3);
}
.wm input {
  accent-color: var(--gold-deep);
}

.bar {
  flex: none;
  padding: 10px 16px calc(12px + var(--safe-b));
  border-top: 1px solid var(--line-soft);
  background: var(--bar-bg);
  backdrop-filter: blur(16px);
}
.save {
  width: 100%;
  height: 46px;
  border-radius: var(--r-md);
  background: var(--btn-solid);
  color: var(--on-solid);
  box-shadow: var(--shadow-1);
  font-size: 13.5px;
  letter-spacing: 0.12em;
}
</style>
