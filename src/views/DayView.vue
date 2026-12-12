<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import AppBar from '@/components/AppBar.vue'
import Icon from '@/components/Icon.vue'
import Glyph from '@/components/Glyph.vue'
import Sheet from '@/components/Sheet.vue'
import PhotoViewer from '@/components/PhotoViewer.vue'
import { byDate, deleteRecord, restoreRecords, toggleStar, state } from '@/stores/app'
import { fromKey, toKey, todayKey, WEEK_FULL, dayOfYear, fmtCN, relativeCN } from '@/lib/date'
import { MOODS, WEATHERS } from '@/lib/meta'
import { snack, toast } from '@/lib/toast'
import { haptic } from '@/lib/native'
import { askConfirm } from '@/lib/dialog'
import { useSwipe } from '@/lib/gesture'
import { dayHueAsync } from '@/lib/hue'
import { findEchoes, echoLabel, type Echo } from '@/lib/echo'

const route = useRoute()
const router = useRouter()

const key = computed(() => String(route.params.date))
const rec = computed(() => byDate.value.get(key.value))
const tk = todayKey()

const idx = ref(0)
const menuOpen = ref(false)

const d = computed(() => fromKey(key.value))
const mood = computed(() => MOODS.find((m) => m.key === rec.value?.mood))
const weather = computed(() => WEATHERS.find((w) => w.key === rec.value?.weather))
const doy = computed(() => dayOfYear(d.value))

const prevKey = computed(() => {
  const x = fromKey(key.value)
  x.setDate(x.getDate() - 1)
  return toKey(x)
})
const nextKey = computed(() => {
  const x = fromKey(key.value)
  x.setDate(x.getDate() + 1)
  const k = toKey(x)
  return k > tk ? '' : k
})

const scrollEl = ref<HTMLElement | null>(null)

useSwipe(
  scrollEl,
  {
    end(dx) {
      if (dx > 60) go(prevKey.value)
      else if (dx < -60 && nextKey.value) go(nextKey.value)
    },
  },
  { threshold: 16 },
)

function go(k: string) {
  if (!k) return
  haptic('light')
  idx.value = 0
  router.replace('/day/' + k)
}

/* ---------------- 同色回响 ---------------- */
/*
 * 找出历史上和这一天「看着是同一种颜色」的日子。
 *
 * 只有当天的照片能算出主色时才有意义；而候选要覆盖全部历史，
 * 所以这里会批量解码历史封面。6 路并发 + 结果缓存，同一批图第二次算几乎瞬时。
 * token 用来丢弃过期结果：用户快速翻日子时，先发起的请求可能后返回。
 */
const echoes = ref<Echo[]>([])
const echoPending = ref(false)
let echoToken = 0

async function loadEchoes(date: string, cover: string) {
  const token = ++echoToken
  echoPending.value = true
  echoes.value = []
  try {
    const self = await dayHueAsync(date, cover)
    if (token !== echoToken || !self) return

    const candidates = state.records
      .filter((r) => r.photos.length > 0)
      .map((r) => ({ date: r.date, src: r.photos[0] }))

    const found = await findEchoes(date, self, candidates)
    if (token !== echoToken) return
    echoes.value = found
  } finally {
    if (token === echoToken) echoPending.value = false
  }
}

watch(
  // 日期变了、照片张数或封面图变化（含拖动排序换封面）都要重算同色回响
  () => {
    const cover = rec.value?.photos[0] || ''
    return `${key.value}|${rec.value?.photos.length ?? 0}|${cover.length}:${cover.slice(-32)}`
  },
  () => {
    const r = rec.value
    if (!r || !r.photos.length) {
      echoToken++
      echoes.value = []
      echoPending.value = false
      return
    }
    void loadEchoes(r.date, r.photos[0])
  },
  { immediate: true },
)

/* ---------------- 图片区手势 ---------------- */
/* 横向：多张照片切图，单张照片切日期；纵向：在页面顶部下拉打开原图 */

const viewerOpen = ref(false)
const ar = ref('4 / 3.5')
const gdx = ref(0)
const pullY = ref(0)
const dragging = ref(false)
let gAxis: '' | 'x' | 'y' = ''
let gsx = 0
let gsy = 0
let gmx = 0
let gMoved = false

const photos = computed(() => rec.value?.photos ?? [])

/** 容器高度跟着当前照片的比例走，尽量做到「不多不少刚好装下」 */
watch(
  () => photos.value[idx.value],
  (src) => {
    if (!src) return
    const im = new Image()
    im.onload = () => {
      if (!im.naturalWidth || !im.naturalHeight) return
      const r = im.naturalWidth / im.naturalHeight
      ar.value = String(Math.min(1.85, Math.max(0.62, r)))
    }
    im.src = src
  },
  { immediate: true },
)

