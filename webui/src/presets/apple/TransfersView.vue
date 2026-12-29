<script setup lang="ts">
import GlassLayer from './glass/GlassLayer.vue'
import Segments from './Segments.vue'
import {computed, nextTick, onScopeDispose, ref, watch} from 'vue'
import {useRoute} from 'vue-router'
import {formatSize} from '@shared/format'
import {transferTarget, useTorrentsStore, type Transfer} from '@/stores/torrents'
import TransfersRow, {transferState} from './TransfersRow.vue'
import SymbolIcon from './Symbol.vue'

const props = defineProps<{
  items: Transfer[]
  sorts: readonly {key: string; label: string}[]
  sortKey: string
  ascending: boolean
  refreshing: boolean
}>()
defineEmits<{sort: [key: string]; refresh: []}>()

const t = useTorrentsStore()
const groups = computed(() => [
  {key: 'all', label: '全部', hint: '包含排队、暂停、已停止和出错的任务', items: t.items},
  {key: 'downloading', label: '下载中', hint: '包含强制下载和获取元数据的任务', items: t.downloading},
  {key: 'seeding', label: '做种', hint: '包含强制做种和等待上传的任务', items: t.seeding},
] as const)
const group = ref<typeof groups.value[number]['key']>('all')
const search = ref('')
const field = ref<HTMLInputElement>()
const keyword = computed(() => search.value.trim().normalize('NFKC').toLowerCase())
const filtering = computed(() => group.value !== 'all' || !!keyword.value)
const matches = computed(() => {
  if (!filtering.value) return props.items
  // 使用统计数字对应的任务集合，切换筛选和刷新后仍沿用同一份排序。
  const allowed = group.value === 'all' ? null : new Set(t[group.value])
  const query = keyword.value
  return props.items.filter(item => {
    if (allowed && !allowed.has(item)) return false
    if (!query) return true
    return [item.name, item.savePath, item.category, item.hash, item.state, transferState(item.state), ...(item.tagList ?? [])]
      .some(text => text?.normalize('NFKC').toLowerCase().includes(query))
  })
})
const total = computed(() => filtering.value
  ? matches.value.reduce((sum, item) => sum + (item.size ?? 0), 0)
  : t.totalSize)

function clearSearch() {
  search.value = ''
  field.value?.focus()
}

function reset() {
  group.value = 'all'
  clearSearch()
}

const list = ref<HTMLElement>()
const page = ref(1)
const pageSize = ref(25)
const pages = computed(() => pageSize.value ? Math.ceil(matches.value.length / pageSize.value) : 1)
const rows = computed(() => pageSize.value
  ? matches.value.slice((page.value - 1) * pageSize.value, page.value * pageSize.value)
  : matches.value)

watch([group, keyword, () => props.sortKey, () => props.ascending], () => page.value = 1)
watch(pages, count => page.value = Math.max(1, Math.min(page.value, count)))

// 总览只把分组放在地址里。普通导航保留手动筛选，明确指定分组时覆盖旧条件和页码。
// KeepAlive 不会重新挂载，离开后再次点相同分组也要重新应用。
const route = useRoute()
let scrollFrame = 0
watch(() => route.fullPath, () => {
  cancelAnimationFrame(scrollFrame)
  if (route.name !== 'downloads') return
  const target = transferTarget(route.query.group, history.state?.transferSearch)
  if (!target) return
  group.value = target.group
  search.value = target.search
  page.value = 1
  if (history.state?.transferSearch != null) {
    history.replaceState({...history.state, transferSearch: null}, '')
  }
  // 排在路由的滚动恢复之后，避免跳到上一次的列表中段。
  scrollFrame = requestAnimationFrame(() => window.scrollTo({top: 0}))
}, {immediate: true})
onScopeDispose(() => cancelAnimationFrame(scrollFrame))

