<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import AppBar from '@/components/AppBar.vue'
import Icon from '@/components/Icon.vue'
import Mark from '@/components/Mark.vue'
import Sheet from '@/components/Sheet.vue'
import { CloudApiError } from '@/lib/cloud'
import { formatBytes } from '@/lib/crypto'
import { askConfirm } from '@/lib/dialog'
import { haptic } from '@/lib/native'
import { toast } from '@/lib/toast'
import {
  authState,
  changeAccountPassword,
  cloudUsageRatio,
  isCloudEnabled,
  isLoggedIn,
  isSuperAdmin,
  isUnlimitedQuota,
  loginAccount,
  logoutAccount,
  refreshAuthProfile,
  registerAccount,
} from '@/stores/auth'

const router = useRouter()

const mode = ref<'login' | 'register'>('login')
const username = ref('')
const password = ref('')
const confirmPwd = ref('')
const nickname = ref('')
const showPwd = ref(false)
const submitting = ref(false)
const formErr = ref('')

const pwdSheet = ref(false)
const oldPwd = ref('')
const newPwd = ref('')
const newPwd2 = ref('')
const pwdBusy = ref(false)

const pctLabel = computed(() => (isUnlimitedQuota.value ? '不限' : `${(cloudUsageRatio.value * 100).toFixed(1)}%`))

onMounted(() => {
  if (isLoggedIn.value) void refreshAuthProfile(true)
})

async function submit() {
  formErr.value = ''
  const u = username.value.trim()
  const p = password.value
  if (!u || !p) {
    formErr.value = '请填写账号和密码'
    return
  }
  if (mode.value === 'register') {
    if (!/^[A-Za-z0-9_.-]{3,32}$/.test(u)) {
      formErr.value = '账号需为 3–32 位字母、数字、点、下划线或短横线'
      return
    }
    if (p.length < 6) {
      formErr.value = '密码至少需要 6 位'
      return
    }
    if (p !== confirmPwd.value) {
      formErr.value = '两次输入的密码不一致'
      return
    }
  }

  submitting.value = true
  try {
    if (mode.value === 'login') {
      const user = await loginAccount(u, p)
      haptic('success')
      toast(`欢迎回来，${user.nickname}`)
    } else {
      await registerAccount(u, p, nickname.value.trim())
      haptic('success')
      toast('注册成功，已自动登录')
    }
    password.value = ''
    confirmPwd.value = ''
  } catch (err) {
    formErr.value = err instanceof CloudApiError ? err.message : '操作失败，请稍后重试'
  } finally {
    submitting.value = false
  }
}

async function doRefresh() {
  try {
    await refreshAuthProfile(false)
    toast('已同步最新账号与云端权限状态')
  } catch (err) {
    toast(err instanceof CloudApiError ? err.message : '刷新失败，请检查网络')
  }
}

async function doChangePwd() {
  if (!oldPwd.value || newPwd.value.length < 6) {
    toast('请输入原密码及至少 6 位新密码')
    return
  }
  if (newPwd.value !== newPwd2.value) {
    toast('两次输入的新密码不一致')
    return
  }
  pwdBusy.value = true
  try {
    await changeAccountPassword(oldPwd.value, newPwd.value)
    pwdSheet.value = false
    oldPwd.value = ''
    newPwd.value = ''
    newPwd2.value = ''
    haptic('success')
    toast('密码已修改')
  } catch (err) {
    toast(err instanceof CloudApiError ? err.message : '修改密码失败')
  } finally {
    pwdBusy.value = false
  }
}

async function doLogout() {
  const ok = await askConfirm({
    title: '退出当前账号？',
    message: '退出后不会删除本机已保存的日记，仍可继续离线记录。',
    confirmText: '退出登录',
    danger: true,
  })
  if (!ok) return
  await logoutAccount()
  toast('已退出账号')
}
</script>

