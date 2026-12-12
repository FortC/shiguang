<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import AppBar from '@/components/AppBar.vue'
import Icon from '@/components/Icon.vue'
import {
  clearAll,
  flushPersist,
  patchSettings,
  restoreRecords,
  revokePrivacy,
  state,
  stats,
  type ThemeMode,
} from '@/stores/app'
import { isCloudEnabled, isLoggedIn, isSuperAdmin, authState } from '@/stores/auth'
import { CLOUD_ENABLED } from '@/lib/features'
import { createLocalSnapshot, exportBackupToDownloads } from '@/lib/backup'
import { downscaleDataURL, fileToCompressedDataURL } from '@/lib/image'
import { haptic, isNative, pickPhoto } from '@/lib/native'
import { toast, snack } from '@/lib/toast'
import { askConfirm } from '@/lib/dialog'
import { BRAND, DOC_VERSION } from '@/lib/brand'
import { formatBytes } from '@/lib/crypto'
import { LEGAL_LIST } from '@/lib/legal'
import {
  checkForUpdate,
  dismissUpdateVersion,
  ensureCohort,
  performUpdateInstall,
  setAutoCheckUpdate,
  setUpdateChannel,
  UPDATE_SUPPORTED,
  updateState,
  type UpdateChannel,
} from '@/lib/updater'

const router = useRouter()
const avatarInput = ref<HTMLInputElement | null>(null)

const themes: { key: ThemeMode; label: string; icon: string }[] = [
  { key: 'auto', label: '跟随系统', icon: 'monitor' },
  { key: 'light', label: '浅色', icon: 'sun' },
  { key: 'dark', label: '深色', icon: 'moon' },
]

const channels: { key: UpdateChannel; label: string }[] = [
  { key: 'stable', label: '正式版通道' },
  { key: 'beta', label: '尝鲜版通道' },
]

onMounted(() => {
  void ensureCohort()
})

const acceptedAt = computed(() => {
  const t = state.settings.privacyAcceptedAt
  if (!t) return ''
  const d = new Date(t)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
})

async function chooseAvatar() {
  if (!isNative) {
    avatarInput.value?.click()
    return
  }
  const r = await pickPhoto('album')
  if (r.status === 'ok') {
    patchSettings({ avatar: await downscaleDataURL(r.url, 320, 0.85) })
    toast('头像已更新')
  } else if (r.status === 'denied') {
    toast('相册权限被拒绝了，去系统设置里允许后再试')
  } else if (r.status === 'error') {
    toast('没能取到照片，换一张试试')
  }
}

async function pickAvatar(e: Event) {
  const input = e.target as HTMLInputElement
  const f = input.files?.[0]
  input.value = ''
  if (!f) return
  const url = await fileToCompressedDataURL(f, 320, 0.85)
  patchSettings({ avatar: url })
  toast('头像已更新')
}

async function quickExport() {
  const r = await exportBackupToDownloads()
  if (r.ok) {
    haptic('success')
    toast(r.mode === 'downloads' ? `已保存到 ${r.location}` : isNative ? '备份已生成，请选择保存位置' : '已导出备份文件')
  }
}

async function doClear() {
  if (!stats.value.total) {
    toast('当前没有可清空的记录')
    return
  }
  const ok = await askConfirm({
    title: '清空全部记录？',
    message: `本机 ${stats.value.total} 条记录、${stats.value.photos} 张照片会被清除。清空前会自动保留一份本机安全快照，且 5 秒内可直接撤销。`,
    confirmText: '全部清空',
    danger: true,
  })
  if (!ok) return

  const backupCopy = JSON.parse(JSON.stringify(state.records))
  try {
    await createLocalSnapshot('清空前自动保护', 'pre-clear')
  } catch {
    /* 空间紧张时仍保留内存撤销 */
  }
  await clearAll()
  haptic('success')
  snack('已清空全部记录', '撤销', () => {
    restoreRecords(backupCopy)
    void flushPersist()
    toast('已恢复全部记录')
  })
}

async function doRevoke() {
  const ok = await askConfirm({
    title: '撤回隐私授权？',
    message: '撤回后将回到首次启动的授权页面，本机已有记录不会被删除。',
    confirmText: '撤回',
    danger: true,
  })
  if (!ok) return
  revokePrivacy()
  router.replace('/today')
}

/* ---------------- 灰度更新 ---------------- */

