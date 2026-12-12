<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import AppBar from '@/components/AppBar.vue'
import Icon from '@/components/Icon.vue'
import Sheet from '@/components/Sheet.vue'
import {
  applyRestore,
  createLocalSnapshot,
  deleteLocalSnapshot,
  exportBackupToDownloads,
  getLocalStorageSummary,
  listLocalSnapshots,
  parseBackupText,
  readLocalSnapshotText,
  requestPersistentStorage,
  shareBackupFile,
  type LocalSnapshotMeta,
  type LocalStorageSummary,
  type ParsedBackup,
  type RestoreMode,
} from '@/lib/backup'
import {
  apiCloudStatus,
  apiDeleteCloudSnapshot,
  CloudApiError,
  downloadCloudSnapshotAsBackup,
  uploadCloudBackup,
  type CloudSnapshotItem,
  type SyncProgress,
} from '@/lib/cloud'
import { formatBytes } from '@/lib/crypto'
import { CLOUD_ENABLED } from '@/lib/features'
import { haptic, isNative, pickTextFile, platform } from '@/lib/native'
import { askConfirm } from '@/lib/dialog'
import { toast } from '@/lib/toast'
import {
  authState,
  cloudUsageRatio,
  isCloudEnabled,
  isLoggedIn,
  isUnlimitedQuota,
  updateCachedUser,
} from '@/stores/auth'
import { stats } from '@/stores/app'

const router = useRouter()

const tab = ref<'local' | 'cloud'>('local')
const summary = ref<LocalStorageSummary | null>(null)
const localSnaps = ref<LocalSnapshotMeta[]>([])
const localBusy = ref(false)
const snapNote = ref('')

/* 云端状态 */
const cloudSnaps = ref<CloudSnapshotItem[]>([])
const cloudLoading = ref(false)
const cloudError = ref('')
const cloudNote = ref('')
const syncProg = ref<SyncProgress | null>(null)

/* 还原预览弹层 */
const restoreOpen = ref(false)
const restoreSource = ref('')
const restoreParsed = ref<ParsedBackup | null>(null)
const restoreMode = ref<RestoreMode>('merge-newer')
const restoring = ref(false)

const cloudPercentText = computed(() => (isUnlimitedQuota.value ? '不限' : `${(cloudUsageRatio.value * 100).toFixed(1)}%`))

function fmtTime(val: number | string): string {
  const d = typeof val === 'number' ? new Date(val) : new Date(val)
  if (Number.isNaN(d.getTime())) return String(val || '')
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
}

async function loadLocal() {
  const [s, list] = await Promise.all([getLocalStorageSummary(), listLocalSnapshots()])
  summary.value = s
  localSnaps.value = list
}

async function loadCloud(silent = false) {
  if (!isLoggedIn.value || !authState.token) return
  cloudLoading.value = true
  cloudError.value = ''
  try {
    const res = await apiCloudStatus(authState.token)
    updateCachedUser(res.user)
    cloudSnaps.value = res.snapshots || []
  } catch (err) {
    const msg = err instanceof CloudApiError ? err.message : '无法加载云端备份列表'
    cloudError.value = msg
    if (!silent) toast(msg)
  } finally {
    cloudLoading.value = false
  }
}

onMounted(async () => {
  await loadLocal()
  if (isLoggedIn.value) void loadCloud(true)
})

/* ---------------- 本机存储与快照操作 ---------------- */

async function enablePersist() {
  const ok = await requestPersistentStorage()
  await loadLocal()
  if (ok === true) toast('已开启本机持久化存储保护')
  else if (ok === false) toast('当前环境未授予持久化标记，建议定期导出文件')
  else toast('当前运行环境自动管理私有存储')
}

async function doCreateLocalSnap() {
  if (localBusy.value) return
  localBusy.value = true
  try {
    const meta = await createLocalSnapshot(snapNote.value, 'manual')
    snapNote.value = ''
    await loadLocal()
    haptic('success')
    toast(`已创建本地快照（${meta.recordsCount} 条 · ${formatBytes(meta.sizeBytes)}）`)
  } catch {
    toast('本地快照创建失败，请检查设备剩余空间')
  } finally {
    localBusy.value = false
  }
}

