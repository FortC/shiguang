<script setup lang="ts">
import { onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import AppBar from '@/components/AppBar.vue'
import Icon from '@/components/Icon.vue'
import Sheet from '@/components/Sheet.vue'
import {
  apiAdminClearCloudData,
  apiAdminCreateUser,
  apiAdminDeleteUser,
  apiAdminListUsers,
  apiAdminOverview,
  apiAdminUpdateUser,
  CloudApiError,
  type AdminOverview,
  type CloudUser,
} from '@/lib/cloud'
import { formatBytes } from '@/lib/crypto'
import { askConfirm } from '@/lib/dialog'
import { haptic } from '@/lib/native'
import { toast } from '@/lib/toast'
import { authState, isSuperAdmin } from '@/stores/auth'

const router = useRouter()

const overview = ref<AdminOverview | null>(null)
const users = ref<CloudUser[]>([])
const loading = ref(false)
const query = ref('')
const cloudFilter = ref<'all' | 'enabled' | 'disabled'>('all')
const busyId = ref<number | null>(null)

/* 新建账号弹层 */
const createOpen = ref(false)
const cUsername = ref('')
const cNickname = ref('')
const cPassword = ref('')
const cCloudEnabled = ref(true)
const cQuotaMb = ref(1024)
const creating = ref(false)

/* 编辑单个用户弹层 */
const editUser = ref<CloudUser | null>(null)
const editOpen = ref(false)
const eResetPwd = ref('')
const eQuotaMb = ref(1024)
const savingEdit = ref(false)

async function loadAll() {
  if (!authState.token || !isSuperAdmin.value) return
  loading.value = true
  try {
    const [ov, list] = await Promise.all([
      apiAdminOverview(authState.token),
      apiAdminListUsers(authState.token, query.value, cloudFilter.value),
    ])
    overview.value = ov
    users.value = list.users
  } catch (err) {
    toast(err instanceof CloudApiError ? err.message : '加载管理员数据失败')
  } finally {
    loading.value = false
  }
}

let searchTimer: number | undefined
watch([query, cloudFilter], () => {
  window.clearTimeout(searchTimer)
  searchTimer = window.setTimeout(() => {
    void loadAll()
  }, 180)
})

onMounted(() => {
  if (!isSuperAdmin.value) {
    toast('仅超级管理员可访问控制台')
    router.replace('/account')
    return
  }
  void loadAll()
})

async function toggleCloud(u: CloudUser) {
  if (!authState.token || u.role === 'superadmin' || busyId.value === u.id) return
  const next = !u.cloud_enabled
  busyId.value = u.id
  try {
    const res = await apiAdminUpdateUser(authState.token, u.id, { cloud_enabled: next })
    const idx = users.value.findIndex((x) => x.id === u.id)
    if (idx >= 0) users.value[idx] = res.user
    overview.value = await apiAdminOverview(authState.token)
    haptic('select')
    const quotaLabel = u.quota_bytes > 0 ? formatBytes(u.quota_bytes) : '不限容量'
    toast(next ? `已为 ${u.username} 开通云端保存（${quotaLabel}）` : `已关闭 ${u.username} 的云端保存权限`)
  } catch (err) {
    toast(err instanceof CloudApiError ? err.message : '权限更新失败')
  } finally {
    busyId.value = null
  }
}

function parseQuotaMb(val: number): number | null {
  if (!Number.isFinite(val) || val < 0) return null
  const mb = Math.round(val)
  if (mb === 0) return 0
  const bytes = mb * 1024 * 1024
  if (!Number.isSafeInteger(bytes) || bytes > 1024 ** 5) return null
  return bytes
}

const QUOTA_PRESETS = [
  { label: '1 GB', mb: 1024 },
  { label: '5 GB', mb: 5120 },
  { label: '10 GB', mb: 10240 },
  { label: '20 GB', mb: 20480 },
  { label: '不限', mb: 0 },
]

async function doCreate() {
  if (!authState.token || creating.value) return
  const u = cUsername.value.trim()
  const p = cPassword.value
  if (!/^[A-Za-z0-9_.-]{3,32}$/.test(u)) return toast('账号需为 3–32 位字母/数字/下划线')
  if (p.length < 6) return toast('密码至少 6 位')
  const quotaBytes = parseQuotaMb(Number(cQuotaMb.value))
  if (quotaBytes === null) return toast('请输入有效的非负整数配额（MB，0 表示不限）')
  creating.value = true
  try {
    await apiAdminCreateUser(authState.token, {
      username: u,
      password: p,
      nickname: cNickname.value.trim(),
      cloud_enabled: cCloudEnabled.value,
      quota_bytes: quotaBytes,
    })
    createOpen.value = false
    cUsername.value = ''
    cNickname.value = ''
    cPassword.value = ''
    cCloudEnabled.value = true
    cQuotaMb.value = 1024
    haptic('success')
    toast(`已创建账号 ${u}`)
    await loadAll()
  } catch (err) {
    toast(err instanceof CloudApiError ? err.message : '创建账号失败')
  } finally {
    creating.value = false
  }
}

function openManage(u: CloudUser) {
  editUser.value = u
  eResetPwd.value = ''
  eQuotaMb.value = u.quota_bytes > 0 ? Math.max(1, Math.round(u.quota_bytes / (1024 * 1024))) : 0
  editOpen.value = true
}

async function saveQuotaAndPwd() {
  if (!authState.token || !editUser.value || savingEdit.value) return
  const u = editUser.value
  const quotaBytes = parseQuotaMb(Number(eQuotaMb.value))
  if (quotaBytes === null) return toast('请输入有效的非负整数配额（MB，0 表示不限）')
  const patch: { quota_bytes: number; password?: string } = { quota_bytes: quotaBytes }
  if (eResetPwd.value) {
    if (eResetPwd.value.length < 6) return toast('新密码至少 6 位')
    patch.password = eResetPwd.value
  }
  savingEdit.value = true
  try {
    await apiAdminUpdateUser(authState.token, u.id, patch)
    editOpen.value = false
    haptic('success')
    toast('账号配置已更新')
    await loadAll()
  } catch (err) {
    toast(err instanceof CloudApiError ? err.message : '保存失败')
  } finally {
    savingEdit.value = false
  }
}

async function toggleActive(u: CloudUser) {
  if (!authState.token || u.role === 'superadmin') return
  const next = !u.active
  const ok = await askConfirm({
    title: next ? `重新启用 ${u.username}？` : `禁用账号 ${u.username}？`,
    message: next ? '启用后该账号可正常登录。' : '禁用后该账号将立即下线且无法登录。',
    confirmText: next ? '启用' : '禁用',
    danger: !next,
  })
  if (!ok) return
  try {
    await apiAdminUpdateUser(authState.token, u.id, { active: next })
    editOpen.value = false
    toast(next ? '账号已启用' : '账号已禁用')
    await loadAll()
  } catch (err) {
    toast(err instanceof CloudApiError ? err.message : '操作失败')
  }
}

async function clearCloud(u: CloudUser) {
  if (!authState.token) return
  const ok = await askConfirm({
    title: `清空 ${u.username} 的云端数据？`,
    message: `将永久删除该账号在发布服务器上的 ${u.snapshot_count} 份快照（${formatBytes(u.used_bytes)}），不可恢复。`,
    confirmText: '清空云端',
    danger: true,
  })
  if (!ok) return
  try {
    await apiAdminClearCloudData(authState.token, u.id)
    editOpen.value = false
    haptic('success')
    toast('已清空该账号云端数据')
    await loadAll()
  } catch (err) {
    toast(err instanceof CloudApiError ? err.message : '清空失败')
  }
}

async function deleteAccount(u: CloudUser) {
  if (!authState.token || u.role === 'superadmin') return
  const ok = await askConfirm({
    title: `永久删除账号 ${u.username}？`,
    message: '账号及其在发布服务器上的全部云端备份数据将被彻底删除，不可恢复。',
    confirmText: '永久删除',
    danger: true,
  })
  if (!ok) return
  try {
    await apiAdminDeleteUser(authState.token, u.id)
    editOpen.value = false
    haptic('success')
    toast(`已删除账号 ${u.username}`)
    await loadAll()
  } catch (err) {
    toast(err instanceof CloudApiError ? err.message : '删除失败')
  }
}
</script>

<template>
  <div class="screen">
    <AppBar back title="云端权限管理">
      <template #right>
        <button class="ib press" aria-label="新建账号" @click="createOpen = true">
          <Icon name="plus" :size="20" />
        </button>
      </template>
    </AppBar>

    <div class="scroll">
      <!-- 服务器概览 -->
      <section v-if="overview" class="ov-card">
        <div class="ov-hd">
          <span>发布服务器云端存储</span>
          <b class="num">剩余磁盘 {{ formatBytes(overview.server_disk_free) }}</b>
        </div>
        <div class="ov-grid">
          <div><b class="num">{{ overview.total_users }}</b><span>总账号</span></div>
          <div><b class="num">{{ overview.cloud_enabled_users }}</b><span>已开通云端</span></div>
          <div><b class="num">{{ overview.total_snapshots }}</b><span>总快照数</span></div>
          <div><b class="num">{{ formatBytes(overview.total_used_bytes) }}</b><span>云端总占用</span></div>
        </div>
      </section>

      <!-- 搜索与筛选 -->
      <div class="search-row">
        <Icon name="search" :size="16" class="s-ic" />
        <input v-model="query" placeholder="搜索账号或昵称" />
        <button v-if="query" class="clr press" @click="query = ''"><Icon name="close" :size="12" /></button>
      </div>

      <div class="filters">
        <button class="f press" :class="{ on: cloudFilter === 'all' }" @click="cloudFilter = 'all'">全部</button>
        <button class="f press" :class="{ on: cloudFilter === 'enabled' }" @click="cloudFilter = 'enabled'">已开通云端</button>
        <button class="f press" :class="{ on: cloudFilter === 'disabled' }" @click="cloudFilter = 'disabled'">未开通</button>
        <button class="f press rf-pill" :disabled="loading" @click="loadAll">
          <Icon name="refresh" :size="12" /> 刷新
        </button>
      </div>

      <!-- 账号列表 -->
      <section class="list">
        <div v-if="loading && !users.length" class="empty">正在加载账号列表…</div>
        <div v-else-if="!users.length" class="empty">没有匹配的账号</div>

        <article v-for="u in users" :key="u.id" class="ucard" :class="{ off: !u.active }">
          <div class="uc-top">
            <button class="uc-left press" @click="openManage(u)">
              <div class="uav" :class="{ admin: u.role === 'superadmin' }">
                {{ (u.nickname || u.username).slice(0, 1).toUpperCase() }}
              </div>
              <div class="uinfo">
                <div class="urow">
                  <b>{{ u.nickname }}</b>
                  <span v-if="u.role === 'superadmin'" class="tag admin">超管</span>
                  <span v-if="!u.active" class="tag banned">已禁用</span>
                </div>
                <span class="sub">@{{ u.username }} · {{ u.snapshot_count }} 份云端快照</span>
              </div>
            </button>

            <div class="uc-right">
              <span class="clbl">{{ u.cloud_enabled ? '云端已开' : '未开通' }}</span>
              <button
                class="sw press"
                :class="{ on: u.cloud_enabled, locked: u.role === 'superadmin' }"
                :disabled="u.role === 'superadmin' || busyId === u.id"
                :aria-label="u.cloud_enabled ? '关闭云端保存' : '开通云端保存'"
                @click="toggleCloud(u)"
              >
                <i />
              </button>
            </div>
          </div>

          <div class="ubar">
            <i
              :style="{
                width: Math.min(100, u.quota_bytes > 0 ? (u.used_bytes / u.quota_bytes) * 100 : 0) + '%',
              }"
            />
          </div>
          <div class="umeta num">
            <span>
              已用 {{ formatBytes(u.used_bytes) }} / {{ u.quota_bytes > 0 ? formatBytes(u.quota_bytes) : '不限' }}
            </span>
            <button class="mg-link press" @click="openManage(u)">更多管理</button>
          </div>
        </article>
      </section>

      <div style="height: 36px" />
    </div>

    <!-- 新建账号弹层 -->
    <Sheet :open="createOpen" title="新建账号" @close="createOpen = false">
      <form class="sform" @submit.prevent="doCreate">
        <label class="field">
          <span>登录账号</span>
          <input v-model="cUsername" maxlength="32" placeholder="3–32 位字母、数字、下划线" />
        </label>
        <label class="field">
          <span>昵称（选填）</span>
          <input v-model="cNickname" maxlength="24" placeholder="显示名称" />
        </label>
        <label class="field">
          <span>初始密码</span>
          <input v-model="cPassword" type="password" maxlength="128" placeholder="至少 6 位" />
        </label>
        <div class="srow">
          <span>创建后立即开通云端保存</span>
          <button type="button" class="sw press" :class="{ on: cCloudEnabled }" @click="cCloudEnabled = !cCloudEnabled">
            <i />
          </button>
        </div>
        <label class="field">
          <span>云端容量配额（MB，填 0 表示不限）</span>
          <input v-model.number="cQuotaMb" type="number" min="0" step="1" />
          <div class="qpresets">
            <button
              v-for="p in QUOTA_PRESETS"
              :key="p.mb"
              type="button"
              class="qp press"
              :class="{ on: Number(cQuotaMb) === p.mb }"
              @click="cQuotaMb = p.mb"
            >
              {{ p.label }}
            </button>
          </div>
        </label>
        <button type="submit" class="btn-solid full press" :disabled="creating">
          {{ creating ? '创建中…' : '创建账号' }}
        </button>
      </form>
    </Sheet>

    <!-- 管理用户弹层 -->
    <Sheet :open="editOpen" :title="editUser ? `管理 @${editUser.username}` : '管理账号'" @close="editOpen = false">
      <div v-if="editUser" class="sform">
        <label class="field">
          <span>云端容量配额（MB，填 0 表示不限）</span>
          <input v-model.number="eQuotaMb" type="number" min="0" step="1" />
          <div class="qpresets">
            <button
              v-for="p in QUOTA_PRESETS"
              :key="p.mb"
              type="button"
              class="qp press"
              :class="{ on: Number(eQuotaMb) === p.mb }"
              @click="eQuotaMb = p.mb"
            >
              {{ p.label }}
            </button>
          </div>
        </label>
        <label class="field">
          <span>重置密码（留空则不修改）</span>
          <input v-model="eResetPwd" type="password" maxlength="128" placeholder="输入 6 位以上新密码" />
        </label>
        <button class="btn-solid full press" :disabled="savingEdit" @click="saveQuotaAndPwd">
          {{ savingEdit ? '保存中…' : '保存配额 / 密码修改' }}
        </button>

        <div class="hair" style="margin: 6px 0" />

        <div class="danger-acts">
          <button class="btn-ghost full press" @click="clearCloud(editUser)">
            清空该账号云端数据（{{ formatBytes(editUser.used_bytes) }}）
          </button>
          <button
            v-if="editUser.role !== 'superadmin'"
            class="btn-ghost full press"
            @click="toggleActive(editUser)"
          >
            {{ editUser.active ? '禁用该账号' : '重新启用该账号' }}
          </button>
          <button
            v-if="editUser.role !== 'superadmin'"
            class="btn-danger full press"
            @click="deleteAccount(editUser)"
          >
            永久删除该账号及云端数据
          </button>
        </div>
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
.ov-card {
  margin: 8px 16px 0;
  padding: 15px 14px;
  border-radius: var(--r-lg);
  background: var(--surface);
  box-shadow: var(--shadow-1);
}
.ov-hd {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 12px;
  font-size: 11px;
  color: var(--ink-3);
}
.ov-hd b {
  color: var(--jade);
  font-weight: 600;
}
.ov-grid {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 6px;
}
.ov-grid div {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 3px;
}
.ov-grid b {
  font-size: 15px;
  color: var(--ink);
}
.ov-grid span {
  font-size: 9.5px;
  color: var(--ink-4);
}

