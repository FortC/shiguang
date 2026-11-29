<script setup lang="ts">
import { useRoute, useRouter } from 'vue-router'
import { computed } from 'vue'
import Icon from './Icon.vue'
import { haptic } from '@/lib/native'

const route = useRoute()
const router = useRouter()

const tabs = [
  { key: 'today', label: '今天', icon: 'sun', path: '/today' },
  { key: 'calendar', label: '日历', icon: 'calendar', path: '/calendar' },
  { key: 'gallery', label: '相册', icon: 'grid', path: '/gallery' },
  { key: 'me', label: '我的', icon: 'user', path: '/me' },
]

const active = computed(() => (route.meta.tab as string) || 'today')

function go(_k: string, p: string) {
  if (route.path === p) {
    // 已在该 tab 主页：回到顶部
    document.querySelector('.scroll')?.scrollTo({ top: 0, behavior: 'smooth' })
    return
  }
  haptic('select')
  router.push(p)
}
</script>

<template>
  <nav class="tabbar">
    <button
      v-for="t in tabs"
      :key="t.key"
      class="tab"
      :class="{ on: active === t.key }"
      @click="go(t.key, t.path)"
    >
      <span class="ico">
        <Icon :name="t.icon" :size="21" :stroke="active === t.key ? 1.8 : 1.5" />
      </span>
      <span class="lbl">{{ t.label }}</span>
    </button>
  </nav>
</template>

<style scoped>
.tabbar {
  flex: none;
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  height: calc(var(--tab-h) + var(--safe-b));
  padding-bottom: var(--safe-b);
  background: var(--bar-bg);
  backdrop-filter: blur(20px) saturate(1.5);
  border-top: 1px solid var(--line-soft);
  position: relative;
  z-index: 20;
}
.tab {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 3px;
  color: var(--ink-3);
}
.ico {
  width: 40px;
  height: 26px;
  border-radius: var(--r-pill);
  display: grid;
  place-items: center;
  transition: background-color var(--dur-2) var(--ease-out), color var(--dur-2) var(--ease-out);
}
.tab.on {
  color: var(--accent);
}
.tab.on .ico {
  background: var(--accent-wash);
}
.lbl {
  font-size: 10px;
  letter-spacing: 0.06em;
  font-weight: 500;
}
.tab.on .lbl {
  font-weight: 600;
}
</style>