async function doExportDownloads() {
  if (localBusy.value) return
  localBusy.value = true
  try {
    const r = await exportBackupToDownloads()
    if (r.ok) {
      haptic('success')
      if (r.mode === 'downloads') toast(`已保存到 ${r.location}`)
      else if (r.mode === 'picker') toast('备份已写入指定本地文件')
      else toast(isNative ? '备份已生成，请选择保存位置' : '已导出备份文件')
    }
  } catch {
    toast('导出备份失败，请重试')
  } finally {
    localBusy.value = false
  }
}

async function doShareBackup() {
  if (localBusy.value) return
  localBusy.value = true
  try {
    const ok = await shareBackupFile()
    if (ok) toast(isNative ? '已打开系统分享面板' : '已开始下载备份文件')
  } finally {
    localBusy.value = false
  }
}

async function doImportFile() {
  const text = await pickTextFile('application/json,.json')
  if (!text) return
  try {
    const parsed = await parseBackupText(text)
    restoreParsed.value = parsed
    restoreSource.value = '外部备份文件'
    restoreMode.value = 'merge-newer'
    restoreOpen.value = true
  } catch (err) {
    toast(err instanceof Error ? err.message : '导入失败，文件格式不正确')
  }
}

async function previewLocalSnap(snap: LocalSnapshotMeta) {
  const text = await readLocalSnapshotText(snap.id)
  if (!text) {
    toast('该快照内容已损坏或丢失')
    return
  }
  try {
    const parsed = await parseBackupText(text)
    restoreParsed.value = parsed
    restoreSource.value = `本机快照 · ${snap.note}`
    restoreMode.value = 'merge-newer'
    restoreOpen.value = true
  } catch (err) {
    toast(err instanceof Error ? err.message : '无法解析该快照')
  }
}

async function exportLocalSnap(snap: LocalSnapshotMeta) {
  const text = await readLocalSnapshotText(snap.id)
  if (!text) return toast('快照文件读取失败')
  const r = await exportBackupToDownloads(text, snap.filename)
  if (r.ok) toast(r.mode === 'downloads' ? `已保存到 ${r.location}` : '快照已导出')
}

async function removeLocalSnap(snap: LocalSnapshotMeta) {
  const ok = await askConfirm({
    title: '删除这份本机快照？',
    message: `删除「${snap.note}」（${formatBytes(snap.sizeBytes)}），不会影响当前正在使用的日记。`,
    confirmText: '删除快照',
    danger: true,
  })
  if (!ok) return
  await deleteLocalSnapshot(snap.id)
  await loadLocal()
  toast('已删除本机快照')
}

/* ---------------- 云端备份与还原操作 ---------------- */

async function doCloudUpload() {
  if (!isLoggedIn.value || !authState.token) {
    router.push('/account')
    return
  }
  if (!isCloudEnabled.value) {
    toast('当前账号未开通云端保存，请联系管理员开通')
    return
  }
  if (syncProg.value) return
  if (stats.value.total === 0) {
    const ok = await askConfirm({
      title: '当前本机还没有日记',
      message: '确定要提交一份空记录快照到云端吗？',
      confirmText: '继续上传',
    })
    if (!ok) return
  }

  try {
    const res = await uploadCloudBackup(authState.token, cloudNote.value, (p) => {
      syncProg.value = p
    })
    cloudNote.value = ''
    await loadCloud(true)
    haptic('success')
    const dedupHint = res.reusedBlobs > 0 ? `，复用云端 ${res.reusedBlobs} 张已有照片` : ''
    toast(`云端备份完成（新增上传 ${res.uploadedBlobs} 张${dedupHint}）`)
  } catch (err) {
    const msg = err instanceof CloudApiError ? err.message : '云端备份失败，请重试'
    toast(msg, 3200)
  } finally {
    syncProg.value = null
  }
}