const trackStyle = computed(() => ({
  transform: `translateX(calc(${-idx.value * 100}% + ${gdx.value}px))`,
}))

function gStart(e: TouchEvent) {
  if (e.touches.length !== 1) return
  gsx = e.touches[0].clientX
  gsy = e.touches[0].clientY
  gAxis = ''
  gdx.value = 0
  gmx = 0
  pullY.value = 0
  gMoved = false
}

function gMove(e: TouchEvent) {
  if (e.touches.length !== 1) return
  const t = e.touches[0]
  const mx = t.clientX - gsx
  const my = t.clientY - gsy
  if (!gAxis) {
    if (Math.abs(mx) < 10 && Math.abs(my) < 10) return
    gAxis = Math.abs(mx) > Math.abs(my) ? 'x' : 'y'
    dragging.value = gAxis === 'x'
    gMoved = true
  }
  if (gAxis === 'x') {
    gmx = mx
    // 告诉 WebView 这次横滑归我们处理，别让它拿去做纵向滚动（否则会发 touchcancel）
    if (e.cancelable) e.preventDefault()
    const n = photos.value.length
    if (n <= 1) {
      // 只有一张图时横向手势留给翻日期，图片本身不动
      gdx.value = 0
    } else {
      // 首尾给阻尼，暗示已经到头
      const edge = (idx.value === 0 && mx > 0) || (idx.value === n - 1 && mx < 0)
      gdx.value = mx * (edge ? 0.3 : 1)
    }
  } else if (my > 0 && (scrollEl.value?.scrollTop ?? 0) <= 0) {
    // 只有页面已经在顶部时，下拉才算是「看原图」，否则让页面正常回滚
    pullY.value = my * 0.55
    if (e.cancelable) e.preventDefault()
  }
}

function gEnd() {
  if (gAxis === 'x') {
    const n = photos.value.length
    if (n > 1) {
      if (gmx < -58 && idx.value < n - 1) {
        idx.value += 1
        haptic('light')
      } else if (gmx > 58 && idx.value > 0) {
        idx.value -= 1
        haptic('light')
      }
    } else {
      // 只有一张图时，横滑仍然用于翻日期
      if (gmx < -58 && nextKey.value) go(nextKey.value)
      else if (gmx > 58) go(prevKey.value)
    }
  } else if (gAxis === 'y' && pullY.value > 42) {
    openViewer(idx.value, false)
  }
  gdx.value = 0
  gmx = 0
  pullY.value = 0
  dragging.value = false
  gAxis = ''
}

const galleryStyle = computed(() => {
  const s: Record<string, string> = { '--ar': ar.value }
  if (pullY.value > 0) {
    s.transform = `translateY(${pullY.value}px) scale(${Math.max(0.88, 1 - pullY.value / 1400)})`
  }
  return s
})

const viewerItems = computed(() =>
  (rec.value?.photos ?? []).map((p) => ({ src: p, date: key.value })),
)

function openViewer(i: number, byTap = true) {
  // 手势（横滑 / 下拉）不算点击，别把滑完那一下当成"点开看原图"
  if (byTap && gMoved) return
  viewerOpen.value = true
  idx.value = i
  haptic('light')
}

/** 视频默认静音循环播放，点一下暂停/继续 */
function toggleVid(e: Event) {
  const el = e.currentTarget as HTMLVideoElement
  if (el.paused) void el.play().catch(() => undefined)
  else el.pause()
}

function onStar() {
  if (!rec.value) return
  const on = toggleStar(rec.value.id)
  haptic('select')
  toast(on ? '已收藏这一天' : '已取消收藏')
}

async function del() {
  const r = rec.value
  if (!r) return
  menuOpen.value = false
  const ok = await askConfirm({
    title: '删除这条记录？',
    message: '照片和文字都会从本机删除，可以在 5 秒内撤销。',
    confirmText: '删除',
    danger: true,
  })
  if (!ok) return
  const removed = deleteRecord(r.id)
  if (!removed) return
  haptic('success')
  router.replace('/today')
  snack('已删除 ' + fmtCN(r.date) + ' 的记录', '撤销', () => {
    restoreRecords([removed])
    toast('已恢复')
  })
}
</script>

