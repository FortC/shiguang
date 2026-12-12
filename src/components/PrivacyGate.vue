<script setup lang="ts">
import { ref } from 'vue'
import { LEGAL_DOCS, type DocId } from '@/lib/legal'
import { BRAND, DOC_VERSION } from '@/lib/brand'
import { CLOUD_ENABLED } from '@/lib/features'
import Mark from './Mark.vue'
import Icon from './Icon.vue'
import { haptic, isNative } from '@/lib/native'
import { harmonyExit, isHarmony } from '@/lib/harmony'
import { toast } from '@/lib/toast'

const emit = defineEmits<{ (e: 'accept'): void }>()

const refused = ref(false)
const doc = ref<DocId | null>(null)
const current = () => (doc.value ? LEGAL_DOCS[doc.value] : null)

function accept() {
  haptic('success')
  emit('accept')
}

async function quit() {
  if (isHarmony) {
    harmonyExit()
  } else if (isNative) {
    const { App } = await import('@capacitor/app')
    App.exitApp()
  } else {
    toast('浏览器里无法退出，关闭标签页即可')
  }
}
</script>

<template>
  <div class="gate">
    <!-- 协议正文 -->
    <transition name="doc">
      <div v-if="doc" class="doc-wrap">
        <header class="doc-hd">
          <button class="ibtn press" @click="doc = null"><Icon name="left" :size="20" /></button>
          <span class="doc-ti">{{ current()?.title }}</span>
          <i style="width: 36px" />
        </header>
        <div class="doc-body">
          <p class="doc-up">更新日期：{{ current()?.updated }}</p>
          <p class="doc-intro">{{ current()?.intro }}</p>
          <section v-for="(s, i) in current()?.sections || []" :key="i" class="doc-sec">
            <h3>{{ s.h }}</h3>
            <p v-for="(p, j) in s.p" :key="j">{{ p }}</p>
          </section>
          <p class="doc-foot">{{ BRAND.copyright }} · 版本 {{ BRAND.version }}</p>
        </div>
      </div>
    </transition>

    <!-- 未同意 -->
    <div v-if="refused" class="panel center">
      <Mark :size="52" />
      <h1 class="h1">需要你的同意</h1>
      <p class="lead">
        「{{ BRAND.name }}」坚持本机离线优先、无广告无追踪，但按照相关法规，
        仍需在你阅读并同意《隐私政策》和《用户协议》后才能开始使用。
      </p>
      <div class="refused-acts">
        <button class="btn-solid press full" @click="refused = false">重新阅读协议</button>
        <button class="btn-ghost press full" @click="quit">退出应用</button>
      </div>
    </div>

    <!-- 首次进入 -->
    <div v-else class="panel">
      <div class="brand-row">
        <Mark :size="34" />
        <span class="brand-name">{{ BRAND.name }}</span>
      </div>

      <h1 class="h1">{{ BRAND.slogan }}</h1>
      <p class="lead">在开始之前，有一件事想先说清楚。</p>

      <ul class="promises">
        <li>
          <span class="pi"><Icon name="lock" :size="19" /></span>
          <div>
            <b>本机优先</b>
            <i>照片和文字默认保存在这台设备的本地存储，不登录账号也能完整离线使用，支持本地快照备份还原。</i>
          </div>
        </li>
        <li v-if="CLOUD_ENABLED">
          <span class="pi"><Icon name="cloud" :size="19" /></span>
          <div>
            <b>云端保存可选</b>
            <i>仅当你主动登录并经管理员开通云端保存后，才会通过 HTTPS 将备份同步至个人发布服务器（单账号上限 1 GB）。</i>
          </div>
        </li>
        <li>
          <span class="pi"><Icon name="shield" :size="19" /></span>
          <div>
            <b>无广告、无追踪</b>
            <i>{{
              CLOUD_ENABLED
                ? '不接入任何第三方广告、统计或推送 SDK；灰度更新检查仅使用随机匿名分组号，不上传设备标识。'
                : '不接入任何第三方广告、统计或推送 SDK；应用自身不发起任何网络请求。'
            }}</i>
          </div>
        </li>
      </ul>

      <p class="agree-line">
        开始使用前，请阅读并同意
        <button class="lnk" @click="doc = 'privacy'">《隐私政策》</button>
        <button class="lnk" @click="doc = 'terms'">《用户协议》</button>
        <button class="lnk" @click="doc = 'permission'">《权限说明》</button>
      </p>

      <div class="acts">
        <button class="btn-solid press full" @click="accept">同意并开始</button>
        <button class="btn-ghost press full" @click="refused = true">暂不同意</button>
      </div>

      <p class="ver">版本 {{ BRAND.version }} · 协议版本 {{ DOC_VERSION }}</p>
    </div>
  </div>