async function previewCloudSnap(snap: CloudSnapshotItem) {
  if (!authState.token || syncProg.value) return
  try {
    const parsed = await downloadCloudSnapshotAsBackup(authState.token, snap.id, (p) => {
      syncProg.value = p
    })
    restoreParsed.value = parsed
    restoreSource.value = `云端快照 · ${snap.note || '云端备份'}`
    restoreMode.value = 'merge-newer'
    restoreOpen.value = true
  } catch (err) {
    toast(err instanceof CloudApiError ? err.message : '下载云端快照失败', 2800)
  } finally {
    syncProg.value = null
  }
}

async function removeCloudSnap(snap: CloudSnapshotItem) {
  if (!authState.token) return
  const ok = await askConfirm({
    title: '删除云端备份快照？',
    message: `将删除「${snap.note || snap.id}」，不再被其它快照引用的云端照片会自动清理并释放容量。`,
    confirmText: '删除并释放空间',
    danger: true,
  })
  if (!ok) return
  try {
    const r = await apiDeleteCloudSnapshot(authState.token, snap.id)
    await loadCloud(true)
    haptic('success')
    toast(`已删除云端快照，释放 ${formatBytes(r.freed_bytes)}`)
  } catch (err) {
    toast(err instanceof CloudApiError ? err.message : '删除失败')
  }
}

/* ---------------- 确认执行还原 ---------------- */

async function confirmRestore() {
  if (!restoreParsed.value || restoring.value) return
  if (restoreMode.value === 'overwrite') {
    const ok = await askConfirm({
      title: '确认覆盖本机全部记录？',
      message: '本机现有记录将被该备份完全替换。覆盖前系统会自动创建一份本机保护快照，方便随时回退。',
      confirmText: '确认覆盖',
      danger: true,
    })
    if (!ok) return
  }
  restoring.value = true
  try {
    const res = await applyRestore(restoreParsed.value, restoreMode.value, true)
    restoreOpen.value = false
    restoreParsed.value = null
    await loadLocal()
    haptic('success')
    if (restoreMode.value === 'overwrite') {
      toast(`已还原 ${res.finalCount} 条记录${res.safetyCreated ? '（已自动留存还原前快照）' : ''}`, 2600)
    } else {
      toast(`合并完成：新增 ${res.added} 天、更新 ${res.updated} 天，共 ${res.finalCount} 天`, 2600)
    }
  } catch {
    toast('还原过程出错，请重试')
  } finally {
    restoring.value = false
  }
}
</script>

