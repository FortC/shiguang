<script setup lang="ts">
import { snackState, toastState, triggerSnack } from '@/lib/toast'
</script>

<template>
  <Teleport to=".viewport">
    <!-- 轻提示 -->
    <transition name="tt">
      <div v-if="toastState.show && !snackState.show" class="toast">{{ toastState.text }}</div>
    </transition>

    <!-- 撤销条 -->
    <transition name="sn">
      <div v-if="snackState.show" class="snack">
        <span class="sn-t">{{ snackState.text }}</span>
        <button class="sn-a press" @click="triggerSnack">{{ snackState.label }}</button>
      </div>
    </transition>
  </Teleport>
</template>

<style scoped>
.toast {
  position: absolute;
  left: 50%;
  bottom: calc(96px + var(--safe-b));
  transform: translateX(-50%);
  max-width: 84%;
  padding: 10px 18px;
  border-radius: var(--r-pill);
  background: rgba(22, 23, 26, 0.92);
  color: #fbfbf9;
  font-size: 12.5px;
  letter-spacing: 0.02em;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  z-index: 220;
  backdrop-filter: blur(12px);
  box-shadow: var(--shadow-2);
}
[data-theme='dark'] .toast {
  background: rgba(240, 240, 236, 0.94);
  color: #17181a;
}
.tt-enter-active,
.tt-leave-active {
  transition: opacity var(--dur-2) ease, transform var(--dur-2) var(--ease-out);
}
.tt-enter-from,
.tt-leave-to {
  opacity: 0;
  transform: translate(-50%, 10px);
}

.snack {
  position: absolute;
  left: 14px;
  right: 14px;
  bottom: calc(14px + var(--safe-b));
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px 14px 12px 18px;
  border-radius: var(--r-md);
  background: rgba(22, 23, 26, 0.95);
  color: #fbfbf9;
  z-index: 230;
  backdrop-filter: blur(14px);
  box-shadow: var(--shadow-3);
}
[data-theme='dark'] .snack {
  background: rgba(238, 238, 234, 0.96);
  color: #17181a;
}
.sn-t {
  flex: 1;
  font-size: 12.5px;
  line-height: 1.4;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.sn-a {
  flex: none;
  font-size: 13px;
  font-weight: 600;
  color: #f0a08a;
  padding: 4px 6px;
  letter-spacing: 0.02em;
}
[data-theme='dark'] .sn-a {
  color: var(--accent-deep);
}
.sn-enter-active,
.sn-leave-active {
  transition: opacity var(--dur-2) ease, transform var(--dur-2) var(--ease-out);
}
.sn-enter-from,
.sn-leave-to {
  opacity: 0;
  transform: translateY(16px);
}
</style>