.search-row {
  margin: 14px 16px 0;
  height: 40px;
  padding: 0 12px;
  border-radius: var(--r-md);
  background: var(--surface);
  box-shadow: inset 0 0 0 1px var(--line-soft);
  display: flex;
  align-items: center;
  gap: 8px;
}
.s-ic {
  color: var(--ink-4);
}
.search-row input {
  flex: 1;
  font-size: 13px;
  color: var(--ink);
}
.clr {
  width: 22px;
  height: 22px;
  border-radius: 50%;
  background: var(--surface-2);
  display: grid;
  place-items: center;
  color: var(--ink-3);
}

.filters {
  display: flex;
  gap: 6px;
  padding: 10px 16px 4px;
  flex-wrap: wrap;
}
.f {
  height: 28px;
  padding: 0 11px;
  border-radius: var(--r-pill);
  font-size: 11.5px;
  color: var(--ink-2);
  background: var(--surface);
  box-shadow: inset 0 0 0 1px var(--line-soft);
  display: inline-flex;
  align-items: center;
  gap: 4px;
}
.f.on {
  background: var(--ink);
  color: var(--bg);
  box-shadow: none;
}
.rf-pill {
  margin-left: auto;
}

.list {
  padding: 10px 16px 0;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.empty {
  padding: 36px 16px;
  text-align: center;
  font-size: 12px;
  color: var(--ink-3);
}
.ucard {
  padding: 13px 14px;
  border-radius: var(--r-lg);
  background: var(--surface);
  box-shadow: var(--shadow-1);
}
.ucard.off {
  opacity: 0.65;
}
.uc-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}
.uc-left {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
  flex: 1;
  text-align: left;
}
.uav {
  width: 38px;
  height: 38px;
  border-radius: 12px;
  background: var(--surface-2);
  color: var(--ink-2);
  font-weight: 600;
  font-size: 15px;
  display: grid;
  place-items: center;
  flex: none;
}
.uav.admin {
  background: var(--accent-wash);
  color: var(--accent);
}
.uinfo {
  min-width: 0;
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.urow {
  display: flex;
  align-items: center;
  gap: 5px;
}
.urow b {
  font-size: 13.5px;
  color: var(--ink);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.tag {
  font-size: 9.5px;
  padding: 1px 6px;
  border-radius: var(--r-pill);
}
.tag.admin {
  background: var(--accent-wash);
  color: var(--accent);
}
.tag.banned {
  background: var(--surface-2);
  color: var(--danger);
}
.sub {
  font-size: 11px;
  color: var(--ink-3);
}
.uc-right {
  display: flex;
  align-items: center;
  gap: 7px;
  flex: none;
}
.clbl {
  font-size: 10.5px;
  color: var(--ink-3);
}
.sw {
  width: 42px;
  height: 24px;
  border-radius: 13px;
  background: var(--line);
  position: relative;
  transition: background-color var(--dur-2) ease;
}
.sw i {
  position: absolute;
  top: 2px;
  left: 2px;
  width: 20px;
  height: 20px;
  border-radius: 50%;
  background: #fff;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.18);
  transition: transform var(--dur-2) var(--ease-spring);
}
.sw.on {
  background: var(--jade);
}
.sw.on i {
  transform: translateX(18px);
}
.sw.locked {
  opacity: 0.6;
}

.ubar {
  margin-top: 11px;
  height: 5px;
  border-radius: 3px;
  background: var(--surface-2);
  overflow: hidden;
}
.ubar i {
  display: block;
  height: 100%;
  background: var(--accent);
}
.umeta {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-top: 7px;
  font-size: 10.5px;
  color: var(--ink-3);
}
.mg-link {
  font-size: 11px;
  color: var(--accent);
  font-weight: 500;
}

.sform {
  padding: 4px 20px 20px;
  display: flex;
  flex-direction: column;
  gap: 13px;
}
.field {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.field span {
  font-size: 11.5px;
  color: var(--ink-3);
}
.field input {
  width: 100%;
  height: 42px;
  padding: 0 12px;
  border-radius: var(--r-md);
  background: var(--surface-2);
  font-size: 13px;
  color: var(--ink);
}
.qpresets {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 2px;
}
.qp {
  height: 26px;
  padding: 0 10px;
  border-radius: var(--r-pill);
  font-size: 11px;
  color: var(--ink-2);
  background: var(--surface-2);
  box-shadow: inset 0 0 0 1px var(--line-soft);
}
.qp.on {
  background: var(--accent-wash);
  color: var(--accent);
  box-shadow: inset 0 0 0 1px var(--accent);
  font-weight: 600;
}
.srow {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 13px;
  color: var(--ink);
}
.full {
  width: 100%;
}
.danger-acts {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.btn-danger {
  height: 44px;
  border-radius: var(--r-md);
  background: var(--danger);
  color: #fff;
  font-size: 13.5px;
  font-weight: 500;
}
</style>
