<script setup lang="ts">
import { confirmState, settleConfirm } from '@/lib/dialog'
import { onBack } from '@/lib/native'
import { onBeforeUnmount, watch } from 'vue'

let off: (() => void) | null = null
watch(
  () => confirmState.open,
  (v) => {
    off?.()
    off = v ? onBack(() => { settleConfirm(false); return true }) : null
  },
)
onBeforeUnmount(() => off?.())
</script>

<template>
  <Teleport to=".viewport">
    <transition name="cf">
      <div v-if="confirmState.open" class="wrap">
        <div class="mask" @click="settleConfirm(false)" />
        <div class="box" role="dialog" aria-modal="true">
          <h3 class="ti">{{ confirmState.options.title }}</h3>
          <p v-if="confirmState.options.message" class="ms">{{ confirmState.options.message }}</p>
          <div class="acts">
            <button class="b ghost press" @click="settleConfirm(false)">
              {{ confirmState.options.cancelText }}
            </button>
            <button
              class="b primary press"
              :class="{ danger: confirmState.options.danger }"
              @click="settleConfirm(true)"
            >
              {{ confirmState.options.confirmText }}
            </button>
          </div>
        </div>
      </div>
    </transition>
  </Teleport>
</template>

<style scoped>
.wrap {
  position: absolute;
  inset: 0;
  z-index: 240;
  display: grid;
  place-items: center;
  padding: 28px;
}
.mask {
  position: absolute;
  inset: 0;
  background: var(--mask);
  backdrop-filter: blur(3px);
}
.box {
  position: relative;
  width: 100%;
  max-width: 320px;
  padding: 24px 22px 18px;
  border-radius: var(--r-xl);
  background: var(--sheet-bg);
  box-shadow: var(--shadow-3);
  animation: pop-in var(--dur-2) var(--ease-spring) both;
}
.ti {
  margin: 0;
  font-size: 16px;
  font-weight: 600;
  letter-spacing: 0.01em;
  color: var(--ink);
  text-align: center;
}
.ms {
  margin: 10px 0 0;
  font-size: 13px;
  line-height: 1.75;
  color: var(--ink-2);
  text-align: center;
}
.acts {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 9px;
  margin-top: 22px;
}
.b {
  height: 44px;
  border-radius: var(--r-md);
  font-size: 14px;
  font-weight: 500;
}
.ghost {
  background: var(--surface-2);
  color: var(--ink-2);
}
.primary {
  background: var(--btn-solid);
  color: var(--on-solid);
}
.primary.danger {
  background: var(--danger);
  color: #fff;
}
.cf-enter-active,
.cf-leave-active {
  transition: opacity var(--dur-2) ease;
}
.cf-enter-from,
.cf-leave-to {
  opacity: 0;
}
</style>