async function jump(n: number) {
  page.value = n
  await nextTick()
  list.value?.focus({preventScroll: true})
  list.value?.scrollIntoView({block: 'start'})
}
</script>

<template>
  <div class="apl-page transfers">
    <header class="apl-page-head">
      <h1>下载</h1>
      <div v-if="t.items.length || search" class="search" role="search">
        <SymbolIcon name="search" :size="17"/>
        <input ref="field" v-model="search" type="search" placeholder="搜索下载任务" aria-label="搜索下载任务"
               title="搜索标题、保存路径、分类、标签、状态或哈希值" autocomplete="off" autocapitalize="off" spellcheck="false"
               @keydown.esc.stop="!$event.isComposing && clearSearch()"/>
        <button v-if="search" type="button" aria-label="清除搜索" @click="clearSearch">
          <SymbolIcon name="close" :size="12"/>
        </button>
      </div>
      <button type="button" class="apl-icon-btn lg-tools" title="刷新" :aria-label="refreshing ? '正在刷新下载任务' : '刷新'" :aria-disabled="refreshing"
              :aria-busy="refreshing" @click="$emit('refresh')">
        <SymbolIcon name="refresh" :size="19" :class="{spinning: refreshing}"/>
        <GlassLayer kind="bar" :radius="999"/>
      </button>
    </header>

    <div v-if="t.error" role="alert" class="error" :class="{empty: !t.items.length}">
      <SymbolIcon name="info" :size="t.items.length ? 20 : 48"/>
      <div>
        <h2>无法读取下载任务</h2>
        <p v-if="t.items.length">当前显示上次读取的任务。</p>
        <p>请在<router-link to="/settings/download">下载设置</router-link>中检查下载器地址与账号。</p>
      </div>
    </div>
    <div v-if="!t.loaded && !t.error" class="empty" role="status">
      <v-progress-circular indeterminate size="24" width="2" aria-hidden="true"/>
      <p>正在读取下载任务…</p>
    </div>
    <div v-else-if="!t.items.length && !t.error" class="empty" role="status">
      <SymbolIcon name="download" :size="52"/>
      <h2>未取得可显示的任务</h2>
      <p>这里只显示 ANI-RSS 返回的任务。下载器未配置或暂时无法连接时，也可能没有结果。</p>
      <div class="links">
        <router-link to="/settings/download">下载设置</router-link>
        <router-link to="/subscriptions">查看订阅</router-link>
      </div>
    </div>

    <template v-if="t.items.length">
      <div class="filters">
        <Segments role="group" aria-label="任务状态">
          <button v-for="g in groups" :key="g.key" type="button" :title="g.hint" :aria-pressed="group === g.key" @click="group = g.key">
            {{ g.label }}<span>{{ g.items.length }}</span>
          </button>
        </Segments>
        <div v-if="matches.length" class="compact-sort">
          <label>
            <SymbolIcon name="sort" :size="16"/>
            <select :value="sortKey" aria-label="排序方式" @change="$emit('sort', ($event.target as HTMLSelectElement).value)">
              <option v-for="sort in sorts" :key="sort.key" :value="sort.key">{{ sort.label }}</option>
            </select>
            <SymbolIcon name="chevron-down" :size="12"/>
          </label>
          <button type="button" @click="$emit('sort', sortKey)">
            {{ ascending ? '升序' : '降序' }}<SymbolIcon name="arrow-down" :class="{up: ascending}" :size="14"/>
          </button>
        </div>
        <span v-if="matches.length" class="summary" role="status">
          {{ matches.length }} 项 · {{ formatSize(total) }}
        </span>
      </div>

      <div v-if="!matches.length" class="empty" role="status">
        <SymbolIcon name="search" :size="44"/>
        <h2>没有匹配的任务</h2>
        <button type="button" @click="reset">清除筛选</button>
      </div>
      <section v-else ref="list" class="list" tabindex="-1" aria-label="下载任务">
        <div class="headings">
          <button v-for="sort in sorts" :key="sort.key" type="button" :class="sort.key"
                  :aria-pressed="sortKey === sort.key"
                  :aria-label="sort.label + (sortKey === sort.key ? ascending ? '升序' : '降序' : '排序')"
                  @click="$emit('sort', sort.key)">
            {{ sort.label }}
            <SymbolIcon v-if="sortKey === sort.key" name="arrow-down" :class="{up: ascending}" :size="14"/>
          </button>
        </div>
        <ul>
          <TransfersRow v-for="item in rows" :key="item.rowKey" :item="item"/>
        </ul>
        <footer v-if="matches.length > 10" class="pagination">
          <label>
            每页
            <select v-model.number="pageSize" aria-label="每页条数" @change="jump(1)">
              <option v-for="size in [10, 25, 50, 100]" :key="size" :value="size">{{ size }}</option>
              <option :value="0">全部</option>
            </select>
            <SymbolIcon name="chevron-down" :size="12"/>
          </label>
          <template v-if="pages > 1">
            <button type="button" class="apl-icon-btn" :disabled="page === 1" aria-label="上一页" @click="jump(page - 1)">
              <SymbolIcon name="chevron-left" :size="16"/>
            </button>
            <label>
              <select v-model.number="page" aria-label="页码" @change="jump(page)">
                <option v-for="n in pages" :key="n" :value="n">{{ n }}</option>
              </select>
              / {{ pages }}
            </label>
            <button type="button" class="apl-icon-btn" :disabled="page === pages" aria-label="下一页" @click="jump(page + 1)">
              <SymbolIcon name="chevron-right" :size="16"/>
            </button>
          </template>
        </footer>
        <p class="task-help">如需暂停或删除任务，请在下载器中操作。</p>
      </section>
    </template>
  </div>
