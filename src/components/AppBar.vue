<script setup lang="ts">
import { useRouter } from 'vue-router'
import Icon from './Icon.vue'
import { haptic } from '@/lib/native'

withDefaults(
  defineProps<{
    title?: string
    back?: boolean
    transparent?: boolean
    /** 右侧插槽与标题同一基线的紧凑模式 */
    compact?: boolean
  }>(),
  { back: false, transparent: false, compact: false },
)

const router = useRouter()

function goBack() {
  haptic('light')
  if (window.history.length > 1) router.back()
  else router.replace('/today')
}
</script>

<template>
  <header class="bar" :class="{ transparent, compact }">
    <div class="side">
      <button v-if="back" class="ibtn press" aria-label="返回" @click="goBack">
        <Icon name="left" :size="20" :stroke="1.7" />
      </button>
      <slot name="left" />
    </div>
    <div class="title">{{ title }}</div>
    <div class="side right">
      <slot name="right" />
    </div>
  </header>
</template>

<style scoped>
.bar {
  flex: none;
  display: grid;
  grid-template-columns: 92px 1fr 92px;
  align-items: center;
  height: 50px;
  padding: 0 8px;
  padding-top: var(--safe-t);
  background: var(--bar-bg);
  backdrop-filter: blur(18px) saturate(1.4);
  position: relative;
  z-index: 15;
}
.bar.transparent {
  background: transparent;
  backdrop-filter: none;
}
.bar.compact {
  height: 44px;
}
.side {
  display: flex;
  align-items: center;
  gap: 2px;
  min-width: 0;
}
.side.right {
  justify-content: flex-end;
}
.title {
  text-align: center;
  font-size: 14.5px;
  font-weight: 600;
  letter-spacing: 0.02em;
  color: var(--ink);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.ibtn {
  width: 36px;
  height: 36px;
  display: grid;
  place-items: center;
  border-radius: 50%;
  color: var(--ink);
}
.ibtn:active {
  background: var(--surface-2);
}
</style>