<template>
  <div class="screen">
    <AppBar back title="数据与备份">
      <template #right>
        <button class="ib press" aria-label="刷新" @click="loadLocal(); isLoggedIn && loadCloud(true)">
          <Icon name="refresh" :size="18" />
        </button>
      </template>
    </AppBar>

    <div v-if="CLOUD_ENABLED" class="seg-wrap">
      <div class="seg full-seg">
        <button :class="{ on: tab === 'local' }" @click="tab = 'local'">本机存储与快照</button>
        <button :class="{ on: tab === 'cloud' }" @click="tab = 'cloud'; isLoggedIn && loadCloud(true)">
          云端保存
        </button>
      </div>
    </div>

    <div class="scroll">
      <!-- ==================== 本机存储与快照 ==================== -->
      <template v-if="tab === 'local'">
        <section class="card-box">
          <div class="card-hd">
            <div class="card-ic"><Icon name="hardDrive" :size="18" /></div>
            <div class="card-tt">
              <b>本机数据概览</b>
              <span>{{ stats.total }} 条日记 · {{ stats.photos }} 张照片<template v-if="stats.videos"> · {{ stats.videos }} 段视频</template></span>
            </div>
            <span class="pill" :class="{ ok: summary?.persisted === true }">
              {{ summary?.persisted === true ? '持久化已保护' : isNative ? '私有沙盒' : '标准存储' }}
            </span>
          </div>

          <div v-if="summary" class="stat-grid" :class="{ quad: summary.videosBytes > 0 }">
            <div class="sg">
              <b class="num">{{ formatBytes(summary.photosBytes) }}</b>
              <span>照片体积</span>
            </div>
            <div v-if="summary.videosBytes > 0" class="sg">
              <b class="num">{{ formatBytes(summary.videosBytes) }}</b>
              <span>视频体积</span>
            </div>
            <div class="sg">
              <b class="num">{{ formatBytes(summary.recordsBytes) }}</b>
              <span>文字索引</span>
            </div>
            <div class="sg">
              <b class="num">{{ formatBytes(summary.snapshotsBytes) }}</b>
              <span>{{ summary.snapshotsCount }} 份快照</span>
            </div>
          </div>

          <button
            v-if="!isNative && summary && summary.persisted === false"
            class="mini-link press"
            @click="enablePersist"
          >
            申请浏览器持久化存储保护 <Icon name="right" :size="13" />
          </button>
        </section>

        <!-- 快速操作 -->
        <section class="blk">
          <h2 class="bh">本机备份与还原</h2>

          <div class="snap-bar">
            <input
              v-model="snapNote"
              class="note-in"
              maxlength="40"
              placeholder="可选：为本次快照写一句备注"
            />
            <button class="btn-solid sm press" :disabled="localBusy" @click="doCreateLocalSnap">
              创建快照
            </button>
          </div>

          <div class="act-grid">
            <button class="act-card press" :disabled="localBusy" @click="doExportDownloads">
              <Icon name="download" :size="19" />
              <b>{{ platform === 'android' ? '存到手机下载目录' : '导出本地文件' }}</b>
              <span>{{ platform === 'android' ? 'Download/拾光备份' : '保存 .json 备份' }}</span>
            </button>
            <button class="act-card press" :disabled="localBusy" @click="doShareBackup">
              <Icon name="share" :size="19" />
              <b>分享导出备份</b>
              <span>发到电脑 / 网盘</span>
            </button>
            <button class="act-card press" :disabled="localBusy" @click="doImportFile">
              <Icon name="upload" :size="19" />
              <b>从文件导入还原</b>
              <span>支持合并与覆盖</span>
            </button>
          </div>
        </section>

        <!-- 本地快照列表 -->
        <section class="blk">
          <div class="bh-row">
            <h2 class="bh">本机快照库（{{ localSnaps.length }} / 10）</h2>
            <span class="bh-sub">含 SHA-256 校验</span>
          </div>

          <div v-if="!localSnaps.length" class="empty">
            还没有本机快照，点上方「创建快照」即可随时一键回退。
          </div>

          <div v-else class="snap-list">
            <article v-for="s in localSnaps" :key="s.id" class="snap-item">
              <div class="si-top">
                <div class="si-main">
                  <b>{{ s.note }}</b>
                  <span class="num">{{ fmtTime(s.createdAt) }}</span>
                </div>
                <span class="badge num">{{ formatBytes(s.sizeBytes) }}</span>
              </div>
              <p class="si-meta num">
                {{ s.recordsCount }} 条记录 · {{ s.photosCount }} 张照片<template v-if="s.videosCount"> · {{ s.videosCount }} 段视频</template> · v{{ s.appVersion }}
              </p>
              <div class="si-acts">
                <button class="sbtn primary press" @click="previewLocalSnap(s)">还原</button>
                <button class="sbtn press" @click="exportLocalSnap(s)">导出</button>
                <button class="sbtn danger press" @click="removeLocalSnap(s)">删除</button>
              </div>
            </article>
          </div>
        </section>
      </template>

      <!-- ==================== 云端保存（发布服务器 · 1 GB） ==================== -->
      <template v-else-if="CLOUD_ENABLED">
        <!-- 未登录 -->
        <section v-if="!isLoggedIn" class="card-box center-box">
          <div class="big-ic"><Icon name="cloud" :size="28" /></div>
          <h3>登录后启用云端保存</h3>
          <p class="desc">
            云端数据存放在独立发布服务器上，采用照片 SHA-256 去重增量同步，每个已开通账号享有 1 GB 独立云端空间。
          </p>
          <button class="btn-solid full press" @click="router.push('/account')">登录 / 注册账号</button>
        </section>

        <!-- 已登录但未开通 -->
        <section v-else-if="!isCloudEnabled" class="card-box center-box">
          <div class="big-ic muted-ic"><Icon name="lock" :size="26" /></div>
          <h3>云端保存尚未开通</h3>
          <p class="desc">
            当前登录账号：<b>{{ authState.user?.username }}</b>。<br />
            该账号暂未开通云端保存权限，请联系超级管理员（cyuhao）在后台为您开启云端保存（每账号上限 1 GB）。本地快照与导出还原不受影响。
          </p>
          <div class="row-btns">
            <button class="btn-ghost press" :disabled="cloudLoading" @click="loadCloud(false)">
              刷新开通状态
            </button>
            <button class="btn-solid press" @click="router.push('/account')">查看账号</button>
          </div>
        </section>

        <!-- 已开通云端保存 -->
        <template v-else>
          <section class="card-box">
            <div class="card-hd">
              <div class="card-ic jade"><Icon name="cloud" :size="18" /></div>
              <div class="card-tt">
                <b>{{ authState.user?.nickname }}（@{{ authState.user?.username }}）</b>
                <span>
                  云端保存已开通 · {{ isUnlimitedQuota ? '不限容量' : `配额 ${formatBytes(authState.user?.quota_bytes ?? 1073741824)}` }}
                </span>
              </div>
              <span class="pill ok num">{{ cloudPercentText }}</span>
            </div>

            <div class="quota-bar">
              <i :style="{ width: Math.min(100, cloudUsageRatio * 100) + '%' }" :class="{ high: !isUnlimitedQuota && cloudUsageRatio > 0.85 }" />
            </div>
            <div class="quota-meta num">
              <span>已用 {{ formatBytes(authState.user?.used_bytes || 0) }}</span>
              <span>
                {{
                  isUnlimitedQuota
                    ? `不限配额（服务器可用 ${formatBytes(authState.user?.remaining_bytes || 0)}）`
                    : `剩余 ${formatBytes(authState.user?.remaining_bytes || 0)} / ${formatBytes(authState.user?.quota_bytes ?? 1073741824)}`
                }}
              </span>
            </div>

            <!-- 同步进度条 -->
            <div v-if="syncProg" class="sync-box">
              <div class="sync-row">
                <span>{{ syncProg.message }}</span>
                <b class="num">{{ syncProg.done }}/{{ syncProg.total }}</b>
              </div>
              <div class="sync-track">
                <i :style="{ width: Math.round((syncProg.done / Math.max(1, syncProg.total)) * 100) + '%' }" />
              </div>
            </div>

            <div class="snap-bar" style="margin-top: 14px">
              <input
                v-model="cloudNote"
                class="note-in"
                maxlength="60"
                placeholder="可选：云端备份备注（如：换新手机前）"
                :disabled="!!syncProg"
              />
              <button class="btn-solid sm press" :disabled="!!syncProg" @click="doCloudUpload">
                <Icon name="cloudUp" :size="15" /> 立即备份
              </button>
            </div>
          </section>

          <section class="blk">
            <div class="bh-row">
              <h2 class="bh">云端快照（{{ cloudSnaps.length }} 份）</h2>
              <span class="bh-sub">同照片自动去重，不重复占容量</span>
            </div>

            <p v-if="cloudError" class="err-tip">{{ cloudError }}</p>
            <div v-else-if="cloudLoading && !cloudSnaps.length" class="empty">正在读取云端快照…</div>
            <div v-else-if="!cloudSnaps.length" class="empty">
              云端还没有备份快照，点上方「立即备份」上传第一份。
            </div>

            <div v-else class="snap-list">
              <article v-for="s in cloudSnaps" :key="s.id" class="snap-item">
                <div class="si-top">
                  <div class="si-main">
                    <b>{{ s.note || '云端备份' }}</b>
                    <span class="num">{{ fmtTime(s.created_at) }}</span>
                  </div>
                  <span class="badge num">{{ s.device || '设备' }}</span>
                </div>
                <p class="si-meta num">
                  {{ s.records_count }} 条记录 · {{ s.photos_count }} 张照片 · 索引 {{ formatBytes(s.size) }}
                  <template v-if="s.app_version"> · v{{ s.app_version }}</template>
                </p>
                <div class="si-acts">
                  <button class="sbtn primary press" :disabled="!!syncProg" @click="previewCloudSnap(s)">
                    拉取还原
                  </button>
                  <button class="sbtn danger press" :disabled="!!syncProg" @click="removeCloudSnap(s)">
                    删除释放空间
                  </button>
                </div>
              </article>
            </div>
          </section>
        </template>
      </template>

      <div style="height: 36px" />
    </div>

    <!-- 还原预览与策略确认弹层 -->
    <Sheet :open="restoreOpen" title="确认还原备份" @close="restoreOpen = false">
      <div v-if="restoreParsed" class="rs-body">
        <p class="rs-src">{{ restoreSource }}</p>
        <div class="rs-stats">
          <div><b class="num">{{ restoreParsed.recordsCount }}</b><span>备份记录</span></div>
          <div><b class="num">{{ restoreParsed.photosCount }}</b><span>包含照片<template v-if="restoreParsed.videosCount"> · {{ restoreParsed.videosCount }} 段视频</template></span></div>
          <div><b class="num">{{ restoreParsed.diff.newDates }}</b><span>新增日期</span></div>
          <div><b class="num">{{ restoreParsed.diff.conflictDates }}</b><span>同日重叠</span></div>
        </div>

        <p v-if="restoreParsed.checksumValid === true" class="chk ok">SHA-256 完整性校验通过</p>
        <p v-else-if="restoreParsed.checksumValid === false" class="chk warn">
          校验和与文件不符，文件可能被手动修改过，请谨慎确认
        </p>

        <div class="modes">
          <button
            class="mopt press"
            :class="{ on: restoreMode === 'merge-newer' }"
            @click="restoreMode = 'merge-newer'"
          >
            <b>智能合并（推荐）</b>
            <span>保留双方所有日期；同日重叠时保留较新修改的版本</span>
          </button>
          <button
            class="mopt press"
            :class="{ on: restoreMode === 'merge-backup' }"
            @click="restoreMode = 'merge-backup'"
          >
            <b>合并（备份优先）</b>
            <span>保留本机独有日期；同日重叠时用备份版本覆盖</span>
          </button>
          <button
            class="mopt danger press"
            :class="{ on: restoreMode === 'overwrite' }"
            @click="restoreMode = 'overwrite'"
          >
            <b>完全覆盖本机</b>
            <span>替换为该备份全部记录（覆盖前会自动创建一份本机保护快照）</span>
          </button>
        </div>

        <button class="btn-solid full press" :disabled="restoring" @click="confirmRestore">
          {{ restoring ? '正在还原并落盘…' : '确认开始还原' }}
        </button>
      </div>
    </Sheet>
  </div>