<template>
  <div class="screen">
    <AppBar back transparent>
      <template #right>
        <button v-if="rec" class="ib press" :aria-label="rec.starred ? '取消收藏' : '收藏'" @click="onStar">
          <Icon name="star" :size="19" :fill="rec.starred" :style="rec.starred ? 'color:var(--accent)' : ''" />
        </button>
        <button class="ib press" aria-label="更多" @click="menuOpen = true"><Icon name="more" :size="20" /></button>
      </template>
    </AppBar>

    <div v-if="!rec" ref="scrollEl" class="scroll">
      <div class="empty">
        <p class="empty-d num">{{ d.getDate() }}</p>
        <p class="empty-m">{{ d.getFullYear() }} 年 {{ d.getMonth() + 1 }} 月 · {{ WEEK_FULL[d.getDay()] }}</p>
        <p class="empty-t">这一天还没有记录</p>
        <button v-if="key <= tk" class="btn-solid press" @click="router.replace('/edit/' + key)">补记这一天</button>
        <div class="empty-nav">
          <button class="en press" @click="go(prevKey)"><Icon name="left" :size="15" />前一天</button>
          <button v-if="nextKey" class="en press" @click="go(nextKey)">后一天<Icon name="right" :size="15" /></button>
        </div>
      </div>
    </div>

    <div v-else ref="scrollEl" class="scroll">
      <!-- 图片：横滑切图 / 下拉看原图 -->
      <div
        v-if="rec.photos.length"
        class="gallery"
        :style="galleryStyle"
        @touchstart.stop="gStart"
        @touchmove.stop="gMove"
        @touchend.stop="gEnd"
        @touchcancel.stop="gEnd"
      >
        <!-- 极端比例的图会被 contain 出黑边，用同图模糊铺底兜住 -->
        <img class="bleed" :src="rec.photos[idx]" alt="" aria-hidden="true" />
        <div class="track" :class="{ drag: dragging }" :style="trackStyle">
          <img
            v-for="(p, i) in rec.photos"
            :key="i"
            :src="p"
            alt=""
            @click="openViewer(i)"
          />
        </div>
        <div class="scrim" />
        <div v-if="rec.photos.length > 1" class="dots">
          <button v-for="(p, i) in rec.photos" :key="i" class="dot" :class="{ on: i === idx }" @click="idx = i" />
        </div>
        <span v-if="rec.photos.length > 1" class="cnt num">{{ idx + 1 }} / {{ rec.photos.length }}</span>
      </div>
      <div v-else-if="!rec.videos.length" class="noimg">
        <span>这一天只留下了文字</span>
      </div>

      <!-- 正文 -->
      <div class="body" :class="{ overlap: !!rec.photos.length }">
        <div class="dateblock">
          <div class="dnum num">{{ d.getDate() }}</div>
          <div class="dmeta">
            <p class="dm1 num">{{ d.getFullYear() }} · {{ String(d.getMonth() + 1).padStart(2, '0') }}</p>
            <p class="dm2">{{ WEEK_FULL[d.getDay()] }} · 第 {{ doy }} 天 · {{ relativeCN(key) }}</p>
          </div>
        </div>

        <div v-if="mood || weather || rec.location" class="chips">
          <span v-if="mood" class="chip"><Glyph kind="mood" :name="rec.mood" :size="14" />{{ mood.label }}</span>
          <span v-if="weather" class="chip"><Glyph kind="weather" :name="rec.weather" :size="14" />{{ weather.label }}</span>
          <span v-if="rec.location" class="chip"><Icon name="pin" :size="13" />{{ rec.location }}</span>
        </div>

        <div class="rule"><i /></div>

        <p v-if="rec.text" class="txt">{{ rec.text }}</p>
        <p v-else class="txt faint">没有写下文字，只有这一天的光影。</p>

        <div v-if="rec.tags.length" class="tags">
          <button v-for="t in rec.tags" :key="t" class="tag press" @click="router.push('/search?tag=' + encodeURIComponent(t))">#{{ t }}</button>
        </div>

        <!-- 魔法工坊生成的视频：静音循环播放，点一下可以暂停 -->
        <div v-if="rec.videos.length" class="vids">
          <video
            v-for="(v, i) in rec.videos"
            :key="i"
            :src="v"
            class="vid"
            autoplay
            loop
            muted
            playsinline
            preload="metadata"
            @click="toggleVid"
          />
        </div>

        <!-- 同色回响：历史上的今天，是同一个颜色 -->
        <div v-if="echoes.length" class="echo">
          <p class="echo-hd">同色的日子</p>
          <div class="echo-row">
            <button v-for="e in echoes" :key="e.date" class="echo-item press" @click="go(e.date)">
              <span class="echo-dot" :style="{ background: e.hue }" />
              <span class="echo-date num">{{ echoLabel(e.date, key) }}</span>
            </button>
          </div>
        </div>

        <div class="daynav">
          <button class="dn press" @click="go(prevKey)">
            <Icon name="left" :size="14" />
            <span>{{ fromKey(prevKey).getMonth() + 1 }}/{{ fromKey(prevKey).getDate() }}</span>
          </button>
          <button v-if="nextKey" class="dn press" @click="go(nextKey)">
            <span>{{ fromKey(nextKey).getMonth() + 1 }}/{{ fromKey(nextKey).getDate() }}</span>
            <Icon name="right" :size="14" />
          </button>
        </div>
      </div>
    </div>

    <Sheet :open="menuOpen" title="记录操作" @close="menuOpen = false">
      <div class="menu">
        <button v-if="rec" class="mrow press" @click="menuOpen = false; router.push('/edit/' + key)">
          <Icon name="edit" :size="18" /><span>编辑这条记录</span>
        </button>
        <button v-if="rec" class="mrow press" @click="menuOpen = false; router.push('/share/' + key)">
          <Icon name="share" :size="18" /><span>生成分享卡片</span>
        </button>
        <button v-if="rec" class="mrow press" @click="menuOpen = false; router.push('/magic/' + key)">
          <Icon name="sparkle" :size="18" /><span>魔法工坊</span>
        </button>
        <button v-if="rec" class="mrow press" @click="menuOpen = false; onStar()">
          <Icon name="star" :size="18" :fill="rec.starred" /><span>{{ rec.starred ? '取消收藏' : '收藏这一天' }}</span>
        </button>
        <button v-if="rec" class="mrow press danger" @click="del">
          <Icon name="trash" :size="18" /><span>删除这条记录</span>
        </button>
      </div>
    </Sheet>

    <PhotoViewer
      v-model:index="idx"
      :open="viewerOpen"
      :items="viewerItems"
      @close="viewerOpen = false"
    />
  </div>