</template>

<style scoped>
.transfers {
  container: transfers / inline-size;
  --columns: minmax(0, 1fr) minmax(9rem, 19%) 5.5rem 5.5rem 6rem;
  font-variant-numeric: tabular-nums;
}
.apl-page-head h1 { margin-right: auto; }
.search {
  display: flex;
  align-items: center;
  gap: 7px;
  padding-left: 11px;
  width: clamp(180px, 28cqi, 290px);
  background: var(--apl-fill);
  color: var(--apl-secondary);
  border-radius: 11px;
  font-size: var(--apl-label);
}
.search:focus-within { outline: 2px solid var(--apl-accent); outline-offset: 1px; }
.search input {
  flex: 1;
  min-width: 0;
  height: 36px;
  padding-right: 6px;
  appearance: none;
  color: var(--apl-text);
  outline: none;
}
.search input::-webkit-search-cancel-button { appearance: none; }
.search input::placeholder { color: var(--apl-secondary); opacity: 1; }
.search button {
  display: grid;
  place-items: center;
  width: 36px;
  height: 36px;
  border-radius: 50%;
}
.search button svg {
  background: var(--apl-tertiary);
  color: var(--apl-surface);
  padding: 2px;
  box-sizing: content-box;
  border-radius: 50%;
}
.apl-icon-btn[aria-busy="true"] { opacity: .6; }
@media (prefers-reduced-motion: no-preference) {
  .spinning { animation: reload .9s linear infinite; }
}
@keyframes reload { to { transform: rotate(360deg); } }

