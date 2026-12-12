<script setup lang="ts">
import { computed, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import AppBar from '@/components/AppBar.vue'
import Icon from '@/components/Icon.vue'
import YearHeat from '@/components/YearHeat.vue'
import { allTags, state, stats } from '@/stores/app'
import {
  authState,
  cloudUsageRatio,
  isCloudEnabled,
  isLoggedIn,
  isSuperAdmin,
  isUnlimitedQuota,
  refreshAuthProfile,
} from '@/stores/auth'
import { BRAND } from '@/lib/brand'
import { CLOUD_ENABLED } from '@/lib/features'
import { formatBytes } from '@/lib/crypto'
import { fromKey } from '@/lib/date'
import { updateState } from '@/lib/updater'

const router = useRouter()
const now = new Date()

onMounted(() => {
  if (CLOUD_ENABLED && isLoggedIn.value && !authState.syncedOnce) {
    void refreshAuthProfile(true)
  }
})

const hasAvailableUpdate = computed(
  () =>
    updateState.result?.status === 'available' &&
    updateState.result.latestVersion !== updateState.dismissedVersion,
)

const quick = computed(() => [
  { k: 'search', icon: 'search', label: '搜索', desc: '按文字与标签找', path: '/search' },
  { k: 'stats', icon: 'chart', label: '数据', desc: '心情与节奏', path: '/stats' },
  { k: 'tags', icon: 'tag', label: '标签', desc: `${allTags.value.length} 个`, path: '/tags' },
  { k: 'album', icon: 'book', label: '画册', desc: '按年成册', path: '/album' },
])

const rows = computed(() => {
  const list = [
    {
      k: 'backup',
      icon: 'hardDrive',
      label: '数据与备份',
      desc: isCloudEnabled.value
        ? `本机快照 · 云端 ${formatBytes(authState.user?.used_bytes || 0)} / ${isUnlimitedQuota.value ? '不限' : formatBytes(authState.user?.quota_bytes ?? BRAND.cloudQuotaBytes)}`
        : '本机快照 / 导出 / 还原',
      path: '/backup',
    },
    {
      k: 'settings',
      icon: 'settings',
      label: '设置与更新',
      desc: hasAvailableUpdate.value
        ? `发现新版本 v${updateState.result?.latestVersion}`
        : '外观 / 灰度更新 / 偏好',
      path: '/settings',
      highlight: hasAvailableUpdate.value,
    },
    {
      k: 'privacy',
      icon: 'shield',
      label: '隐私与协议',
      desc: '政策 / 权限 / 开源',
      path: '/legal/privacy',
    },
    {
      k: 'about',
      icon: 'info',
      label: '关于与联系作者',
      desc: `v${BRAND.version} · ${BRAND.author}`,
      path: '/about',
    },
  ]
  if (CLOUD_ENABLED && isSuperAdmin.value) {
    list.unshift({
      k: 'admin',
      icon: 'users',
      label: '云端权限管理',
      desc: '超级管理员控制台',
      path: '/admin',
      highlight: true,
    })
  }
  return list
})
</script>

<template>
  <div class="screen">
    <AppBar transparent>
      <template #left><span class="brand">我的</span></template>
      <template #right>
        <button class="ib press" aria-label="设置" @click="router.push('/settings')">
          <Icon name="settings" :size="19" />
          <i v-if="hasAvailableUpdate" class="dot" />
        </button>
      </template>
    </AppBar>

    <div class="scroll">
      <!-- 身份 -->
      <section class="profile">
        <button class="avatar press" @click="router.push('/settings')">
          <img v-if="state.settings.avatar" :src="state.settings.avatar" alt="" />
          <span v-else>{{ state.settings.nickname.slice(0, 1) }}</span>
        </button>
        <div class="pn">
          <h1 class="nm">{{ state.settings.nickname }}</h1>
          <p class="sg">{{ state.settings.signature || '记录日常，也记录自己' }}</p>
        </div>
      </section>

      <!-- 账号与云端状态卡（去云构建下整块不渲染） -->
      <section v-if="CLOUD_ENABLED" class="acct-wrap">
        <button class="acct-card press" @click="router.push('/account')">
          <span class="ac-ic" :class="{ on: isCloudEnabled }">
            <Icon :name="isCloudEnabled ? 'cloud' : 'user'" :size="18" />
          </span>
          <div class="ac-tx">
            <template v-if="isLoggedIn">
              <div class="ac-row">
                <b>{{ authState.user?.nickname }}（@{{ authState.user?.username }}）</b>
                <span v-if="isSuperAdmin" class="ac-tag admin">超管</span>
                <span v-else-if="isCloudEnabled" class="ac-tag ok">云端已开</span>
              </div>
              <span v-if="isCloudEnabled" class="ac-sub num">
                云端已用 {{ formatBytes(authState.user?.used_bytes || 0) }} /
                {{ isUnlimitedQuota ? '不限' : formatBytes(authState.user?.quota_bytes ?? BRAND.cloudQuotaBytes) }}
                <template v-if="!isUnlimitedQuota">（{{ (cloudUsageRatio * 100).toFixed(1) }}%）</template>
              </span>
              <span v-else class="ac-sub">本机模式 · 云端保存待管理员开通</span>
            </template>
            <template v-else>
              <b>登录拾光账号（可选）</b>
              <span class="ac-sub">本机可完全离线使用；开通云端后享 1 GB 备份空间</span>
            </template>
          </div>
          <Icon name="right" :size="14" />
        </button>
      </section>

      <!-- 灰度更新提示条 -->
      <section v-if="hasAvailableUpdate && updateState.result" class="upd-banner">
        <button class="upd-btn press" @click="router.push('/settings')">
          <span class="upd-ic"><Icon name="download" :size="16" /></span>
          <div class="upd-tx">
            <b>发现新版本 v{{ updateState.result.latestVersion }}</b>
            <span>已命中 {{ updateState.result.rolloutPercent }}% 灰度放量 · 点此查看与更新</span>
          </div>
          <Icon name="right" :size="14" />
        </button>
      </section>

      <!-- 数字 -->
      <section class="nums">
        <div class="n">
          <b class="num">{{ stats.days }}</b>
          <span>记录天数</span>
        </div>
        <i />
        <div class="n">
          <b class="num">{{ stats.photos }}</b>
          <span>照片</span>
        </div>
        <i />
        <div class="n">
          <b class="num">{{ stats.streak }}</b>
          <span>连续</span>
        </div>
        <i />
        <div class="n">
          <b class="num">{{ stats.longest }}</b>
          <span>最长连续</span>
        </div>
      </section>

      <!-- 年度 -->
      <section class="year">
        <header class="year-hd">
          <div>
            <p class="kicker">{{ now.getFullYear() }} IN PHOTOS</p>
            <h2>{{ now.getFullYear() }} 年</h2>
          </div>
          <span class="ys">{{ stats.total }} 条记录 · {{ stats.months }} 个月</span>
        </header>
        <YearHeat :year="now.getFullYear()" @pick="(d) => router.push('/day/' + d)" />
      </section>

      <!-- 快捷 -->
      <section class="quick">
        <button v-for="q in quick" :key="q.k" class="q press" @click="router.push(q.path)">
          <span class="qi"><Icon :name="q.icon" :size="19" /></span>
          <b>{{ q.label }}</b>
          <i>{{ q.desc }}</i>
        </button>
      </section>

      <!-- 数据安全卡 -->
      <section class="promise">
        <div class="pr-hd">
          <Icon :name="isCloudEnabled ? 'cloud' : 'lock'" :size="15" />
          <span>{{ isCloudEnabled ? '本机优先 · 已开通云端保存' : '数据默认存放在本机' }}</span>
        </div>
        <p>
          {{ stats.words.toLocaleString() }} 个字、{{ stats.photos }} 张照片都优先保存在这台设备上。
          {{ stats.firstDate ? '从 ' + fromKey(stats.firstDate).getFullYear() + ' 年开始，' : '' }}
          支持本机快照与导出文件还原{{
            !CLOUD_ENABLED ? '' : isCloudEnabled ? '以及 1 GB 云端增量备份' : '，或联系管理员开通云端保存'
          }}。
        </p>
        <button class="pr-btn press" @click="router.push('/backup')">打开备份与还原中心</button>
      </section>

      <div class="menu">
        <button v-for="r in rows" :key="r.k" class="mrow press" @click="router.push(r.path)">
          <span class="mi" :class="{ hot: r.highlight }"><Icon :name="r.icon" :size="18" /></span>
          <span class="mt">{{ r.label }}</span>
          <span class="ms" :class="{ hot: r.highlight }">{{ r.desc }}</span>
          <Icon name="right" :size="14" />
        </button>
      </div>

      <p class="ver">{{ BRAND.name }} v{{ BRAND.version }} · {{ BRAND.license }}</p>
      <p class="ver2">{{ BRAND.slogan }}</p>
      <div style="height: 26px" />
    </div>
  </div>
</template>

<style scoped>
.brand {
  font-size: 15px;
  font-weight: 600;
  letter-spacing: 0.06em;
  padding-left: 8px;
  color: var(--ink);
}
.ib {
  position: relative;
  width: 36px;
  height: 36px;
  display: grid;
  place-items: center;
  color: var(--ink-2);
  border-radius: 50%;
}
.ib .dot {
  position: absolute;
  top: 7px;
  right: 7px;
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--danger);
}