</template>

<style scoped>
.ib {
  width: 36px;
  height: 36px;
  display: grid;
  place-items: center;
  color: var(--ink);
  border-radius: 50%;
}
.ib:active {
  background: var(--surface-2);
}

.gallery {
  position: relative;
  overflow: hidden;
  /* 图片区的 z-index 只在内部生效，不能盖到下面上浮的正文卡片上 */
  isolation: isolate;
  width: 100%;
  aspect-ratio: var(--ar, 4 / 3.5);
  min-height: 240px;
  max-height: 62vh;
  background: #0b0b0c;
  /* 纵向留给页面滚动，横向完全由手势接管 */
  touch-action: pan-y;
  transition: transform 0.24s var(--ease-out);
}
.bleed {
  position: absolute;
  z-index: 0;
  inset: -30px;
  width: calc(100% + 60px);
  height: calc(100% + 60px);
  object-fit: cover;
  filter: blur(22px) saturate(1.3) brightness(0.55);
  pointer-events: none;
}
.track {
  position: relative;
  z-index: 1;
  display: flex;
  height: 100%;
  transition: transform 0.4s var(--ease-spring);
  will-change: transform;
}
.track.drag {
  transition: none;
}
.track img {
  width: 100%;
  height: 100%;
  flex: none;
  object-fit: contain;
  -webkit-user-select: none;
  user-select: none;
}
.scrim {
  position: absolute;
  z-index: 2;
  inset: 0;
  pointer-events: none;
  background: linear-gradient(180deg, rgba(0, 0, 0, 0.28) 0%, rgba(0, 0, 0, 0) 26%);
}
.dots {
  position: absolute;
  z-index: 3;
  left: 0;
  right: 0;
  /* 正文卡片会上浮 18px 盖住图片底部，圆点留出余量别贴边 */
  bottom: 30px;
  display: flex;
  justify-content: center;
  gap: 5px;
}
.dot {
  width: 5px;
  height: 5px;
  border-radius: var(--r-pill);
  background: rgba(255, 255, 255, 0.45);
  transition: all var(--dur-2) var(--ease-out);
}
.dot.on {
  width: 16px;
  background: #fff;
}
.cnt {
  position: absolute;
  z-index: 3;
  top: 12px;
  right: 14px;
  font-size: 10.5px;
  color: #fff;
  background: rgba(0, 0, 0, 0.32);
  padding: 3px 8px;
  border-radius: var(--r-pill);
  backdrop-filter: blur(8px);
}
.noimg {
  padding: 44px 18px 10px;
}.noimg span {
  display: block;
  padding: 40px 0;
  text-align: center;
  font-size: 12px;
  color: var(--ink-4);
  letter-spacing: 0.08em;
  border-radius: var(--r-lg);
  background: var(--surface-2);
}

