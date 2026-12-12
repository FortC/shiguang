<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { resetBackNav, takeBackNav } from '@/router'
import TabBar from '@/components/TabBar.vue'
import Toast from '@/components/Toast.vue'
import Confirm from '@/components/Confirm.vue'
import PrivacyGate from '@/components/PrivacyGate.vue'
import Mark from '@/components/Mark.vue'
import { acceptPrivacy, initStore, state } from '@/stores/app'
import { refreshAuthProfile } from '@/stores/auth'
import { CLOUD_ENABLED } from '@/lib/features'
import { hideSplash } from '@/lib/native'
import { applyTheme, onSystemThemeChange } from '@/lib/theme'
import { BRAND } from '@/lib/brand'
import { requestPersistentStorage } from '@/lib/backup'
import { scheduleAutoUpdateCheck } from '@/lib/updater'

const route = useRoute()
const router = useRouter()
const ready = ref(false)

/**
 * 页面转场方向。
 *
 * 关键点：不能靠 mode="out-in" 一先一后地换页 —— 中间会有一段空白，
 * 再快的动画也会被感知成「闪一下」。这里让新旧两页同时存在、叠放着一起动，
 * iOS、原生 App 的推入/退出都是这个做法（下层页做视差位移 + 压暗）。
 *
 * fwd  = 进入二级页（新页从右侧推入，旧页左移让位）
 * back = 返回（新页从左侧回位，旧页右移出场）
 * fade = 同层切换（tab 之间、引导页 → 首页），纯淡入淡出，不要方向感
 */
type Trans = 'fwd' | 'back' | 'fade' | 'tab-l' | 'tab-r'
const TAB_ORDER = ['today', 'calendar', 'gallery', 'me']
const TAB_PATHS = new Set(TAB_ORDER.map((t) => '/' + t))
const trans = ref<Trans>('fade')

/**
 * 只有这四个路径算「一级页面」。
 * 不能拿 meta.tab 判断 —— 二级页（如 /day/:date）也带 meta.tab，
 * 那是给底栏做高亮用的，用它判断层级会把「进详情」误认成「切 tab」。
 */
function isTabPage(r: { path: string }) {
  return TAB_PATHS.has(r.path)
}

/*
 * 只有 popstate 能证明用户是「按了返回」，router.back() 也会走到这里；
 * 而 push / replace 永远不会触发 popstate，以此区分前进和后退。
 * 标记由 router.ts 在 createRouter 之前开始监听，顺序不能挪。
 */
router.beforeEach((to, from) => {
  const fromTop = isTabPage(from)
  const toTop = isTabPage(to)
  if (takeBackNav()) {
    trans.value = 'back'
  } else if (fromTop && toTop) {
    // tab 之间按导航栏顺序决定横向方向，跟用户在底栏的点击方向一致
    const a = TAB_ORDER.indexOf(from.path.slice(1))
    const b = TAB_ORDER.indexOf(to.path.slice(1))
    trans.value = b > a ? 'tab-r' : b < a ? 'tab-l' : 'fade'
  } else if (fromTop && !toTop) {
    trans.value = 'fwd'
  } else if (!fromTop && !toTop) {
    trans.value = 'fwd'
  } else {
    // 二级页 → 一级页：引导页进首页、或直接点底栏回 tab，用淡入更中性
    trans.value = 'fade'
  }
})

// 导航被守卫拦下时也要清标记，否则下一次前进会被当成后退
router.afterEach(() => resetBackNav())

// 挂载前先按系统外观铺底，避免从启动屏切进来时闪一下白/黑
applyTheme('auto')

onMounted(async () => {
  // 兜底：即使数据初始化异常，也不能把用户永远卡在启动屏上
  const watchdog = window.setTimeout(() => hideSplash(), 6000)
  try {
    await initStore()
  } finally {
    window.clearTimeout(watchdog)
    applyTheme(state.settings.theme)
    ready.value = true
    requestAnimationFrame(() => hideSplash())
    if (state.settings.privacyAccepted) {
      void requestPersistentStorage()
      if (CLOUD_ENABLED) void refreshAuthProfile(true)
      scheduleAutoUpdateCheck()
    }
  }
})

watch(
  () => state.settings.theme,
  (m) => applyTheme(m),
)

onSystemThemeChange(() => {
  if (state.settings.theme === 'auto') applyTheme('auto')
})

function onAccept() {
  acceptPrivacy()
  void requestPersistentStorage()
  if (CLOUD_ENABLED) void refreshAuthProfile(true)
  scheduleAutoUpdateCheck()
  if (!state.settings.onboarded) router.replace('/welcome')
}

const showTab = computed(() => !!route.meta.tab && route.path !== '/welcome')
</script>

<template>
  <div class="stage">
    <div class="device">
      <div class="viewport">
        <div v-if="!ready" class="boot">
          <Mark :size="42" />
          <p class="boot-t">{{ BRAND.name }}</p>
        </div>

        <template v-else>
          <!-- 页面层：转场期间新旧两页叠放在这里同时运动，高度由 flex 撑满 -->
          <div class="pages">
            <router-view v-slot="{ Component, route: cur }">
              <transition :name="trans">
                <component :is="Component" :key="cur.path" />
              </transition>
            </router-view>
          </div>

          <TabBar v-if="showTab" />
          <Toast />
          <Confirm />
          <PrivacyGate v-if="!state.settings.privacyAccepted" @accept="onAccept" />
        </template>
      </div>
    </div>
    <p class="credit">{{ BRAND.name }} · {{ BRAND.slogan }}</p>
  </div>
</template>

<style scoped>
.stage {
  height: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  background: var(--bg);
  padding: 0;
}

.device {
  position: relative;
  width: 100%;
  height: 100%;
  display: flex;
  overflow: hidden;
}
.viewport {
  flex: 1;
  display: flex;
  flex-direction: column;
  min-height: 0;
  background: var(--bg);
  position: relative;
  overflow: hidden;
}

/*
 * 页面层。转场时两个 .screen 会同时存在，所以它们必须脱离文档流叠在一起，
 * 否则会一上一下把布局顶开。留出 .pages 自己占满 viewport 剩余高度。
 */
.pages {
  position: relative;
  flex: 1;
  min-height: 0;
  overflow: hidden;
}
.pages > :deep(.screen) {
  position: absolute;
  inset: 0;
  height: auto;
}

.boot {
  flex: 1;
  display: grid;
  place-content: center;
  justify-items: center;
  gap: 14px;
  background: var(--bg);
}
.boot-t {
  font-size: 13px;
  letter-spacing: 0.52em;
  padding-left: 0.52em;
  color: var(--ink-3);
  margin: 0;
}
.credit {
  display: none;
}

/* 桌面端：保留手机外框，方便在浏览器预览时判断真实观感 */
@media (min-width: 720px) {
  .stage {
    padding: 26px;
    background: radial-gradient(110% 80% at 50% 0%, var(--surface-2) 0%, var(--bg-deep) 60%, var(--frame) 100%);
  }
  .device {
    width: 396px;
    height: min(858px, calc(100vh - 52px));
    border-radius: 46px;
    box-shadow:
      0 0 0 10px #1a1b1e,
      0 0 0 11px #33353a,
      0 44px 90px -34px rgba(0, 0, 0, 0.6);
    background: #1a1b1e;
    padding: 0;
    overflow: hidden;
  }
  .viewport {
    border-radius: 36px;
    margin: 3px;
  }
  .credit {
    display: block;
    position: absolute;
    bottom: 10px;
    font-size: 10.5px;
    letter-spacing: 0.18em;
    color: var(--ink-4);
    margin: 0;
  }
}
</style>