.profile {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 10px 20px 14px;
}
.avatar {
  width: 62px;
  height: 62px;
  border-radius: 20px;
  overflow: hidden;
  flex: none;
  display: grid;
  place-items: center;
  background: var(--accent-wash);
  color: var(--accent);
  font-size: 24px;
  font-weight: 600;
  box-shadow: inset 0 0 0 1px rgba(187, 115, 38, 0.18);
}
.avatar img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.nm {
  margin: 0;
  font-size: 21px;
  font-weight: 600;
  letter-spacing: -0.01em;
  color: var(--ink);
}
.sg {
  margin: 6px 0 0;
  font-size: 11.5px;
  color: var(--ink-3);
}

.acct-wrap {
  padding: 0 16px 14px;
}
.acct-card {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 11px;
  padding: 12px 13px;
  border-radius: var(--r-lg);
  background: var(--surface);
  box-shadow: var(--shadow-1);
  text-align: left;
}
.ac-ic {
  width: 36px;
  height: 36px;
  border-radius: 12px;
  background: var(--surface-2);
  color: var(--ink-2);
  display: grid;
  place-items: center;
  flex: none;
}
.ac-ic.on {
  background: var(--jade-soft);
  color: var(--jade);
}
.ac-tx {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.ac-row {
  display: flex;
  align-items: center;
  gap: 6px;
}
.ac-tx b {
  font-size: 13px;
  color: var(--ink);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.ac-tag {
  flex: none;
  font-size: 9.5px;
  padding: 1px 6px;
  border-radius: var(--r-pill);
  font-weight: 600;
}
.ac-tag.admin {
  background: var(--accent-wash);
  color: var(--accent);
}
.ac-tag.ok {
  background: var(--jade-soft);
  color: var(--jade);
}
.ac-sub {
  font-size: 10.5px;
  color: var(--ink-3);
}
.acct-card > svg {
  color: var(--ink-4);
}

.upd-banner {
  padding: 0 16px 14px;
}
.upd-btn {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 11px 13px;
  border-radius: var(--r-md);
  background: var(--accent-wash);
  box-shadow: inset 0 0 0 1px rgba(187, 115, 38, 0.25);
  color: var(--accent);
  text-align: left;
}
.upd-ic {
  width: 30px;
  height: 30px;
  border-radius: 10px;
  background: var(--surface);
  display: grid;
  place-items: center;
  flex: none;
}
.upd-tx {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.upd-tx b {
  font-size: 12.5px;
  color: var(--ink);
}
.upd-tx span {
  font-size: 10.5px;
  color: var(--ink-3);
}

.nums {
  display: flex;
  align-items: center;
  margin: 0 16px;
  padding: 15px 0;
  border-radius: var(--r-lg);
  background: var(--surface-2);
}
.n {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
}
.n b {
  font-size: 18px;
  font-weight: 600;
  color: var(--ink);
  line-height: 1;
  letter-spacing: -0.01em;
}
.n span {
  font-size: 9.5px;
  color: var(--ink-3);
}
.nums > i {
  width: 1px;
  height: 22px;
  background: var(--line);
}

.year {
  margin: 20px 16px 0;
  padding: 14px 2px 6px;
  border-radius: var(--r-lg);
  background: var(--surface);
  box-shadow: var(--shadow-1);
}
.year-hd {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  padding: 0 14px 8px;
}
.kicker {
  margin: 0 0 4px;
  font-size: 8.5px;
  letter-spacing: 0.2em;
  color: var(--ink-4);
  font-weight: 600;
}
.year-hd h2 {
  margin: 0;
  font-size: 15px;
  font-weight: 600;
  color: var(--ink);
}
.ys {
  font-size: 9.5px;
  color: var(--ink-4);
  padding-bottom: 2px;
}

.quick {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 8px;
  padding: 18px 16px 0;
}
.q {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  padding: 13px 2px 11px;
  border-radius: var(--r-md);
  background: var(--surface);
  box-shadow: var(--shadow-1);
}
.qi {
  color: var(--accent);
  margin-bottom: 2px;
}
.q b {
  font-size: 11.5px;
  font-weight: 600;
  color: var(--ink);
}
.q i {
  font-style: normal;
  font-size: 9px;
  color: var(--ink-4);
  text-align: center;
  line-height: 1.3;
}

.promise {
  margin: 20px 16px 0;
  padding: 15px 16px 14px;
  border-radius: var(--r-lg);
  background: var(--accent-wash);
}
.pr-hd {
  display: flex;
  align-items: center;
  gap: 6px;
  color: var(--accent);
  margin-bottom: 8px;
}
.pr-hd span {
  font-size: 12px;
  font-weight: 600;
}
.promise p {
  margin: 0;
  font-size: 10.5px;
  line-height: 1.95;
  color: var(--ink-2);
}
.pr-btn {
  margin-top: 10px;
  height: 32px;
  padding: 0 13px;
  border-radius: var(--r-pill);
  background: var(--surface);
  color: var(--accent);
  font-size: 11.5px;
  font-weight: 600;
}

.menu {
  margin: 20px 20px 0;
}
.mrow {
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  padding: 15px 0;
  border-bottom: 1px solid var(--line-soft);
  text-align: left;
}
.mi {
  width: 32px;
  height: 32px;
  border-radius: 10px;
  display: grid;
  place-items: center;
  background: var(--surface-2);
  color: var(--ink-2);
  flex: none;
}
.mi.hot {
  background: var(--accent-wash);
  color: var(--accent);
}
.mt {
  flex: 1;
  font-size: 13px;
  color: var(--ink);
}
.ms {
  font-size: 10px;
  color: var(--ink-4);
  max-width: 155px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.ms.hot {
  color: var(--accent);
  font-weight: 500;
}
.mrow > svg {
  color: var(--ink-4);
}

.ver {
  text-align: center;
  font-size: 10px;
  color: var(--ink-4);
  letter-spacing: 0.1em;
  margin: 26px 0 0;
}
.ver2 {
  text-align: center;
  font-size: 9.5px;
  color: var(--ink-4);
  opacity: 0.7;
  margin: 5px 0 0;
}
</style>