/* 魔法工坊的视频 */
.vids {
  display: grid;
  gap: 10px;
  margin: 16px 0 4px;
}
.vid {
  width: 100%;
  max-height: 62vh;
  display: block;
  border-radius: var(--r-lg);
  background: var(--surface-2);
  object-fit: contain;
}

.body {
  padding: 22px 22px 8px;
  background: var(--bg);
}
.body.overlap {
  position: relative;
  margin-top: -18px;
  border-radius: 22px 22px 0 0;
}
.dateblock {
  display: flex;
  align-items: flex-start;
  gap: 12px;
}
.dnum {
  font-size: 46px;
  line-height: 0.86;
  font-weight: 600;
  letter-spacing: -0.04em;
  color: var(--ink);
}
.dmeta {
  flex: 1;
  padding-top: 2px;
}
.dm1 {
  margin: 0;
  font-size: 11.5px;
  font-weight: 600;
  letter-spacing: 0.12em;
  color: var(--ink-2);
}
.dm2 {
  margin: 5px 0 0;
  font-size: 10.5px;
  letter-spacing: 0.02em;
  color: var(--ink-3);
}

.chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 16px;
}
.chip {
  height: 28px;
  padding: 0 11px;
  background: var(--surface);
  box-shadow: inset 0 0 0 1px var(--line-soft);
  font-size: 11.5px;
}

.rule {
  margin: 20px 0 18px;
  height: 1px;
  background: var(--line);
  position: relative;
}
.rule i {
  position: absolute;
  left: 0;
  top: -1px;
  width: 30px;
  height: 2px;
  background: var(--accent);
  border-radius: 1px;
}

.txt {
  margin: 0;
  font-family: var(--font-read);
  font-size: 15.5px;
  line-height: 2.02;
  letter-spacing: 0.02em;
  color: var(--ink);
  white-space: pre-wrap;
  word-break: break-word;
}
.txt.faint {
  color: var(--ink-3);
}
.tags {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 20px;
}
.tag {
  height: 28px;
  padding: 0 11px;
  border-radius: var(--r-pill);
  background: var(--accent-wash);
  color: var(--accent);
  font-size: 11.5px;
}

/* 同色回响：结果通常要解几张图才出来，所以用淡入上浮，避免「啪」地插进来 */
.echo {
  margin-top: 26px;
  animation: echo-in 0.42s var(--ease-out) both;
}
.echo-hd {
  margin: 0 0 9px;
  font-size: 11.5px;
  letter-spacing: 0.04em;
  color: var(--ink-3);
}
.echo-row {
  display: flex;
  flex-wrap: wrap;
  gap: 7px;
}
.echo-item {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  height: 33px;
  padding: 0 12px 0 8px;
  border-radius: var(--r-pill);
  background: var(--surface-2);
}
.echo-dot {
  width: 13px;
  height: 13px;
  border-radius: 50%;
  flex: none;
  /* 浅色色块在浅底上会糊掉，加一道极淡的内描边兜住轮廓 */
  box-shadow: inset 0 0 0 1px rgba(0, 0, 0, 0.07);
}
.echo-date {
  font-size: 12px;
  color: var(--ink-2);
}
@keyframes echo-in {
  from {
    opacity: 0;
    transform: translateY(6px);
  }
  to {
    opacity: 1;
    transform: none;
  }
}

.daynav {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-top: 28px;
  padding-top: 14px;
  border-top: 1px solid var(--line-soft);
}
.dn {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  height: 32px;
  padding: 0 10px;
  border-radius: var(--r-pill);
  background: var(--surface);
  box-shadow: inset 0 0 0 1px var(--line-soft);
  font-size: 11.5px;
  color: var(--ink-2);
  min-width: 62px;
  justify-content: center;
}
.dn[disabled] {
  opacity: 0.4;
}

.empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 72px 24px 0;
  text-align: center;
}
.empty-d {
  margin: 0;
  font-size: 64px;
  font-weight: 600;
  line-height: 1;
  letter-spacing: -0.05em;
  color: var(--ink-4);
}
.empty-m {
  margin: 10px 0 0;
  font-size: 11.5px;
  color: var(--ink-3);
  letter-spacing: 0.06em;
}
.empty-t {
  margin: 26px 0 18px;
  font-size: 13px;
  color: var(--ink-3);
}
.empty-nav {
  display: flex;
  gap: 10px;
  margin-top: 36px;
}
.en {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  height: 34px;
  padding: 0 13px;
  border-radius: var(--r-pill);
  background: var(--surface);
  box-shadow: inset 0 0 0 1px var(--line-soft);
  font-size: 11.5px;
  color: var(--ink-2);
}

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
</style>
