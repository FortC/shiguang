<script setup lang="ts">
import { onBeforeUnmount, watch } from 'vue'
import { onBack } from '@/lib/native'

const props = defineProps<{ open: boolean; title?: string; rounded?: boolean }>()
const emit = defineEmits<{ (e: 'close'): void }>()

let offBack: (() => void) | null = null

watch(
  () => props.open,
  (v) => {
    document.body.style.overflow = v ? 'hidden' : ''
    if (v) {
      // 弹层打开时，Android 返回键先关弹层而不是退出页面
      offBack = onBack(() => {
        emit('close')
        return true
      })
    } else {
      offBack?.()
      offBack = null
    }
  },
  { immediate: true },
)

onBeforeUnmount(() => offBack?.())
</script>

<template>
  <Teleport to=".viewport">
    <!-- 遮罩和面板各自过渡：面板比遮罩慢一点点收尾，关闭时像被压回去 -->
    <transition name="smask">
      <div v-if="open" class="mask" @click="emit('close')" />
    </transition>
    <transition name="ssheet">
      <section v-if="open" class="sheet" :class="{ rounded }">
        <div class="grab" />
        <header v-if="title" class="hd">
          <span class="st">{{ title }}</span>
          <button class="x press" @click="emit('close')">
            <svg width="16" height="16" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.6" fill="none" stroke-linecap="round">
              <path d="M6.4 6.4l11.2 11.2M17.6 6.4 6.4 17.6" />
            </svg>
          </button>
        </header>
        <div class="bd">
          <slot />
        </div>
      </section>
    </transition>
  </Teleport>
</template>

<style scoped>
.mask {
  position: absolute;
  inset: 0;
  background: var(--mask);
  backdrop-filter: blur(2px);
  z-index: 60;
}
.sheet {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: 61;
  background: var(--sheet-bg);
  border-radius: var(--r-xl) var(--r-xl) 0 0;
  padding-bottom: calc(10px + var(--safe-b));
  box-shadow: var(--shadow-3);
  color: var(--ink);
  max-height: 84%;
  display: flex;
  flex-direction: column;
}

/* 进场：弹簧曲线上推，落位有轻微回弹感；退场：快速压回，不拖泥带水 */
.ssheet-enter-active {
  transition: transform 0.36s var(--ease-spring);
  will-change: transform;
}
.ssheet-leave-active {
  transition: transform 0.24s cubic-bezier(0.4, 0, 1, 1);
  will-change: transform;
}
.ssheet-enter-from,
.ssheet-leave-to {
  transform: translate3d(0, 100%, 0);
}

.smask-enter-active {
  transition: opacity 0.26s var(--ease-out);
}
.smask-leave-active {
  /* 比面板晚一点收，避免遮罩先没了、面板还在滑的割裂感 */
  transition: opacity 0.2s var(--ease-out) 0.06s;
}
.smask-enter-from,
.smask-leave-to {
  opacity: 0;
}
.grab {
  width: 34px;
  height: 3px;
  border-radius: 3px;
  background: var(--line);
  margin: 9px auto 2px;
}
.hd {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 10px 20px 6px;
  font-size: 14px;
  letter-spacing: 0.1em;
  color: var(--ink);
}
.st {
  font-weight: 600;
  letter-spacing: -0.01em;
}
.x {
  width: 30px;
  height: 30px;
  display: grid;
  place-items: center;
  color: var(--ink-3);
  border-radius: 50%;
}
.bd {
  overflow-y: auto;
  padding-bottom: 6px;
}
</style>