</template>

<style scoped>
.ib {
  width: 36px;
  height: 36px;
  display: grid;
  place-items: center;
  color: var(--ink-2);
  border-radius: 50%;
}
.seg-wrap {
  padding: 4px 16px 10px;
}
.full-seg {
  width: 100%;
  display: grid;
  grid-template-columns: 1fr 1fr;
}
.full-seg > button {
  height: 34px;
  font-size: 12.5px;
  font-weight: 500;
}

.card-box {
  margin: 8px 16px 0;
  padding: 16px;
  border-radius: var(--r-lg);
  background: var(--surface);
  box-shadow: var(--shadow-1);
}
.card-hd {
  display: flex;
  align-items: center;
  gap: 11px;
}
.card-ic {
  width: 38px;
  height: 38px;
  border-radius: 12px;
  display: grid;
  place-items: center;
  background: var(--accent-wash);
  color: var(--accent);
  flex: none;
}
.card-ic.jade {
  background: var(--jade-soft);
  color: var(--jade);
}
.card-tt {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.card-tt b {
  font-size: 13.5px;
  color: var(--ink);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.card-tt span {
  font-size: 11px;
  color: var(--ink-3);
}
.pill {
  flex: none;
  font-size: 10.5px;
  padding: 3px 9px;
  border-radius: var(--r-pill);
  background: var(--surface-2);
  color: var(--ink-3);
}
.pill.ok {
  background: var(--jade-soft);
  color: var(--jade);
  font-weight: 600;
}

.stat-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 8px;
  margin-top: 14px;
  padding-top: 12px;
  border-top: 1px solid var(--line-soft);
}
/* 有视频时多一格：改成 2×2，别在第二行孤零零挂一个 */
.stat-grid.quad {
  grid-template-columns: repeat(2, 1fr);
}
.sg {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 3px;
}
.sg b {
  font-size: 14px;
  color: var(--ink);
}
.sg span {
  font-size: 10px;
  color: var(--ink-4);
}
.mini-link {
  margin-top: 12px;
  display: inline-flex;
  align-items: center;
  gap: 3px;
  font-size: 11.5px;
  color: var(--accent);
  font-weight: 500;
}

.blk {
  margin: 20px 16px 0;
}
.bh-row {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  margin-bottom: 10px;
}
.bh {
  margin: 0 0 10px;
  font-size: 11px;
  font-weight: 600;
  color: var(--ink-3);
  letter-spacing: 0.08em;
}
.bh-row .bh {
  margin: 0;
}
.bh-sub {
  font-size: 10px;
  color: var(--ink-4);
}

.snap-bar {
  display: flex;
  gap: 8px;
  align-items: center;
}
.note-in {
  flex: 1;
  min-width: 0;
  height: 42px;
  padding: 0 12px;
  border-radius: var(--r-md);
  background: var(--surface);
  box-shadow: inset 0 0 0 1px var(--line-soft);
  font-size: 12.5px;
  color: var(--ink);
}
.note-in::placeholder {
  color: var(--ink-4);
}
.btn-solid.sm {
  height: 42px;
  padding: 0 14px;
  font-size: 12.5px;
  flex: none;
}

.act-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 8px;
  margin-top: 10px;
}
.act-card {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 5px;
  padding: 14px 6px 12px;
  border-radius: var(--r-md);
  background: var(--surface);
  box-shadow: var(--shadow-1);
  color: var(--accent);
  text-align: center;
}
.act-card b {
  font-size: 11.5px;
  color: var(--ink);
  font-weight: 600;
}
.act-card span {
  font-size: 9.5px;
  color: var(--ink-4);
  line-height: 1.3;
}

