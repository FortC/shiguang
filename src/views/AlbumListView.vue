<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import AppBar from '@/components/AppBar.vue'
import Icon from '@/components/Icon.vue'
import Sheet from '@/components/Sheet.vue'
import { state } from '@/stores/app'
import Mark from '@/components/Mark.vue'

const router = useRouter()

const years = computed(() => {
  const m = new Map<string, { year: string; days: number; photos: number; cover: string; months: Set<string> }>()
  for (const r of state.records) {
    const y = r.date.slice(0, 4)
    if (!m.has(y)) m.set(y, { year: y, days: 0, photos: 0, cover: '', months: new Set() })
    const e = m.get(y)!
    e.days++
    e.photos += r.photos.length
    e.months.add(r.date.slice(0, 7))
    if (!e.cover && r.photos[0]) e.cover = r.photos[0]
  }
  return [...m.values()].sort((a, b) => b.year.localeCompare(a.year))
})

const openMenu = ref(false)

function addBook() {
  openMenu.value = true
}

const addTargets = computed(() => years.value.map((y) => y.year))
</script>

<template>
  <div class="screen">
    <AppBar back transparent>
      <template #left>
        <div class="brand"><Mark :size="20" /><span>年册</span></div>
      </template>
      <template #right>
        <button class="ib press" aria-label="选择年份" @click="addBook"><Icon name="plus" :size="20" /></button>
      </template>
    </AppBar>

    <div class="scroll">
      <div class="lead">
        <h1 class="h">把日子<br />装订成册</h1>
        <p class="p">
          每一条记录都会自动排进年册，<br />
          翻页的时候，一整年就回来了。
        </p>
      </div>

      <div class="books">
        <button
          v-for="y in years"
          :key="y.year"
          class="book press"
          @click="router.push('/album/' + y.year)"
        >
          <div class="cover">
            <div class="cbar" />
            <img v-if="y.cover" :src="y.cover" alt="" />
            <div v-else class="cph" />
            <div class="ctitle">
              <span class="cy num">{{ y.year }}</span>
              <span class="cn">年册</span>
            </div>
            <div class="cspine" />
          </div>
          <div class="binfo">
            <div class="bl">
              <p class="bt">{{ y.year }} 年 · 年册</p>
              <p class="bd">{{ y.days }} 天记录 · {{ y.photos }} 张照片 · {{ y.months.size }} 个月</p>
            </div>
            <Icon name="right" :size="15" />
          </div>
        </button>

        <div v-if="!years.length" class="none">
          还没有记录，先去「今天」写下第一天吧
        </div>
      </div>

      <div class="foot-note">
        <p>年册会随记录自动增页，<br />不需要手动整理。</p>
      </div>
      <div style="height: 30px" />
    </div>

    <Sheet :open="openMenu" title="选择年册" @close="openMenu = false">
      <div class="sheet-body">
        <p v-if="!addTargets.length" class="none">还没有记录，先去「今天」写下第一条吧</p>
        <button
          v-for="y in addTargets"
          :key="y"
          class="sb-row press"
          @click="openMenu = false; router.push('/album/' + y)"
        >
          <span>{{ y }} 年年册</span>
          <Icon name="right" :size="14" />
        </button>
      </div>
    </Sheet>
  </div>
</template>

<style scoped>
.brand {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding-left: 4px;
  font-size: 13.5px;
  letter-spacing: 0.16em;
  color: var(--ink);
}
.ib {
  width: 34px;
  height: 34px;
  display: grid;
  place-items: center;
  color: var(--ink-2);
}

.lead {
  padding: 8px 24px 26px;
}
.h {
  margin: 0;
  font-size: 30px;
  line-height: 1.42;
  font-weight: 500;
  letter-spacing: 0.02em;
  color: var(--ink);
}
.p {
  margin: 14px 0 0;
  font-size: 12.5px;
  line-height: 2;
  color: var(--ink-3);
  letter-spacing: 0.01em;
}

.books {
  padding: 0 24px;
  display: flex;
  flex-direction: column;
  gap: 26px;
}
.book {
  text-align: left;
  width: 100%;
}
.cover {
  position: relative;
  border-radius: 6px 14px 14px 6px;
  overflow: hidden;
  background: linear-gradient(155deg, var(--surface-2), var(--surface-3));
  box-shadow:
    0 22px 44px -24px rgba(16, 18, 22, 0.4),
    inset 0 1px 0 rgba(255, 255, 255, 0.24);
  aspect-ratio: 3 / 4;
  display: grid;
  place-items: center;
  padding: 26px;
}
.cover img {
  width: 74%;
  aspect-ratio: 3 / 4;
  object-fit: cover;
  border-radius: 2px;
  box-shadow: 0 10px 26px -10px rgba(16, 18, 22, 0.5);
  position: relative;
  z-index: 2;
}
.cph {
  width: 74%;
  aspect-ratio: 3 / 4;
  border: 1px dashed var(--line);
  border-radius: 2px;
  position: relative;
  z-index: 2;
}
/* 书脊：一条压暗的竖带 + 一条 1px 折线 */
.cbar {
  position: absolute;
  left: 0;
  top: 0;
  bottom: 0;
  width: 16px;
  background: linear-gradient(90deg, rgba(16, 18, 22, 0.16), rgba(16, 18, 22, 0));
  z-index: 3;
}
.cspine {
  position: absolute;
  left: 16px;
  top: 0;
  bottom: 0;
  width: 1px;
  background: rgba(16, 18, 22, 0.1);
  z-index: 3;
}
.ctitle {
  position: absolute;
  left: 34px;
  bottom: 22px;
  z-index: 4;
  display: flex;
  align-items: baseline;
  gap: 8px;
  color: var(--ink);
}
.cy {
  font-size: 22px;
  letter-spacing: 0.02em;
  font-variant-numeric: tabular-nums;
}
.cn {
  font-size: 10.5px;
  letter-spacing: 0.28em;
  color: var(--accent);
}

.binfo {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 13px 2px 0;
}
.bt {
  margin: 0;
  font-size: 13.5px;
  letter-spacing: 0.06em;
  color: var(--ink);
}
.bd {
  margin: 5px 0 0;
  font-size: 11px;
  color: var(--ink-3);
  letter-spacing: 0.02em;
}
.binfo > svg {
  color: var(--ink-4);
}

.none {
  text-align: center;
  font-size: 12.5px;
  color: var(--ink-3);
  padding: 50px 0;
  letter-spacing: 0.02em;
}

.foot-note {
  padding: 46px 24px 0;
  text-align: center;
  font-size: 11px;
  line-height: 2.1;
  color: var(--ink-4);
  letter-spacing: 0.04em;
}

.sheet-body {
  padding: 6px 20px 20px;
}
.sb-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  width: 100%;
  padding: 14px 4px;
  border-bottom: 1px solid var(--line-soft);
  font-size: 13px;
  letter-spacing: 0.08em;
  color: var(--ink);
}
</style>