<template>
  <div class="screen">
    <AppBar back title="账号与云端" />

    <div class="scroll">
      <!-- ==================== 未登录：登录 / 注册 ==================== -->
      <template v-if="!isLoggedIn">
        <section class="hero">
          <Mark :size="38" />
          <h1>拾光账号</h1>
          <p>离线优先，本机记录无需登录；登录后经管理员开通即可启用 1 GB 发布服务器云端保存。</p>
        </section>

        <section class="form-card">
          <div class="seg full-seg">
            <button :class="{ on: mode === 'login' }" @click="mode = 'login'; formErr = ''">登录</button>
            <button :class="{ on: mode === 'register' }" @click="mode = 'register'; formErr = ''">注册新账号</button>
          </div>

          <form class="form" @submit.prevent="submit">
            <label class="field">
              <span>账号</span>
              <input
                v-model="username"
                autocomplete="username"
                placeholder="3–32 位字母 / 数字 / 下划线"
                maxlength="32"
              />
            </label>

            <label v-if="mode === 'register'" class="field">
              <span>昵称（选填）</span>
              <input v-model="nickname" placeholder="显示名称" maxlength="24" />
            </label>

            <label class="field">
              <span>密码</span>
              <div class="pwd-row">
                <input
                  v-model="password"
                  :type="showPwd ? 'text' : 'password'"
                  :autocomplete="mode === 'login' ? 'current-password' : 'new-password'"
                  placeholder="至少 6 位密码"
                  maxlength="128"
                />
                <button type="button" class="eye press" @click="showPwd = !showPwd">
                  <Icon name="eye" :size="17" />
                </button>
              </div>
            </label>

            <label v-if="mode === 'register'" class="field">
              <span>确认密码</span>
              <input
                v-model="confirmPwd"
                :type="showPwd ? 'text' : 'password'"
                autocomplete="new-password"
                placeholder="再次输入密码"
                maxlength="128"
              />
            </label>

            <p v-if="formErr" class="err">{{ formErr }}</p>

            <button type="submit" class="btn-solid full press" :disabled="submitting">
              {{ submitting ? '请稍候…' : mode === 'login' ? '登录账号' : '创建账号并登录' }}
            </button>
          </form>
        </section>

        <p class="hint">
          新注册账号默认仅使用本机存储；如需开启 1 GB 云端备份权限，可联系超级管理员开通。
        </p>
      </template>

      <!-- ==================== 已登录：账号与权限信息 ==================== -->
      <template v-else>
        <section class="profile-card">
          <div class="av">{{ (authState.user?.nickname || authState.user?.username || '光').slice(0, 1).toUpperCase() }}</div>
          <div class="pf-info">
            <div class="pf-row">
              <b>{{ authState.user?.nickname }}</b>
              <span class="role-tag" :class="{ admin: isSuperAdmin }">
                {{ isSuperAdmin ? '超级管理员' : '普通用户' }}
              </span>
            </div>
            <p class="uname">@{{ authState.user?.username }}</p>
          </div>
          <button class="rf press" aria-label="刷新" :disabled="authState.loading" @click="doRefresh">
            <Icon name="refresh" :size="17" />
          </button>
        </section>

        <!-- 云端权限与 1 GB 空间卡 -->
        <section class="cloud-card">
          <div class="cc-hd">
            <span class="cc-ic" :class="{ on: isCloudEnabled }">
              <Icon :name="isCloudEnabled ? 'cloud' : 'lock'" :size="18" />
            </span>
            <div class="cc-tx">
              <b>{{ isCloudEnabled ? '云端保存已开通' : '云端保存未开通' }}</b>
              <span>
                {{
                  isCloudEnabled
                    ? `发布服务器独立空间 · 已备份 ${authState.user?.snapshot_count || 0} 份`
                    : '请联系超级管理员为您开通（每账号上限 1 GB）'
                }}
              </span>
            </div>
          </div>

          <template v-if="isCloudEnabled">
            <div class="qbar">
              <i :style="{ width: Math.min(100, cloudUsageRatio * 100) + '%' }" :class="{ high: cloudUsageRatio > 0.85 }" />
            </div>
            <div class="qmeta num">
              <span>已用 {{ formatBytes(authState.user?.used_bytes || 0) }}（{{ pctLabel }}）</span>
              <span>上限 {{ isUnlimitedQuota ? '不限' : formatBytes(authState.user?.quota_bytes ?? 1073741824) }}</span>
            </div>
            <button class="btn-solid full press" style="margin-top: 14px" @click="router.push('/backup')">
              前往云端备份与还原
            </button>
          </template>
        </section>

        <!-- 超级管理员专属管理入口 -->
        <section v-if="isSuperAdmin" class="admin-banner">
          <button class="admin-btn press" @click="router.push('/admin')">
            <span class="ab-ic"><Icon name="users" :size="20" /></span>
            <div class="ab-tx">
              <b>账号与云端权限控制台</b>
              <span>查看所有用户、一键开通或关闭云端保存权限、管理云端配额</span>
            </div>
            <Icon name="right" :size="15" />
          </button>
        </section>

        <!-- 账号操作 -->
        <section class="menu">
          <button class="mrow press" @click="router.push('/backup')">
            <Icon name="hardDrive" :size="18" />
            <span>本机备份与快照管理</span>
            <Icon name="right" :size="14" />
          </button>
          <button class="mrow press" @click="pwdSheet = true">
            <Icon name="key" :size="18" />
            <span>修改登录密码</span>
            <Icon name="right" :size="14" />
          </button>
          <button class="mrow press danger" @click="doLogout">
            <Icon name="logout" :size="18" />
            <span>退出当前账号</span>
            <Icon name="right" :size="14" />
          </button>
        </section>
      </template>

      <div style="height: 36px" />
    </div>

    <!-- 修改密码弹层 -->
    <Sheet :open="pwdSheet" title="修改密码" @close="pwdSheet = false">
      <form class="pwd-form" @submit.prevent="doChangePwd">
        <label class="field">
          <span>原密码</span>
          <input v-model="oldPwd" type="password" autocomplete="current-password" placeholder="输入当前密码" />
        </label>
        <label class="field">
          <span>新密码</span>
          <input v-model="newPwd" type="password" autocomplete="new-password" placeholder="至少 6 位新密码" />
        </label>
        <label class="field">
          <span>确认新密码</span>
          <input v-model="newPwd2" type="password" autocomplete="new-password" placeholder="再次输入新密码" />
        </label>
        <button type="submit" class="btn-solid full press" :disabled="pwdBusy">
          {{ pwdBusy ? '保存中…' : '确认修改' }}
        </button>
      </form>
    </Sheet>
  </div>