.empty {
  padding: 26px 16px;
  text-align: center;
  border-radius: var(--r-md);
  background: var(--surface);
  font-size: 12px;
  color: var(--ink-3);
  line-height: 1.7;
}
.err-tip {
  padding: 14px;
  border-radius: var(--r-md);
  background: var(--surface);
  color: var(--danger);
  font-size: 12px;
  margin: 0;
}

.snap-list {
  display: flex;
  flex-direction: column;
  gap: 9px;
}
.snap-item {
  padding: 13px 14px;
  border-radius: var(--r-md);
  background: var(--surface);
  box-shadow: var(--shadow-1);
}
.si-top {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
}
.si-main {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}
.si-main b {
  font-size: 13px;
  color: var(--ink);
  word-break: break-word;
}
.si-main span {
  font-size: 10.5px;
  color: var(--ink-4);
}
.badge {
  flex: none;
  font-size: 10.5px;
  padding: 2px 8px;
  border-radius: var(--r-pill);
  background: var(--surface-2);
  color: var(--ink-2);
}
.si-meta {
  margin: 8px 0 10px;
  font-size: 11px;
  color: var(--ink-3);
}
.si-acts {
  display: flex;
  gap: 8px;
}
.sbtn {
  height: 30px;
  padding: 0 12px;
  border-radius: var(--r-pill);
  background: var(--surface-2);
  color: var(--ink-2);
  font-size: 11.5px;
  font-weight: 500;
}
.sbtn.primary {
  background: var(--accent-wash);
  color: var(--accent);
}
.sbtn.danger {
  color: var(--danger);
  margin-left: auto;
}

