import { createRouter, createWebHashHistory } from 'vue-router'
import { CLOUD_ENABLED } from '@/lib/features'

/**
 * 浏览器「后退」检测。
 *
 * 必须写在 createRouter 之前：createWebHashHistory 内部会注册自己的 popstate
 * 监听，如果这里晚一步，router 的监听会先跑完整轮导航（含 beforeEach），
 * 等我们置标记时守卫早就执行完了 —— 返回键就会被误判成前进。
 */
let backNav = false
if (typeof window !== 'undefined') {
  window.addEventListener('popstate', () => {
    backNav = true
  })
}

/** 取走标记（读一次就清，避免状态残留影响下一次导航） */
export function takeBackNav(): boolean {
  const v = backNav
  backNav = false
  return v
}

export function resetBackNav() {
  backNav = false
}

const router = createRouter({
  history: createWebHashHistory(),
  scrollBehavior: () => ({ top: 0 }),
  routes: [
    { path: '/', redirect: '/today' },

    // 主 tab
    { path: '/today', name: 'today', component: () => import('@/views/TodayView.vue'), meta: { tab: 'today' } },
    { path: '/calendar', name: 'calendar', component: () => import('@/views/CalendarView.vue'), meta: { tab: 'calendar' } },
    { path: '/gallery', name: 'gallery', component: () => import('@/views/GalleryView.vue'), meta: { tab: 'gallery' } },
    { path: '/me', name: 'me', component: () => import('@/views/MeView.vue'), meta: { tab: 'me' } },

    // 记录
    { path: '/day/:date', name: 'day', component: () => import('@/views/DayView.vue'), meta: { tab: 'today' } },
    { path: '/edit/:date', name: 'edit', component: () => import('@/views/EditView.vue'), meta: { tab: 'today' } },
    { path: '/magic/:date', name: 'magic', component: () => import('@/views/MagicView.vue') },
    { path: '/search', name: 'search', component: () => import('@/views/SearchView.vue'), meta: { tab: 'today' } },

    // 输出
    { path: '/share/:date', name: 'share', component: () => import('@/views/ShareView.vue') },
    { path: '/week', name: 'week', component: () => import('@/views/WeekView.vue'), meta: { tab: 'today' } },
    { path: '/album', name: 'album', component: () => import('@/views/AlbumListView.vue'), meta: { tab: 'gallery' } },
    { path: '/album/:year', name: 'book', component: () => import('@/views/BookView.vue'), meta: { tab: 'gallery' } },

    // 工具与信息
    { path: '/stats', name: 'stats', component: () => import('@/views/StatsView.vue') },
    { path: '/tags', name: 'tags', component: () => import('@/views/TagsView.vue') },
    { path: '/backup', name: 'backup', component: () => import('@/views/BackupView.vue') },
    // 账号与云端：去云构建下不注册，页面 chunk 也不会产出
    ...(CLOUD_ENABLED
      ? [
          { path: '/account', name: 'account', component: () => import('@/views/AccountView.vue') },
          { path: '/admin', name: 'admin', component: () => import('@/views/AdminView.vue') },
        ]
      : []),
    { path: '/about', name: 'about', component: () => import('@/views/AboutView.vue') },
    { path: '/settings', name: 'settings', component: () => import('@/views/SettingsView.vue') },
    { path: '/legal/:doc', name: 'legal', component: () => import('@/views/LegalView.vue') },
    { path: '/welcome', name: 'welcome', component: () => import('@/views/WelcomeView.vue') },

    // 旧路径兼容（v1 分享出去的书签不至于 404，并保留 ?tag= 之类的参数）
    { path: '/wall', redirect: (to) => ({ path: '/gallery', query: to.query }) },
    { path: '/mine', redirect: (to) => ({ path: '/me', query: to.query }) },
    { path: '/:pathMatch(.*)*', redirect: '/today' },
  ],
})

export default router
