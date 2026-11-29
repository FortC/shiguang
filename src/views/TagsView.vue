<script setup lang="ts">
import { computed } from 'vue'
import { useRouter } from 'vue-router'
import AppBar from '@/components/AppBar.vue'
import Icon from '@/components/Icon.vue'
import { allTags, state } from '@/stores/app'
import { askConfirm } from '@/lib/dialog'
import { toast } from '@/lib/toast'

const router = useRouter()

const max = computed(() => Math.max(1, ...allTags.value.map((t) => t.count)))

async function removeTag(name: string) {
  const ok = await askConfirm({
    title: '删除这个标签？',
    message: `「${name}」会从所有记录上摘掉，记录本身和照片都还在。`,
    confirmText: '删除标签',
    danger: true,
  })
  if (!ok) return
  for (const r of state.records) {
    const i = r.tags.indexOf(name)
    if (i >= 0) r.tags.splice(i, 1)
  }
  toast('标签已删除')
}
</script>

<template>
  <div class="screen">
    <AppBar back title="我的标签" />

    <div class="scroll">
      <div class="lead">
        <h1 class="h serif">按主题<br />重新看一遍</h1>
        <p class="p">标签会把散落在不同月份的日子串起来。</p>
      </div>

      <div v-if="!allTags.length" class="none serif">还没有标签，去记录里添加一个吧</div>

      <div class="list">
        <div v-for="t in allTags" :key="t.name" class="item">
          <button class="ib press" @click="router.push('/gallery?tag=' + encodeURIComponent(t.name))">
            <span class="tag serif">#{{ t.name }}</span>
            <span class="cnt num">{{ t.count }}</span>
          </button>
          <div class="bar">
            <i :style="{ width: (t.count / max) * 100 + '%' }" />
          </div>
          <button class="del press" @click="removeTag(t.name)"><Icon name="close" :size="13" /></button>
        </div>
      </div>

      <div style="height: 30px" />
    </div>
  </div>
</template>

<style scoped>
.lead {
  padding: 10px 24px 24px;
}
.h {
  margin: 0;
  font-size: 26px;
  line-height: 1.45;
  font-weight: 400;
  letter-spacing: 0.06em;
  color: var(--ink);
}
.p {
  margin: 12px 0 0;
  font-size: 11.5px;
  color: var(--ink-3);
  letter-spacing: 0.04em;
}
.none {
  text-align: center;
  font-size: 12px;
  color: var(--ink-3);
  padding: 50px 20px;
  letter-spacing: 0.1em;
}
.list {
  padding: 0 24px;
}
.item {
  position: relative;
  padding: 14px 0 12px;
  border-bottom: 1px solid var(--line-soft);
}
.ib {
  display: flex;
  align-items: baseline;
  gap: 9px;
  width: 100%;
  text-align: left;
}
.tag {
  font-size: 15px;
  color: var(--ink);
  letter-spacing: 0.04em;
}
.cnt {
  font-size: 11px;
  color: var(--ink-3);
}
.bar {
  margin-top: 9px;
  height: 2px;
  background: var(--line-soft);
  border-radius: 2px;
  overflow: hidden;
  width: calc(100% - 34px);
}
.bar i {
  display: block;
  height: 100%;
  background: var(--gold);
  border-radius: 2px;
}
.del {
  position: absolute;
  right: -4px;
  top: 50%;
  transform: translateY(-50%);
  width: 26px;
  height: 26px;
  display: grid;
  place-items: center;
  color: var(--ink-4);
}
</style>