.center-box {
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  padding: 26px 20px;
}
.big-ic {
  width: 54px;
  height: 54px;
  border-radius: 18px;
  background: var(--accent-wash);
  color: var(--accent);
  display: grid;
  place-items: center;
  margin-bottom: 12px;
}
.big-ic.muted-ic {
  background: var(--surface-2);
  color: var(--ink-3);
}
.center-box h3 {
  margin: 0 0 8px;
  font-size: 16px;
  color: var(--ink);
}
.desc {
  margin: 0 0 18px;
  font-size: 12px;
  line-height: 1.85;
  color: var(--ink-3);
}
.row-btns {
  display: flex;
  gap: 10px;
  width: 100%;
}
.row-btns > button {
  flex: 1;
}
.full {
  width: 100%;
}

.quota-bar {
  margin-top: 14px;
  height: 7px;
  border-radius: 4px;
  background: var(--surface-2);
  overflow: hidden;
}
.quota-bar i {
  display: block;
  height: 100%;
  border-radius: 4px;
  background: var(--jade);
  transition: width 0.35s var(--ease-out);
}
.quota-bar i.high {
  background: var(--danger);
}
.quota-meta {
  display: flex;
  justify-content: space-between;
  margin-top: 7px;
  font-size: 10.5px;
  color: var(--ink-3);
}