.filters, .compact-sort, .compact-sort button, .pagination, .filters label, .pagination label, .headings button {
  display: flex;
  align-items: center;
  gap: 5px;
  font-size: var(--apl-caption);
  white-space: nowrap;
}
.filters, .pagination { flex-wrap: wrap; gap: 5px 12px; }
.filters { padding-bottom: 12px; }
.apl-segments { flex-wrap: wrap; }
.apl-segments button { gap: 7px; }
.apl-segments span, .summary, .pagination, .headings, .compact-sort { color: var(--apl-secondary); }
.summary { margin-left: auto; }
.task-help { margin-top: 16px; color: var(--apl-secondary); font-size: var(--apl-caption); }
.list { scroll-margin-top: 82px; outline: none; }
.list ul { list-style: none; padding: 0; }
.headings {
  display: grid;
  grid-template-columns: var(--columns);
  gap: 14px;
  border-bottom: 1px solid var(--apl-separator);
}
.headings button, .compact-sort button, select {
  min-height: 40px;
  min-width: 40px;
  font-weight: 500;
  cursor: pointer;
}
.headings .name { padding-left: 22px; }
.headings :is(.completed, .size) { justify-content: flex-end; }
.headings .state { justify-content: center; }
.headings button:is(:hover, [aria-pressed="true"]) { color: var(--apl-text); }
.up { transform: rotate(180deg); }
.compact-sort { display: none; gap: 10px; }
.pagination { padding-top: 16px; }
.pagination label:first-child { margin-right: auto; }
.filters label, .pagination label { position: relative; }
.filters label svg, .pagination label svg { position: absolute; right: 5px; pointer-events: none; }
.filters label svg:first-child { left: 0; }
select {
  appearance: none;
  color: var(--apl-text);
  font-variant-numeric: tabular-nums;
  padding-inline: 5px 23px;
}
.compact-sort select { padding-left: 21px; }
.pagination label:not(:first-child) select { padding: 0; text-align: center; }
.pagination select { color: var(--apl-accent); }
option { background: var(--apl-surface); }

.empty {
  display: grid;
  justify-items: center;
  align-content: center;
  text-align: center;
  min-height: 56vh;
  min-height: 56svh;
  gap: 6px;
  color: var(--apl-secondary);
}
.empty p { max-width: 27em; font-size: var(--apl-label); text-wrap: pretty; }
.links { display: flex; flex-wrap: wrap; gap: 0 24px; justify-content: center; }
.empty svg { color: var(--apl-tertiary); margin-bottom: 10px; }
.empty h2 { line-height: 1.38; color: var(--apl-text); font-size: var(--apl-section); font-weight: 650; }
.empty button, .links a, .error a {
  color: var(--apl-accent);
  font-size: var(--apl-label);
  text-decoration: none;
  font-weight: 500;
}
.empty button, .links a { display: inline-grid; place-items: center; min-height: 42px; }
.error { font-size: var(--apl-label); overflow-wrap: anywhere; color: var(--apl-secondary); }
.error:not(.empty) {
  display: flex;
  align-items: flex-start;
  gap: 9px;
  margin-bottom: 18px;
  padding: 12px 14px;
  border-radius: 12px;
  background: var(--apl-fill);
}
.error:not(.empty) h2 { font-size: var(--apl-body); font-weight: 600; }
.error p { margin-top: 3px; }
.error svg, .error:not(.empty) h2 { color: var(--apl-danger); }

@container transfers (max-width: 50rem) {
  .headings { display: none; }
  .compact-sort { display: flex; }
  .filters { border-bottom: 1px solid var(--apl-separator); padding-bottom: 7px; }
}
@container transfers (max-width: 38rem) {
  .apl-segments { width: 100%; }
  .apl-segments button { padding-inline: 7px; }
}
@container transfers (max-width: 28rem) {
  .search { order: 1; width: 100%; }
  .apl-page-head { margin-bottom: 12px; }
  .pagination { gap: 6px; }
}
@container transfers (max-width: 21rem) {
  .filters, .compact-sort { column-gap: 6px; }
  .summary, .compact-sort button, .compact-sort label { font-size: var(--apl-footnote); }
  .apl-segments button { padding-inline: 4px; gap: 4px; }
}
@media (max-width: 760px), (pointer: coarse) {
  .search input { height: 40px; font-size: max(1rem, 16px); }
  .search button { width: 40px; height: 40px; }
  .apl-segments button { min-height: 40px; }
}
</style>
