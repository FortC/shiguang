<script setup lang="ts">
import { onMounted } from 'vue'
import { useRouter } from 'vue-router'
import AppBar from '@/components/AppBar.vue'
import Icon from '@/components/Icon.vue'
import Mark from '@/components/Mark.vue'
import { BRAND } from '@/lib/brand'
import { CLOUD_ENABLED } from '@/lib/features'
import { checkForUpdate, ensureCohort, UPDATE_SUPPORTED, updateState } from '@/lib/updater'
import { toast } from '@/lib/toast'

const router = useRouter()

onMounted(() => {
  void ensureCohort()
})

async function doCheck() {
  const res = await checkForUpdate({ silent: false })
  if (!res) {
    toast(updateState.error || '暂时无法连接更新服务器')
    return
  }
  if (res.status === 'available') {
    toast(`发现新版本 v${res.latestVersion}，前往设置页更新`)
    router.push('/settings')
  } else if (res.status === 'rolling') {
    toast(`新版本 v${res.latestVersion} 正在 ${res.rolloutPercent}% 灰度放量中`)
  } else {
    toast(`当前 v${BRAND.version} 已是最新版本`)
  }
}

function openLink(url: string) {
  window.open(url, '_blank', 'noopener,noreferrer')
}
</script>

<template>
  <div class="screen">
    <AppBar back title="关于与联系作者" />

    <div class="scroll">
      <section class="hero">
        <Mark :size="54" />
        <h1>{{ BRAND.name }}</h1>
        <p class="slogan">{{ BRAND.slogan }}</p>
        <span class="ver num">v{{ BRAND.version }} · Build {{ BRAND.build }}</span>
      </section>

      <section class="card">
        <p class="intro">
          离线优先的开源照片日记：一天一页照片与随笔，每天的主题色由当天封面照片决定。支持本地快照备份还原、灰度增量更新{{
            CLOUD_ENABLED ? '，以及可选开通的 1 GB 云端保存' : ''
          }}。
        </p>

        <div class="grid">
          <span>作者</span><b>{{ BRAND.author }}</b>
          <span>邮箱</span>
          <a :href="`mailto:${BRAND.email}`">{{ BRAND.email }}</a>
          <span>QQ</span>
          <b class="num">{{ BRAND.qq }}</b>
          <span>个人主页</span>
          <button class="lnk press" @click="openLink(BRAND.homepage)">
            {{ BRAND.homepage }} <Icon name="external" :size="12" />
          </button>
          <span>GitHub</span>
          <button class="lnk press" @click="openLink(BRAND.github)">
            {{ BRAND.github.replace('https://', '') }} <Icon name="external" :size="12" />
          </button>
          <span>Gitee</span>
          <button class="lnk press" @click="openLink(BRAND.gitee)">
            {{ BRAND.gitee.replace('https://', '') }} <Icon name="external" :size="12" />
          </button>
          <span>问题反馈</span>
          <button class="lnk press" @click="openLink(`${BRAND.github}/issues`)">
            提交 Issue / 功能建议 <Icon name="external" :size="12" />
          </button>
          <span>开源许可</span><b>{{ BRAND.license }} License</b>
          <span>应用包名</span><b class="num">{{ BRAND.packageId }}</b>
        </div>
      </section>

      <section class="menu">
        <button v-if="UPDATE_SUPPORTED" class="mrow press" :disabled="updateState.checking" @click="doCheck">
          <Icon name="refresh" :size="18" />
          <span>{{ updateState.checking ? '正在检查灰度更新…' : '检查软件更新' }}</span>
          <span class="ms num">分组 #{{ updateState.cohort >= 0 ? updateState.cohort : '--' }}</span>
          <Icon name="right" :size="14" />
        </button>
        <button class="mrow press" @click="router.push('/legal/privacy')">
          <Icon name="shield" :size="18" />
          <span>隐私政策与用户协议</span>
          <Icon name="right" :size="14" />
        </button>
        <button class="mrow press" @click="router.push('/legal/license')">
          <Icon name="info" :size="18" />
          <span>开源许可与字体声明</span>
          <Icon name="right" :size="14" />
        </button>
      </section>

      <p class="copy">{{ BRAND.copyright }}</p>
      <div style="height: 36px" />
    </div>
  </div>
</template>

<style scoped>
.hero {
  padding: 26px 24px 18px;
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
}
.hero h1 {
  margin: 14px 0 4px;
  font-size: 22px;
  color: var(--ink);
  letter-spacing: 0.06em;
}
.slogan {
  margin: 0;
  font-size: 12.5px;
  color: var(--ink-3);
}
.ver {
  margin-top: 10px;
  font-size: 11px;
  padding: 3px 11px;
  border-radius: var(--r-pill);
  background: var(--accent-wash);
  color: var(--accent);
  font-weight: 600;
}

.card {
  margin: 6px 16px 0;
  padding: 16px;
  border-radius: var(--r-lg);
  background: var(--surface);
  box-shadow: var(--shadow-1);
}
.intro {
  margin: 0 0 16px;
  font-size: 12.5px;
  line-height: 1.85;
  color: var(--ink-2);
}
.grid {
  display: grid;
  grid-template-columns: 64px 1fr;
  gap: 10px 10px;
  align-items: center;
  padding-top: 14px;
  border-top: 1px solid var(--line-soft);
}
.grid span {
  font-size: 11px;
  color: var(--ink-4);
}
.grid b,
.grid a {
  font-size: 12px;
  font-weight: 500;
  color: var(--ink);
  text-decoration: none;
  word-break: break-all;
}
.grid a {
  color: var(--accent);
}
.lnk {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 12px;
  color: var(--accent);
  text-align: left;
  word-break: break-all;
}

.menu {
  margin: 14px 16px 0;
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
.mrow > span:first-of-type {
  flex: 1;
}
.ms {
  font-size: 11px;
  color: var(--ink-4);
}
.mrow > svg:last-child {
  color: var(--ink-4);
}
.copy {
  text-align: center;
  font-size: 10.5px;
  color: var(--ink-4);
  margin: 24px 0 0;
  letter-spacing: 0.06em;
}
</style>
