<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import AppBar from '@/components/AppBar.vue'
import Icon from '@/components/Icon.vue'
import Glyph from '@/components/Glyph.vue'
import { allTags, byDate, recordsDesc, searchRecords, state } from '@/stores/app'
import { fromKey } from '@/lib/date'
import { MOODS } from '@/lib/meta'

const route = useRoute()
const router = useRouter()

const q = ref('')
const filter = ref<'all' | 'star' | 'photo'>('all')
const tag = ref(String(route.query.tag || ''))
const mood = ref('')

const results = computed(() =>
  searchRecords({
    q: q.value,
    tag: tag.value,
    mood: mood.value,
    starred: filter.value === 'star',
    withPhoto: filter.value === 'photo',
  }),
)

const hasQuery = computed(() => !!(q.value.trim() || tag.value || mood.value || filter.value !== 'all'))

const hotTags = computed(() => allTags.value.slice(0, 10))

function reset() {
  q.value = ''
  tag.value = ''
  mood.value = ''
  filter.value = 'all'
  router.replace({ query: {} })
}
</script>

<template>
  <div class="screen">
    <AppBar back title="搜索">
      <template #right>
        <button v-if="hasQuery" class="txt press" @click="reset">清空</button>
      </template>
    </AppBar>

    <div class="searchbar">
      <Icon name="search" :size="17" class="sb-ic" />
      <input v-model="q" class="sb-in" placeholder="搜索文字、地点、标签或日期" enterkeyhint="search" />
      <button v-if="q" class="sb-x press" @click="q = ''"><Icon name="close" :size="12" :stroke="2.4" /></button>
    </div>

    <div class="filters">
      <button class="f press" :class="{ on: filter === 'all' }" @click="filter = 'all'">全部</button>
      <button class="f press" :class="{ on: filter === 'star' }" @click="filter = 'star'">收藏</button>
      <button class="f press" :class="{ on: filter === 'photo' }" @click="filter = 'photo'">有照片</button>
    </div>

    <div class="scroll">
      <!-- 未输入时给快捷入口 -->
      <template v-if="!hasQuery">
        <section class="block">
          <h2 class="bh">按心情</h2>
          <div class="moods">
            <button
              v-for="m in MOODS"
              :key="m.key"
              class="mood press"
              :class="{ on: mood === m.key }"
              @click="mood = mood === m.key ? '' : m.key"
            >
              <Glyph kind="mood" :name="m.key" :size="19" />
              <span>{{ m.label }}</span>
            </button>
          </div>
        </section>

        <section v-if="hotTags.length" class="block">
          <h2 class="bh">按标签</h2>
          <div class="tags">
            <button
              v-for="t in hotTags"
              :key="t.name"
              class="tg press"
              :class="{ on: tag === t.name }"
              @click="tag = tag === t.name ? '' : t.name"
            >
              #{{ t.name }} <i>{{ t.count }}</i>
            </button>
          </div>
        </section>

        <p class="hint">共 {{ recordsDesc.length }} 天记录 · {{ state.records.length }} 条内容</p>
      </template>

      <!-- 结果 -->
      <template v-else>
        <p class="count">找到 <b class="num">{{ results.length }}</b> 天</p>

        <div v-if="!results.length" class="empty">
          <Icon name="search" :size="26" />
          <p>没有匹配的记录</p>
          <button class="btn-ghost press" @click="reset">清空条件</button>
        </div>

        <ul class="list">
          <li v-for="r in results" :key="r.id">
            <button class="rr press" @click="router.push('/day/' + r.date)">
              <img v-if="r.photos[0]" :src="r.photos[0]" alt="" class="rr-img" loading="lazy" />
              <div v-else class="rr-noimg"><Icon name="edit" :size="15" /></div>
              <div class="rr-body">
                <p class="rr-date num">
                  {{ fromKey(r.date).getFullYear() }}.{{ String(fromKey(r.date).getMonth() + 1).padStart(2, '0') }}.{{ String(fromKey(r.date).getDate()).padStart(2, '0') }}
                  <span v-if="r.starred" class="st">收藏</span>
                </p>
                <p class="rr-text">{{ (r.text || '只留下了照片').replace(/\n+/g, ' ') }}</p>
                <div class="rr-meta">
                  <span v-if="r.tags.length">{{ r.tags.map((t) => '#' + t).join(' ') }}</span>
                  <span v-else-if="r.location">{{ r.location }}</span>
                </div>
              </div>
            </button>
          </li>
        </ul>
      </template>

      <div style="height: 30px" />
    </div>
  </div>