async function doCheckUpdate() {
  const res = await checkForUpdate({ silent: false })
  if (!res) {
    toast(updateState.error || '暂时无法连接更新服务器')
    return
  }
  haptic('light')
  if (res.status === 'available') {
    toast(`发现新版本 v${res.latestVersion}（灰度 ${res.rolloutPercent}%）`)
  } else if (res.status === 'rolling') {
    toast(`新版本 v${res.latestVersion} 正在 ${res.rolloutPercent}% 灰度放量中，本机分组 #${res.bucket} 暂未命中`, 2800)
  } else {
    toast(`当前 v${BRAND.version} 已是最新版本`)
  }
}

function switchChannel(ch: UpdateChannel) {
  setUpdateChannel(ch)
  haptic('select')
  void doCheckUpdate()
}

async function doInstallUpdate() {
  const info = updateState.result
  if (!info || info.status !== 'available') return
  const r = await performUpdateInstall(info)
  if (r === 'installing') {
    toast('安装包校验通过，正在调起系统安装器')
  } else if (r === 'need_permission') {
    toast('请先在系统设置中允许「拾光」安装应用，返回后再点一次即可安装', 3600)
  } else if (r === 'opened') {
    toast('已打开新版安装包下载链接')
  } else {
    toast('启动下载失败，请稍后重试')
  }
}
</script>

