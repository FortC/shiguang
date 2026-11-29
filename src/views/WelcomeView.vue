<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import Icon from '@/components/Icon.vue'
import { patchSettings } from '@/stores/app'
import { BRAND } from '@/lib/brand'
import { haptic } from '@/lib/native'
import { useSwipe } from '@/lib/gesture'

const router = useRouter()
const step = ref(0)
const el = ref<HTMLElement | null>(null)

const slides = [
  {
    icon: 'calendar',
    title: '一天一页',
    desc: '周条一眼看完这周，点开任何一天都能补记。日历里每格都是那天的照片。',
  },
  {
    icon: 'sparkle',
    title: '颜色由照片决定',
    desc: '每天的主色取自当天第一张照片，月底会连成一条只属于你的「月色谱」。',
  },
  {
    icon: 'book',
    title: '攒够了就成册',
    desc: '照片自动按年排成册，可以翻页阅读，也能一次拼成长图分享出去。',
  },
]

const last = computed(() => step.value === slides.length - 1)

useSwipe(el, {
  end(dx) {
    if (dx < -46 && step.value < slides.length - 1) go(step.value + 1)
    else if (dx > 46 && step.value > 0) go(step.value - 1)
  },
})

function go(i: number) {
  haptic('light')
  step.value = Math.max(0, Math.min(slides.length - 1, i))
}

function finish() {
  patchSettings({ onboarded: true })
  haptic('success')
  router.replace('/today')
}
</script>

<template>
  <div class="screen welcome">
    <div class="top">
      <button class="skip press" @click="finish">跳过</button>
    </div>

    <div ref="el" class="stage">
      <transition name="sl" mode="out-in">
        <div :key="step" class="slide">
          <div class="art">
            <div class="art-in">
              <!-- 与桌面图标同一张图：暮蓝天空 + 落日 + 弧形地平线 -->
              <svg viewBox="0 0 1024 1024" xmlns="http://www.w3.org/2000/svg">
                <defs>
                  <linearGradient id="wsky" x1="0" y1="0" x2="0" y2="1024" gradientUnits="userSpaceOnUse">
                    <stop offset="0%" stop-color="#27323F" />
                    <stop offset="40%" stop-color="#3B2E20" />
                    <stop offset="68%" stop-color="#171009" />
                    <stop offset="100%" stop-color="#171009" />
                  </linearGradient>
                  <linearGradient id="wsun" x1="440" y1="440" x2="620" y2="790" gradientUnits="userSpaceOnUse">
                    <stop offset="0%" stop-color="#FFEDBE" />
                    <stop offset="38%" stop-color="#E8A344" />
                    <stop offset="100%" stop-color="#9E5519" />
                  </linearGradient>
                  <mask id="wmask">
                    <rect width="1024" height="1024" fill="#fff" />
                    <path d="M-30 668Q512 738 1054 668L1054 1100L-30 1100Z" fill="#000" />
                  </mask>
                </defs>
                <rect width="1024" height="1024" fill="url(#wsky)" />
                <circle cx="512" cy="604" r="238" fill="url(#wsun)" mask="url(#wmask)" />
                <path
                  d="M-30 668Q512 738 1054 668"
                  fill="none"
                  stroke="#FFE9C4"
                  stroke-width="7"
                  opacity="0.85"
                />
              </svg>
            </div>
            <span class="badge"><Icon :name="slides[step].icon" :size="17" /></span>
          </div>
          <h1>{{ slides[step].title }}</h1>
          <p>{{ slides[step].desc }}</p>
        </div>
      </transition>
    </div>

    <div class="dots">
      <button v-for="(s, i) in slides" :key="i" class="dot" :class="{ on: i === step }" @click="go(i)" />
    </div>

    <div class="bottom">
      <button class="btn-solid press full" @click="last ? finish() : go(step + 1)">
        {{ last ? '开始记录' : '下一步' }}
      </button>
      <p class="fine">{{ BRAND.name }} · {{ BRAND.slogan }} · 离线优先</p>
    </div>
  </div>
