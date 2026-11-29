<script setup lang="ts">
import { computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import AppBar from '@/components/AppBar.vue'
import { LEGAL_DOCS, LEGAL_LIST, type DocId } from '@/lib/legal'
import { BRAND } from '@/lib/brand'

const route = useRoute()
const router = useRouter()

const docId = computed<DocId>(() => {
  const id = String(route.params.doc) as DocId
  return LEGAL_DOCS[id] ? id : 'privacy'
})
const doc = computed(() => LEGAL_DOCS[docId.value])
</script>

<template>
  <div class="screen">
    <AppBar back :title="doc.title" />

    <div class="tabs">
      <button
        v-for="d in LEGAL_LIST"
        :key="d.id"
        class="tab press"
        :class="{ on: docId === d.id }"
        @click="router.replace('/legal/' + d.id)"
      >
        {{ d.title }}
      </button>
    </div>

    <div class="scroll">
      <article class="doc">
        <p class="up">更新日期：{{ doc.updated }} · 适用于 {{ BRAND.name }} v{{ BRAND.version }}</p>
        <h1 class="ti">{{ doc.title }}</h1>
        <p class="intro">{{ doc.intro }}</p>

        <section v-for="(s, i) in doc.sections" :key="i" class="sec">
          <h2>{{ s.h }}</h2>
          <p v-for="(p, j) in s.p" :key="j">{{ p }}</p>
        </section>

        <footer class="foot">
          <p>{{ BRAND.copyright }}</p>
          <p v-if="BRAND.beian">备案号：{{ BRAND.beian }}</p>
          <p>联系邮箱：{{ BRAND.email }}</p>
        </footer>
      </article>
      <div style="height: 30px" />
    </div>
  </div>
</template>

<style scoped>
.tabs {
  display: flex;
  gap: 6px;
  overflow-x: auto;
  padding: 4px 16px 10px;
  scrollbar-width: none;
}
.tabs::-webkit-scrollbar {
  display: none;
}
.tab {
  flex: none;
  height: 30px;
  padding: 0 13px;
  border-radius: var(--r-pill);
  font-size: 12px;
  color: var(--ink-2);
  background: var(--surface);
  box-shadow: inset 0 0 0 1px var(--line-soft);
}
.tab.on {
  background: var(--ink);
  color: var(--bg);
  box-shadow: none;
}

.doc {
  padding: 6px 22px 0;
}
.up {
  margin: 0 0 12px;
  font-size: 10px;
  color: var(--ink-4);
  letter-spacing: 0.03em;
}
.ti {
  margin: 0 0 14px;
  font-size: 25px;
  font-weight: 600;
  letter-spacing: -0.01em;
  color: var(--ink);
}
.intro {
  margin: 0 0 26px;
  font-size: 13px;
  line-height: 1.95;
  color: var(--ink-2);
}
.sec {
  margin-bottom: 24px;
}
.sec h2 {
  margin: 0 0 9px;
  font-size: 14px;
  font-weight: 600;
  color: var(--ink);
}
.sec p {
  margin: 0 0 9px;
  font-size: 12.5px;
  line-height: 2;
  color: var(--ink-2);
  word-break: break-word;
}
.foot {
  margin-top: 30px;
  padding-top: 16px;
  border-top: 1px solid var(--line-soft);
}
.foot p {
  margin: 0 0 6px;
  font-size: 10px;
  color: var(--ink-4);
  letter-spacing: 0.04em;
}
</style>