</template>

<style scoped>
.txt {
  padding: 0 12px;
  height: 34px;
  font-size: 12.5px;
  color: var(--accent);
  font-weight: 600;
}

.searchbar {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 6px 16px 0;
  padding: 0 12px;
  height: 44px;
  border-radius: var(--r-md);
  background: var(--surface-2);
}
.sb-ic {
  color: var(--ink-3);
  flex: none;
}
.sb-in {
  flex: 1;
  height: 100%;
  font-size: 13.5px;
  color: var(--ink);
}
.sb-in::placeholder {
  color: var(--ink-4);
}
.sb-x {
  width: 20px;
  height: 20px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  background: var(--ink-4);
  color: var(--surface);
}

.filters {
  display: flex;
  gap: 7px;
  padding: 12px 16px 4px;
}
.f {
  height: 28px;
  padding: 0 13px;
  border-radius: var(--r-pill);
  font-size: 11.5px;
  color: var(--ink-2);
  background: var(--surface);
  box-shadow: inset 0 0 0 1px var(--line-soft);
}
.f.on {
  background: var(--ink);
  color: var(--bg);
  box-shadow: none;
}

.block {
  padding: 18px 18px 0;
}
.bh {
  margin: 0 0 10px;
  font-size: 11px;
  font-weight: 600;
  color: var(--ink-3);
  letter-spacing: 0.06em;
}
.moods {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 7px;
}
.mood {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 5px;
  padding: 13px 0;
  border-radius: var(--r-md);
  background: var(--surface);
  box-shadow: inset 0 0 0 1px var(--line-soft);
  color: var(--ink-2);
  font-size: 11px;
}
.mood.on {
  background: var(--accent-wash);
  color: var(--accent);
  box-shadow: inset 0 0 0 1px var(--accent);
}
.tags {
  display: flex;
  flex-wrap: wrap;
  gap: 7px;
}
.tg {
  height: 30px;
  padding: 0 12px;
  border-radius: var(--r-pill);
  background: var(--surface);
  box-shadow: inset 0 0 0 1px var(--line-soft);
  font-size: 12px;
  color: var(--ink-2);
}
.tg i {
  font-style: normal;
  font-size: 9.5px;
  color: var(--ink-4);
  margin-left: 2px;
}
.tg.on {
  background: var(--accent-wash);
  color: var(--accent);
  box-shadow: inset 0 0 0 1px var(--accent);
}
.hint {
  text-align: center;
  font-size: 10.5px;
  color: var(--ink-4);
  padding: 28px 0;
}

.count {
  padding: 12px 18px 8px;
  margin: 0;
  font-size: 11.5px;
  color: var(--ink-3);
}
.count b {
  color: var(--ink);
  font-weight: 600;
}

.empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  padding: 64px 20px;
  color: var(--ink-4);
}
.empty p {
  margin: 0;
  font-size: 12.5px;
}

.list {
  padding: 0 12px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.rr {
  display: flex;
  gap: 12px;
  width: 100%;
  padding: 10px;
  border-radius: var(--r-md);
  background: var(--surface);
  text-align: left;
  align-items: center;
}
.rr-img,
.rr-noimg {
  width: 58px;
  height: 58px;
  border-radius: var(--r-sm);
  flex: none;
  object-fit: cover;
  background: var(--surface-2);
}
.rr-noimg {
  display: grid;
  place-items: center;
  color: var(--ink-4);
}
.rr-body {
  min-width: 0;
  flex: 1;
}
.rr-date {
  margin: 0 0 4px;
  font-size: 10px;
  color: var(--ink-3);
  letter-spacing: 0.06em;
  display: flex;
  align-items: center;
  gap: 6px;
}
.st {
  color: var(--accent);
  font-size: 9px;
  border: 1px solid var(--accent);
  border-radius: 3px;
  padding: 0 3px;
  line-height: 1.4;
}
.rr-text {
  margin: 0;
  font-size: 12.5px;
  line-height: 1.55;
  color: var(--ink);
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.rr-meta {
  margin-top: 5px;
  font-size: 10px;
  color: var(--accent);
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
</style>