</template>

<style scoped>
.welcome {
  background: var(--bg);
  padding-top: var(--safe-t);
  padding-bottom: var(--safe-b);
}
.top {
  display: flex;
  justify-content: flex-end;
  padding: 10px 18px 0;
}
.skip {
  height: 32px;
  padding: 0 12px;
  font-size: 12px;
  color: var(--ink-3);
  border-radius: var(--r-pill);
}
/*
 * 左右留白从 30px 提到 36px。大标题 30px 字号配 30px 边距时，字与屏幕边缘
 * 几乎等距，读起来发紧；留白大于字号，视觉上才「松」得下来。
 * 同时用 max() 兜住横屏刘海，避免安全区把内容压到边上。
 */
.stage {
  flex: 1;
  display: flex;
  align-items: center;
  padding-left: max(36px, var(--safe-l));
  padding-right: max(36px, var(--safe-r));
  touch-action: pan-y;
}
.slide {
  width: 100%;
}
.art {
  position: relative;
  width: 118px;
  height: 118px;
  margin-bottom: 38px;
}
.art-in {
  width: 100%;
  height: 100%;
  border-radius: 34px;
  overflow: hidden;
  box-shadow:
    0 18px 42px -16px rgba(30, 22, 14, 0.55),
    inset 0 0 0 1px rgba(255, 255, 255, 0.06);
}
.art-in svg {
  display: block;
  width: 100%;
  height: 100%;
}
.badge {
  position: absolute;
  right: -7px;
  bottom: -7px;
  width: 36px;
  height: 36px;
  border-radius: 50%;
  background: var(--accent);
  color: var(--on-accent);
  z-index: 2;
  display: grid;
  place-items: center;
  box-shadow: var(--shadow-1);
}
.slide h1 {
  margin: 0 0 14px;
  font-size: 30px;
  line-height: 1.25;
  font-weight: 600;
  letter-spacing: -0.02em;
  color: var(--ink);
}
.slide p {
  margin: 0;
  font-size: 13.5px;
  line-height: 1.95;
  color: var(--ink-2);
}
.dots {
  display: flex;
  justify-content: center;
  gap: 6px;
  padding: 10px 0 22px;
}
.dot {
  width: 6px;
  height: 6px;
  border-radius: var(--r-pill);
  background: var(--ink-4);
  transition: all var(--dur-2) var(--ease-out);
}
.dot.on {
  width: 20px;
  background: var(--accent);
}
.bottom {
  padding: 0 24px calc(18px + var(--safe-b));
}
.full {
  width: 100%;
}
.fine {
  margin: 14px 0 0;
  text-align: center;
  font-size: 10px;
  color: var(--ink-4);
  letter-spacing: 0.06em;
}
/* 切换 slide 时整块进出：出场快、入场慢，视线才跟得住 */
.sl-enter-active {
  transition:
    opacity 0.34s var(--ease-out),
    transform 0.4s var(--ease-spring);
}
.sl-leave-active {
  transition:
    opacity 0.16s var(--ease-out),
    transform 0.22s var(--ease-out);
}
.sl-enter-from {
  opacity: 0;
  transform: translate3d(30px, 0, 0) scale(0.985);
}
.sl-leave-to {
  opacity: 0;
  transform: translate3d(-20px, 0, 0) scale(0.985);
}

/*
 * 入场做成分层落下（图 → 标题 → 描述依次进场），比整块淡入更有层次。
 * 因为 .slide 上绑了 :key="step"，每次换页元素会重建，动画自然重新触发。
 */
.slide .art {
  animation: slide-rise 0.52s var(--ease-spring) both;
}
.slide h1 {
  animation: slide-rise 0.46s var(--ease-out) 0.05s both;
}
.slide p {
  animation: slide-rise 0.46s var(--ease-out) 0.1s both;
}
@keyframes slide-rise {
  from {
    opacity: 0;
    transform: translate3d(0, 14px, 0);
  }
  to {
    opacity: 1;
    transform: none;
  }
}
</style>
