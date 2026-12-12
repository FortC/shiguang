<script setup lang="ts">
import { ref } from 'vue'
import { useLongPress, useSwipe } from '@/lib/gesture'
import Icon from './Icon.vue'

withDefaults(defineProps<{ starred?: boolean }>(), { starred: false })

const emit = defineEmits<{
  (e: 'open'): void
  (e: 'star'): void
  (e: 'remove'): void
  (e: 'longpress'): void
}>()

const el = ref<HTMLElement | null>(null)
const x = ref(0)
const animating = ref(true)
/** 一次手势结束后短暂屏蔽 click，避免「滑完顺带打开详情」 */
let suppressClick = false
const W = 84

useSwipe(el, {
  lock() {
    animating.value = false
  },
  move(dx) {
    let v = dx
    if (Math.abs(v) > W) v = Math.sign(v) * (W + (Math.abs(v) - W) * 0.26)
    x.value = v
  },
  end(dx) {
    animating.value = true
    if (dx < -W * 0.48) x.value = -W
    else if (dx > W * 0.48) x.value = W
    else x.value = 0
    suppressClick = true
    window.setTimeout(() => (suppressClick = false), 80)
  },
})

useLongPress(el, () => emit('longpress'))

function close() {
  animating.value = true
  x.value = 0
}

function onClick() {
  if (suppressClick) return
  if (x.value !== 0) return close()
  emit('open')
}

function doStar() {
  close()
  emit('star')
}

function doRemove() {
  close()
  emit('remove')
}

defineExpose({ close })
</script>

<template>
  <div class="sw">
    <button class="act star press" :class="{ near: x > 26 }" @click="doStar">
      <Icon name="star" :size="19" :fill="starred" />
      <span>{{ starred ? '取消' : '收藏' }}</span>
    </button>
    <button class="act del press" :class="{ near: x < -26 }" @click="doRemove">
      <Icon name="trash" :size="19" />
      <span>删除</span>
    </button>

    <div
      ref="el"
      class="content"
      :style="{
        transform: `translate3d(${x}px,0,0)`,
        transition: animating ? 'transform .28s cubic-bezier(.32,.72,0,1)' : 'none',
      }"
      @click="onClick"
    >
      <slot />
    </div>
  </div>
</template>

<style scoped>
.sw {
  position: relative;
  border-radius: var(--r-lg);
  overflow: hidden;
  background: var(--surface-2);
}
.act {
  position: absolute;
  top: 0;
  bottom: 0;
  width: 84px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 4px;
  font-size: 11px;
  letter-spacing: 0.04em;
  color: #fff;
  transition: background-color var(--dur-1) ease;
}
.act.star {
  left: 0;
  background: var(--jade);
  color: #fff;
}
.act.del {
  right: 0;
  background: var(--danger);
  color: #fff;
}
.act.near {
  filter: brightness(1.08);
}
.content {
  position: relative;
  z-index: 1;
  background: var(--surface);
  border-radius: var(--r-lg);
  /* 高度是小数像素时，底下那层操作按钮会在底边漏出 1px 的绿/红条；
     外面套一圈同色描边把它盖住（会被 .sw 的 overflow 裁掉，不会外扩） */
  box-shadow: 0 0 0 1px var(--surface);
  will-change: transform;
  touch-action: pan-y;
}
</style>