.sync-box {
  margin-top: 12px;
  padding: 10px 12px;
  border-radius: var(--r-sm);
  background: var(--surface-2);
}
.sync-row {
  display: flex;
  justify-content: space-between;
  font-size: 11px;
  color: var(--ink-2);
  margin-bottom: 6px;
}
.sync-track {
  height: 5px;
  border-radius: 3px;
  background: var(--line);
  overflow: hidden;
}
.sync-track i {
  display: block;
  height: 100%;
  background: var(--accent);
  transition: width 0.2s linear;
}

.rs-body {
  padding: 4px 20px 20px;
}
.rs-src {
  margin: 0 0 12px;
  font-size: 12px;
  color: var(--ink-3);
}
.rs-stats {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 6px;
  padding: 12px 6px;
  border-radius: var(--r-md);
  background: var(--surface-2);
  margin-bottom: 12px;
}
.rs-stats div {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
}
.rs-stats b {
  font-size: 16px;
  color: var(--ink);
}
.rs-stats span {
  font-size: 9.5px;
  color: var(--ink-3);
}
.chk {
  margin: 0 0 12px;
  font-size: 11px;
  padding: 7px 10px;
  border-radius: var(--r-xs);
}
.chk.ok {
  background: var(--jade-soft);
  color: var(--jade);
}
.chk.warn {
  background: var(--accent-wash);
  color: var(--danger);
}
.modes {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-bottom: 16px;
}
.mopt {
  text-align: left;
  padding: 11px 13px;
  border-radius: var(--r-md);
  background: var(--surface-2);
  box-shadow: inset 0 0 0 1.5px transparent;
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.mopt b {
  font-size: 13px;
  color: var(--ink);
}
.mopt span {
  font-size: 11px;
  color: var(--ink-3);
  line-height: 1.5;
}
.mopt.on {
  background: var(--accent-wash);
  box-shadow: inset 0 0 0 1.5px var(--accent);
}
.mopt.danger.on {
  box-shadow: inset 0 0 0 1.5px var(--danger);
}
.mopt.danger b {
  color: var(--danger);
}
</style>