</template>

<style scoped>
.hero {
  padding: 20px 24px 16px;
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
}
.hero h1 {
  margin: 12px 0 6px;
  font-size: 20px;
  color: var(--ink);
}
.hero p {
  margin: 0;
  font-size: 12px;
  line-height: 1.75;
  color: var(--ink-3);
  max-width: 300px;
}

.form-card {
  margin: 8px 16px 0;
  padding: 16px;
  border-radius: var(--r-lg);
  background: var(--surface);
  box-shadow: var(--shadow-1);
}
.full-seg {
  width: 100%;
  display: grid;
  grid-template-columns: 1fr 1fr;
  margin-bottom: 16px;
}
.full-seg > button {
  height: 34px;
  font-size: 12.5px;
  font-weight: 500;
}
.form {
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
  height: 44px;
  padding: 0 13px;
  border-radius: var(--r-md);
  background: var(--surface-2);
  font-size: 13.5px;
  color: var(--ink);
}
.field input::placeholder {
  color: var(--ink-4);
}
.pwd-row {
  display: flex;
  align-items: center;
  border-radius: var(--r-md);
  background: var(--surface-2);
  padding-right: 6px;
}
.pwd-row input {
  flex: 1;
  background: transparent;
}
.eye {
  width: 34px;
  height: 34px;
  display: grid;
  place-items: center;
  color: var(--ink-3);
}
.err {
  margin: 0;
  font-size: 12px;
  color: var(--danger);
}
.full {
  width: 100%;
}
.hint {
  margin: 16px 24px 0;
  font-size: 11px;
  line-height: 1.8;
  color: var(--ink-4);
  text-align: center;
}