<template>
  <div class="screen">
    <AppBar back title="设置" />

    <div class="scroll">
      <!-- 账号与云端（去云构建下整块不渲染） -->
      <section v-if="CLOUD_ENABLED" class="blk">
        <h2 class="bh">账号与云端</h2>
        <button class="row press" @click="router.push('/account')">
          <span class="rl">{{ isLoggedIn ? `${authState.user?.nickname}（@${authState.user?.username}）` : '登录 / 注册拾光账号' }}</span>
          <span class="rv">
            {{ isLoggedIn ? (isCloudEnabled ? '云端已开通' : '未开通云端') : '可选' }}
          </span>
          <Icon name="right" :size="14" />
        </button>
        <button v-if="isSuperAdmin" class="row press" @click="router.push('/admin')">
          <span class="rl">超级管理员 · 云端权限控制台</span>
          <span class="rv accent">管理账号</span>
          <Icon name="right" :size="14" />
        </button>
      </section>

      <!-- 个人资料 -->
      <section class="blk">
        <h2 class="bh">个人资料</h2>
        <button class="row press" @click="chooseAvatar">
          <span class="rl">头像</span>
          <div class="avatar">
            <img v-if="state.settings.avatar" :src="state.settings.avatar" alt="" />
            <span v-else>{{ state.settings.nickname.slice(0, 1) }}</span>
          </div>
          <Icon name="right" :size="14" />
        </button>
        <div class="row">
          <span class="rl">昵称</span>
          <input v-model="state.settings.nickname" maxlength="24" class="ri" placeholder="给自己起个名字" />
        </div>
        <div class="row">
          <span class="rl">签名</span>
          <input v-model="state.settings.signature" maxlength="24" class="ri" placeholder="写在分享卡片末尾" />
        </div>
        <input ref="avatarInput" type="file" accept="image/*" hidden @change="pickAvatar" />
      </section>

      <!-- 外观 -->
      <section class="blk">
        <h2 class="bh">外观</h2>
        <div class="theme-row">
          <button
            v-for="t in themes"
            :key="t.key"
            class="th press"
            :class="{ on: state.settings.theme === t.key }"
            @click="patchSettings({ theme: t.key })"
          >
            <Icon :name="t.icon" :size="19" />
            <span>{{ t.label }}</span>
          </button>
        </div>
      </section>

      <!-- 日历与分享 -->
      <section class="blk">
        <h2 class="bh">日历与分享</h2>
        <div class="row">
          <span class="rl">每周从周一开始</span>
          <button
            class="sw press"
            :class="{ on: state.settings.mondayFirst }"
            @click="patchSettings({ mondayFirst: !state.settings.mondayFirst })"
          >
            <i />
          </button>
        </div>
        <div class="row">
          <span class="rl">分享图带署名水印</span>
          <button
            class="sw press"
            :class="{ on: state.settings.watermark }"
            @click="patchSettings({ watermark: !state.settings.watermark })"
          >
            <i />
          </button>
        </div>
      </section>

      <!-- 软件更新（灰度更新） -->
      <section class="blk">
        <h2 class="bh">软件更新</h2>
        <div class="row stat">
          <span class="rl">当前版本</span>
          <span class="rv num">v{{ BRAND.version }} ({{ BRAND.build }})</span>
        </div>
        <p v-if="!UPDATE_SUPPORTED" class="tip">
          鸿蒙版暂不支持应用内更新：请通过应用市场，或下载最新 HAP 手动安装来升级。
        </p>
        <template v-else>
        <div class="ch-row">
          <button
            v-for="c in channels"
            :key="c.key"
            class="ch press"
            :class="{ on: updateState.channel === c.key }"
            @click="switchChannel(c.key)"
          >
            {{ c.label }}
          </button>
        </div>
        <div class="row">
          <span class="rl">启动时静默检查更新</span>
          <button
            class="sw press"
            :class="{ on: updateState.autoCheck }"
            @click="setAutoCheckUpdate(!updateState.autoCheck)"
          >
            <i />
          </button>
        </div>
        <button class="row press" :disabled="updateState.checking" @click="doCheckUpdate">
          <span class="rl">{{ updateState.checking ? '正在检查灰度更新…' : '立即检查更新' }}</span>
          <span v-if="updateState.result?.status === 'available'" class="rv accent">
            有新版 v{{ updateState.result.latestVersion }}
          </span>
          <span v-else-if="updateState.result?.status === 'rolling'" class="rv">
            v{{ updateState.result.latestVersion }} 灰度 {{ updateState.result.rolloutPercent }}%
          </span>
          <span v-else-if="updateState.result?.status === 'latest'" class="rv">已是最新</span>
          <Icon name="refresh" :size="15" />
        </button>

        <!-- 命中灰度更新卡片 -->
        <div v-if="updateState.result?.status === 'available'" class="upd-card">
          <div class="uc-hd">
            <b>发现新版本 v{{ updateState.result.latestVersion }}</b>
            <span class="num">灰度 {{ updateState.result.rolloutPercent }}% · {{ formatBytes(updateState.result.size) }}</span>
          </div>
          <p v-if="updateState.result.notes" class="uc-notes">{{ updateState.result.notes }}</p>
          <div v-if="updateState.downloading" class="dl-bar">
            <div class="dl-track"><i :style="{ width: updateState.downloadPercent + '%' }" /></div>
            <span class="num">正在下载并校验安装包… {{ updateState.downloadPercent }}%</span>
          </div>
          <div class="uc-acts">
            <button class="btn-solid sm press" :disabled="updateState.downloading" @click="doInstallUpdate">
              {{ updateState.downloading ? `下载中 ${updateState.downloadPercent}%` : '立即下载更新' }}
            </button>
            <button
              class="btn-ghost sm press"
              @click="dismissUpdateVersion(updateState.result!.latestVersion); toast('已忽略本版本红点提示')"
            >
              稍后再说
            </button>
          </div>
        </div>

        <p v-else-if="updateState.result?.status === 'rolling'" class="tip">
          检测到新版 v{{ updateState.result.latestVersion }} 正在 {{ updateState.result.rolloutPercent }}% 灰度放量中（本机匿名分组 #{{ updateState.result.bucket }}），待放量扩大后将自动推送。
        </p>
        </template>
      </section>

      <!-- 数据与备份 -->
      <section class="blk">
        <h2 class="bh">数据与备份</h2>
        <div class="row stat">
          <span class="rl">本机共有</span>
          <span class="rv">{{ stats.total }} 条 · {{ stats.photos }} 张照片</span>
        </div>
        <button class="row press" @click="router.push('/backup')">
          <span class="rl">{{ CLOUD_ENABLED ? '本地快照、导入还原与云端保存' : '本地快照与导入还原' }}</span>
          <span class="rv accent">打开中心</span>
          <Icon name="right" :size="14" />
        </button>
        <button class="row press" @click="quickExport">
          <span class="rl">快速导出本地备份</span>
          <Icon name="download" :size="15" />
        </button>
        <button class="row press danger" @click="doClear">
          <span class="rl">清空所有记录</span>
          <Icon name="trash" :size="15" />
        </button>
        <p class="tip">
          日记数据优先保存在本机。建议定期在「数据与备份」中心创建本机快照或导出到下载目录{{
            CLOUD_ENABLED ? '；已开通云端保存的账号可增量备份至发布服务器（上限 1 GB）' : ''
          }}。
        </p>
      </section>

      <!-- 隐私 -->
      <section class="blk">
        <h2 class="bh">隐私与协议</h2>
        <button v-for="d in LEGAL_LIST" :key="d.id" class="row press" @click="router.push('/legal/' + d.id)">
          <span class="rl">{{ d.title }}</span>
          <span class="rv small">{{ d.desc }}</span>
          <Icon name="right" :size="14" />
        </button>
        <div class="row stat">
          <span class="rl">授权状态</span>
          <span class="rv">
            {{ state.settings.privacyAccepted ? `已于 ${acceptedAt} 同意` : '未同意' }}
            · v{{ DOC_VERSION }}
          </span>
        </div>
        <button class="row press danger" @click="doRevoke">
          <span class="rl">撤回隐私授权</span>
          <Icon name="right" :size="14" />
        </button>
      </section>

      <!-- 关于 -->
      <section class="blk">
        <h2 class="bh">关于</h2>
        <button class="row press" @click="router.push('/about')">
          <span class="rl">关于拾光与联系作者</span>
          <span class="rv">{{ BRAND.author }} · v{{ BRAND.version }}</span>
          <Icon name="right" :size="14" />
        </button>
      </section>

      <div style="height: 34px" />
    </div>
  </div>