</template>

<style scoped>
.gate {
  position: absolute;
  inset: 0;
  z-index: 300;
  background: var(--bg);
  display: flex;
  flex-direction: column;
  overflow: hidden;
  padding-top: var(--safe-t);
  padding-bottom: var(--safe-b);
}
.panel {
  flex: 1;
  display: flex;
  flex-direction: column;
  padding: 24px 24px calc(16px + var(--safe-b));
  overflow-y: auto;
  scrollbar-width: none;
}
.panel::-webkit-scrollbar {
  display: none;
}
.panel.center {
  justify-content: center;
  align-items: flex-start;
  gap: 6px;
}
.brand-row {
  display: flex;
  align-items: center;
  gap: 10px;
  margin: 14px 0 40px;
}
.brand-name {
  font-size: 15px;
  font-weight: 600;
  letter-spacing: 0.18em;
  color: var(--ink);
}
.h1 {
  margin: 0;
  font-size: 27px;
  line-height: 1.34;
  font-weight: 600;
  letter-spacing: -0.01em;
  color: var(--ink);
}
.lead {
  margin: 12px 0 0;
  font-size: 13.5px;
  line-height: 1.85;
  color: var(--ink-2);
}
.promises {
  margin: 30px 0 8px;
  display: flex;
  flex-direction: column;
  gap: 18px;
}
.promises li {
  display: flex;
  gap: 13px;
  align-items: flex-start;
}
.pi {
  width: 36px;
  height: 36px;
  flex: none;
  border-radius: 11px;
  display: grid;
  place-items: center;
  background: var(--accent-wash);
  color: var(--accent);
}
.promises b {
  display: block;
  font-size: 13.5px;
  font-weight: 600;
  color: var(--ink);
  margin-bottom: 3px;
}
.promises i {
  display: block;
  font-style: normal;
  font-size: 12px;
  line-height: 1.7;
  color: var(--ink-3);
}
.agree-line {
  margin: 26px 0 0;
  font-size: 11.5px;
  line-height: 2;
  color: var(--ink-3);
}
.lnk {
  color: var(--accent);
  font-size: 11.5px;
  text-decoration: underline;
  text-underline-offset: 2px;
  text-decoration-thickness: 0.5px;
}
.acts {
  margin-top: auto;
  padding-top: 24px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.full {
  width: 100%;
}
.refused-acts {
  width: 100%;
  margin-top: 28px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.ver {
  margin: 14px 0 0;
  text-align: center;
  font-size: 10px;
  letter-spacing: 0.1em;
  color: var(--ink-4);
}

/* 协议阅读层 */
.doc-wrap {
  position: absolute;
  inset: 0;
  z-index: 2;
  background: var(--bg);
  display: flex;
  flex-direction: column;
  padding-top: var(--safe-t);
}
.doc-hd {
  flex: none;
  display: flex;
  align-items: center;
  justify-content: space-between;
  height: 50px;
  padding: 0 10px;
}
.doc-ti {
  font-size: 14.5px;
  font-weight: 600;
  color: var(--ink);
}
.ibtn {
  width: 36px;
  height: 36px;
  display: grid;
  place-items: center;
  border-radius: 50%;
  color: var(--ink);
}
.doc-body {
  flex: 1;
  overflow-y: auto;
  padding: 6px 22px calc(30px + var(--safe-b));
  scrollbar-width: none;
}
.doc-body::-webkit-scrollbar {
  display: none;
}
.doc-up {
  margin: 0 0 14px;
  font-size: 10.5px;
  color: var(--ink-4);
  letter-spacing: 0.04em;
}
.doc-intro {
  margin: 0 0 22px;
  font-size: 13px;
  line-height: 1.9;
  color: var(--ink-2);
}
.doc-sec {
  margin-bottom: 22px;
}
.doc-sec h3 {
  margin: 0 0 8px;
  font-size: 13.5px;
  font-weight: 600;
  color: var(--ink);
}
.doc-sec p {
  margin: 0 0 8px;
  font-size: 12.5px;
  line-height: 1.95;
  color: var(--ink-2);
  word-break: break-word;
}
.doc-foot {
  margin: 30px 0 0;
  text-align: center;
  font-size: 10px;
  color: var(--ink-4);
  letter-spacing: 0.1em;
}
.doc-enter-active,
.doc-leave-active {
  transition: transform var(--dur-2) var(--ease-out), opacity var(--dur-2) ease;
}
.doc-enter-from,
.doc-leave-to {
  transform: translateX(24px);
  opacity: 0;
}
</style>