.profile-card {
  margin: 10px 16px 0;
  padding: 16px;
  border-radius: var(--r-lg);
  background: var(--surface);
  box-shadow: var(--shadow-1);
  display: flex;
  align-items: center;
  gap: 13px;
}
.av {
  width: 50px;
  height: 50px;
  border-radius: 16px;
  background: var(--accent-wash);
  color: var(--accent);
  font-size: 20px;
  font-weight: 600;
  display: grid;
  place-items: center;
  flex: none;
}
.pf-info {
  flex: 1;
  min-width: 0;
}
.pf-row {
  display: flex;
  align-items: center;
  gap: 7px;
  flex-wrap: wrap;
}
.pf-row b {
  font-size: 16px;
  color: var(--ink);
}
.role-tag {
  font-size: 10px;
  padding: 2px 8px;
  border-radius: var(--r-pill);
  background: var(--surface-2);
  color: var(--ink-3);
  font-weight: 500;
}
.role-tag.admin {
  background: var(--accent-wash);
  color: var(--accent);
  font-weight: 600;
}
.uname {
  margin: 3px 0 0;
  font-size: 12px;
  color: var(--ink-3);
}
.rf {
  width: 34px;
  height: 34px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  color: var(--ink-3);
  background: var(--surface-2);
}

.cloud-card {
  margin: 14px 16px 0;
  padding: 16px;
  border-radius: var(--r-lg);
  background: var(--surface);
  box-shadow: var(--shadow-1);
}
.cc-hd {
  display: flex;
  align-items: center;
  gap: 11px;
}
.cc-ic {
  width: 38px;
  height: 38px;
  border-radius: 12px;
  background: var(--surface-2);
  color: var(--ink-3);
  display: grid;
  place-items: center;
  flex: none;
}
.cc-ic.on {
  background: var(--jade-soft);
  color: var(--jade);
}
.cc-tx {
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.cc-tx b {
  font-size: 13.5px;
  color: var(--ink);
}
.cc-tx span {
  font-size: 11px;
  color: var(--ink-3);
  line-height: 1.5;
}
.qbar {
  margin-top: 14px;
  height: 7px;
  border-radius: 4px;
  background: var(--surface-2);
  overflow: hidden;
}
.qbar i {
  display: block;
  height: 100%;
  background: var(--jade);
  transition: width 0.35s var(--ease-out);
}
.qbar i.high {
  background: var(--danger);
}
.qmeta {
  display: flex;
  justify-content: space-between;
  margin-top: 7px;
  font-size: 10.5px;
  color: var(--ink-3);
}

.admin-banner {
  margin: 14px 16px 0;
}
.admin-btn {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 15px 14px;
  border-radius: var(--r-lg);
  background: var(--accent-wash);
  box-shadow: inset 0 0 0 1px rgba(187, 115, 38, 0.22);
  text-align: left;
  color: var(--accent);
}
.ab-ic {
  width: 38px;
  height: 38px;
  border-radius: 12px;
  background: var(--surface);
  display: grid;
  place-items: center;
  flex: none;
}
.ab-tx {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.ab-tx b {
  font-size: 13.5px;
  color: var(--ink);
}
.ab-tx span {
  font-size: 11px;
  color: var(--ink-3);
  line-height: 1.45;
}

.menu {
  margin: 16px 16px 0;
  padding: 4px 14px;
  border-radius: var(--r-lg);
  background: var(--surface);
  box-shadow: var(--shadow-1);
}
.mrow {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 11px;
  padding: 14px 2px;
  border-bottom: 1px solid var(--line-soft);
  font-size: 13px;
  color: var(--ink);
  text-align: left;
}
.mrow:last-child {
  border-bottom: 0;
}
.mrow span {
  flex: 1;
}
.mrow > svg:last-child {
  color: var(--ink-4);
}
.mrow.danger {
  color: var(--danger);
}
.mrow.danger > svg {
  color: var(--danger);
}

.pwd-form {
  padding: 4px 20px 20px;
  display: flex;
  flex-direction: column;
  gap: 13px;
}
</style>