</template>

<style scoped>
.blk {
  margin: 4px 18px 0;
  padding: 2px 0 10px;
  border-bottom: 1px solid var(--line-soft);
}
.blk:last-of-type {
  border-bottom: 0;
}
.bh {
  margin: 18px 0 4px;
  font-size: 10.5px;
  font-weight: 600;
  color: var(--ink-3);
  letter-spacing: 0.14em;
}
.row {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  min-height: 50px;
  padding: 6px 0;
  text-align: left;
  color: var(--ink);
}
.rl {
  flex: 1;
  font-size: 13px;
}
.rv {
  font-size: 11.5px;
  color: var(--ink-3);
  text-align: right;
}
.rv.accent {
  color: var(--accent);
  font-weight: 600;
}
.rv.small {
  font-size: 10px;
  color: var(--ink-4);
  max-width: 150px;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
.ri {
  flex: 1.3;
  text-align: right;
  font-size: 13px;
  color: var(--ink-2);
}
.ri::placeholder {
  color: var(--ink-4);
}
.row > svg {
  color: var(--ink-4);
}
.row.danger .rl {
  color: var(--danger);
}
.row.danger > svg {
  color: var(--danger);
}
.tip {
  margin: 8px 0 4px;
  font-size: 10.5px;
  line-height: 1.8;
  color: var(--ink-4);
}

.avatar {
  width: 34px;
  height: 34px;
  border-radius: 11px;
  overflow: hidden;
  background: var(--accent-wash);
  color: var(--accent);
  display: grid;
  place-items: center;
  font-size: 14px;
  font-weight: 600;
}
.avatar img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.theme-row {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 7px;
  margin-top: 10px;
}
.th {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  padding: 14px 0 11px;
  border-radius: var(--r-md);
  background: var(--surface);
  box-shadow: inset 0 0 0 1px var(--line-soft);
  color: var(--ink-2);
  font-size: 11px;
}
.th.on {
  background: var(--accent-wash);
  color: var(--accent);
  box-shadow: inset 0 0 0 1.5px var(--accent);
}

.ch-row {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 7px;
  margin: 4px 0 6px;
}
.ch {
  height: 36px;
  border-radius: var(--r-sm);
  background: var(--surface);
  box-shadow: inset 0 0 0 1px var(--line-soft);
  font-size: 12px;
  color: var(--ink-2);
}
.ch.on {
  background: var(--accent-wash);
  color: var(--accent);
  box-shadow: inset 0 0 0 1.5px var(--accent);
  font-weight: 600;
}

.upd-card {
  margin-top: 8px;
  padding: 13px 14px;
  border-radius: var(--r-md);
  background: var(--accent-wash);
  box-shadow: inset 0 0 0 1px rgba(187, 115, 38, 0.25);
}
.uc-hd {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  gap: 8px;
}
.uc-hd b {
  font-size: 13.5px;
  color: var(--ink);
}
.uc-hd span {
  font-size: 10.5px;
  color: var(--accent);
}
.uc-notes {
  margin: 8px 0 0;
  font-size: 11.5px;
  line-height: 1.7;
  color: var(--ink-2);
  white-space: pre-wrap;
}
.dl-bar {
  margin-top: 10px;
}
.dl-track {
  height: 6px;
  border-radius: 3px;
  background: var(--surface);
  overflow: hidden;
  margin-bottom: 4px;
}
.dl-track i {
  display: block;
  height: 100%;
  background: var(--accent);
}
.dl-bar span {
  font-size: 10.5px;
  color: var(--ink-3);
}
.uc-acts {
  display: flex;
  gap: 8px;
  margin-top: 12px;
}
.btn-solid.sm,
.btn-ghost.sm {
  height: 38px;
  font-size: 12.5px;
  flex: 1;
}

.sw {
  width: 44px;
  height: 26px;
  border-radius: 14px;
  background: var(--line);
  position: relative;
  transition: background-color var(--dur-2) ease;
  flex: none;
}
.sw i {
  position: absolute;
  top: 3px;
  left: 3px;
  width: 20px;
  height: 20px;
  border-radius: 50%;
  background: #fff;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.18);
  transition: transform var(--dur-2) var(--ease-spring);
}
.sw.on {
  background: var(--accent);
}
.sw.on i {
  transform: translateX(18px);
}
</style>
