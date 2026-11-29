<script setup lang="ts">
/**
 * 全屏原图查看器
 *
 * - 等比完整显示（contain），不裁切
 * - 左右拖动切换上一张 / 下一张，首尾有阻尼回弹
 * - 下滑关闭，跟手位移 + 背景渐隐
 * - 单击图片关闭，双击不处理（避免误触）
 */
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import Icon from '@/components/Icon.vue'
import { onBack } from '@/lib/native'

export type ViewerItem = { src: string; date?: string }

const props = defineProps<{ open: boolean; items: ViewerItem[]; index: number }>()
const emit = defineEmits<{ (e: 'close'): void; (e: 'update:index', v: number): void }>()

const cur = computed(() => props.items[props.index])
const dx = ref(0)
const dy = ref(0)
const axis = ref<'' | 'x' | 'y'>('')
let sx = 0
let sy = 0

function onStart(e: TouchEvent) {
  if (e.touches.length !== 1) return
  sx = e.touches[0].clientX
  sy = e.touches[0].clientY
  axis.value = ''
  dx.value = 0
  dy.value = 0
}

function onMove(e: TouchEvent) {
  if (e.touches.length !== 1 || !props.open) return
  const t = e.touches[0]
  const mx = t.clientX - sx
  const my = t.clientY - sy
  if (!axis.value) {
    if (Math.abs(mx) < 8 && Math.abs(my) < 8) return
    axis.value = Math.abs(mx) > Math.abs(my) ? 'x' : 'y'
  }
  if (axis.value === 'x') {
    const edge =
      (props.index === 0 && mx > 0) || (props.index === props.items.length - 1 && mx < 0)
    dx.value = edge ? mx * 0.3 : mx
  } else if (my > 0) {
    dy.value = my
  } else {
    dy.value = my * 0.25
  }
  if (e.cancelable) e.preventDefault()
}

function onEnd() {
  if (axis.value === 'x') {
    if (dx.value < -62 && props.index < props.items.length - 1) emit('update:index', props.index + 1)
    else if (dx.value > 62 && props.index > 0) emit('update:index', props.index - 1)
  } else if (axis.value === 'y' && dy.value > 110) {
    emit('close')
  }
  dx.value = 0
  dy.value = 0
  axis.value = ''
}

/** 拖动时背景跟着变暗，松手回弹 */
const veil = computed(() => {
  if (axis.value === 'y') return Math.max(0.25, 1 - dy.value / 460)
  return 1
})
const trackStyle = computed(() => ({
  transform: `translate3d(calc(${-props.index * 100}% + ${dx.value}px), ${dy.value}px, 0)`,
}))
/** 底色只在最下层兜底；下滑时整层变透，露出下面的页面 */
const wrapStyle = computed(() => ({
  background: `rgba(11, 11, 12, ${veil.value})`,
}))

let offBack: (() => void) | null = null

watch(
  () => props.open,
  (v) => {
    document.body.style.overflow = v ? 'hidden' : ''
    if (v) {
      offBack = onBack(() => {
        emit('close')
        return true
      })
    } else {
      offBack?.()
      offBack = null
    }
  },
)

onBeforeUnmount(() => {
  offBack?.()
  document.body.style.overflow = ''
})
</script>

<template>
  <Teleport to=".viewport" v-if="open && cur">
    <div class="vw" :style="wrapStyle">
      <!-- 用当前这张图自己做背景：放大、重度模糊，图片比例再极端也看不到生硬的黑框 -->
      <div class="glow-wrap" :style="{ opacity: veil }">
        <Transition name="g" appear>
          <img :key="index" class="glow" :src="cur.src" alt="" aria-hidden="true" />
        </Transition>
        <div class="shade" />
      </div>

      <header class="hd">
        <button class="x press" aria-label="关闭" @click="emit('close')">
          <Icon name="close" :size="18" :stroke="2" />
        </button>
        <span v-if="items.length > 1" class="cnt num">{{ index + 1 }} / {{ items.length }}</span>
      </header>

      <div class="stage" @touchstart="onStart" @touchmove="onMove" @touchend="onEnd" @touchcancel="onEnd">
        <div class="track" :style="trackStyle">
          <div v-for="(it, i) in items" :key="i" class="frame">
            <img :src="it.src" alt="" :class="{ dim: i !== index }" />
          </div>
        </div>
      </div>

      <footer class="ft">
        <span v-if="cur.date" class="date num">{{ cur.date.replace(/-/g, ' · ') }}</span>
      </footer>
    </div>
  </Teleport>
</template>

<style scoped>
.vw {
  position: absolute;
  inset: 0;
  z-index: 96;
  display: flex;
  flex-direction: column;
  color: #fff;
  overflow: hidden;
  animation: vw-in 0.22s ease both;
}
@keyframes vw-in {
  from {
    opacity: 0;
  }
}
/* 模糊铺底：向外扩 48px，避免 blur 采样到元素外露白边 */
.glow-wrap {
  position: absolute;
  inset: 0;
  pointer-events: none;
  transition: opacity 0.12s linear;
}
.glow {
  position: absolute;
  inset: -48px;
  width: calc(100% + 96px);
  height: calc(100% + 96px);
  object-fit: cover;
  filter: blur(28px) saturate(1.35) brightness(0.5);
  transform: scale(1.06);
  will-change: opacity;
}
.g-enter-active,
.g-leave-active {
  transition: opacity 0.4s ease;
}
.g-enter-from,
.g-leave-to {
  opacity: 0;
}
/* 上下压暗，保证按钮和日期在任何亮度的照片上都读得清 */
.shade {
  position: absolute;
  inset: 0;
  background:
    linear-gradient(180deg, rgba(0, 0, 0, 0.46) 0%, rgba(0, 0, 0, 0) 24%, rgba(0, 0, 0, 0) 74%, rgba(0, 0, 0, 0.5) 100%),
    rgba(0, 0, 0, 0.16);
}
.hd {
  position: relative;
  z-index: 2;
  flex: none;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: calc(8px + var(--safe-t)) 12px 6px;
}
.x {
  width: 38px;
  height: 38px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  color: #fff;
  background: rgba(255, 255, 255, 0.12);
  backdrop-filter: blur(8px);
}
.cnt {
  font-size: 11.5px;
  letter-spacing: 0.06em;
  color: rgba(255, 255, 255, 0.86);
  background: rgba(255, 255, 255, 0.12);
  padding: 5px 11px;
  border-radius: var(--r-pill);
  backdrop-filter: blur(8px);
}
.stage {
  position: relative;
  z-index: 1;
  flex: 1;
  overflow: hidden;
  touch-action: pan-y;
}
.track {
  display: flex;
  height: 100%;
  transition: transform 0.36s cubic-bezier(0.22, 0.61, 0.36, 1);
  will-change: transform;
}
.frame {
  flex: none;
  width: 100%;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 4px 0;
}
.frame img {
  max-width: 100%;
  max-height: 100%;
  width: auto;
  height: auto;
  object-fit: contain;
  -webkit-user-select: none;
  user-select: none;
}
.frame img.dim {
  opacity: 0.4;
}
.ft {
  position: relative;
  z-index: 2;
  flex: none;
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 10px 16px calc(18px + var(--safe-b));
}
.date {
  font-size: 12px;
  letter-spacing: 0.1em;
  color: rgba(255, 255, 255, 0.8);
}
</style>
