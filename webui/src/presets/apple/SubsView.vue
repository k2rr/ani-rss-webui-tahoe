<script setup lang="ts">
import GlassLayer from './glass/GlassLayer.vue'
import {useFloatingFilters} from './glass/floating'
import LibraryLoadFailure from './LibraryLoadFailure.vue'
import Segments from './Segments.vue'
import {computed, inject, nextTick, ref, watch} from 'vue'
import type {Ani} from '@shared/types'
import {libraryRequest, reloadAction, rssAction} from './libraryActions'
import {useAniScreen} from '@/composables/useAniScreen'
import AniDialogs from '@/components/ani/AniDialogs.vue'
import LibrarySearch from './LibrarySearch.vue'
import LibraryItem from './LibraryItem.vue'
import LibraryList from './LibraryList.vue'
import LibraryMenu, {type MenuAction} from './LibraryMenu.vue'
import SymbolIcon from './Symbol.vue'
import {useProgressiveRows} from './progressiveRows'

const s = useAniScreen()
const {ani, prefs, selectMode, selectedIds} = s
const railSearch = inject('apl-rail-search', ref(false))
const working = ref(false)
const isGrid = computed(() => prefs.viewMode === 'grid')
const groups = computed(() => s.grouped.value ? ani.byWeek : [{label: '', items: ani.filtered}])
const {shown, reset, showAll} = useProgressiveRows(() => ani.filtered.length, '.shelf .cover-hit')
watch(() => [ani.status, ani.season, ani.keyword, prefs.showWeek], reset)
const shelves = computed(() => {
  let remaining = shown.value
  const result = []
  for (const group of groups.value) {
    if (!remaining) break
    const items = group.items.slice(0, remaining)
    if (items.length) result.push({label: group.label, count: group.items.length, items})
    remaining -= items.length
  }
  return result
})
const visibleIds = computed(() => ani.filtered.flatMap(a => a.id ? [a.id] : []))
const inResults = computed(() => visibleIds.value.filter(id => ani.selected.has(id)))
const hiddenCount = computed(() => selectedIds.value.length - inResults.value.length)
const batchBar = ref<HTMLElement>()
const batchHeight = ref(0)
const selectButton = ref<HTMLButtonElement>()
const filters = ref<HTMLElement>()
const {floating, pinned, height: filterHeight} = useFloatingFilters(filters, selectMode)
watch(() => [ani.status, ani.season], () => {
  if (pinned.value && filters.value?.isConnected) window.scrollTo({top: 0, behavior: 'instant'})
})

// 提示多行时为粘滞工具栏留出真实高度，翻页和键盘聚焦时首条订阅都不会躲在工具栏下。
watch(batchBar, (bar, _, cleanup) => {
  if (!bar) {
    batchHeight.value = 0
    return
  }
  const measure = () => { batchHeight.value = bar.offsetHeight }
  const observer = new ResizeObserver(measure)
  observer.observe(bar)
  measure()
  cleanup(() => observer.disconnect())
})
function clearFilters() {
  ani.clearFilters()
  void nextTick(() => filters.value?.querySelector('button')?.focus({preventScroll: true}))
}
function lookup() {
  window.scrollTo({top: 0})
}
function selectResults() {
  if (!working.value) ani.selected = new Set([...selectedIds.value, ...visibleIds.value])
}
const statusFilters = [
  {value: 'all', label: '全部'},
  {value: 'on', label: '已启用'},
  {value: 'off', label: '已停用'},
] as const

async function execute(action: () => Promise<unknown>) {
  if (working.value) return
  working.value = true
  try {
    await libraryRequest(action)
  } finally {
    working.value = false
  }
}

function toggleEnabled(item: Ani) {
  const id = item.id
  if (id && !selectMode.value) void execute(() => ani.setEnabled([id], !item.enable))
}

const options = computed<MenuAction[]>(() => [
  reloadAction(ani), rssAction(ani),
  {title: '导入订阅', icon: 'import', divider: true, run: () => s.importing.value = true},
  {title: '合集下载', icon: 'box', run: () => s.collecting.value = true},
])
const batchOptions = computed<MenuAction[]>(() => {
  const ids = selectedIds.value
  const batch = (fn: () => Promise<unknown>) => () => execute(() => s.batch(fn))
  return [
    {title: '启用', icon: 'play', run: batch(() => ani.setEnabled(ids, true))},
    {title: '停用', icon: 'pause', run: batch(() => ani.setEnabled(ids, false))},
    {title: '刮削', icon: 'sparkles', divider: true, run: () => s.requestScrape(false)},
    {title: '更新总集数', icon: 'refresh', detail: '只补充缺失的集数', run: () => s.requestEpisodes(false)},
    {title: '强制刮削', icon: 'sparkles', danger: true, detail: '先删旧图，再重新下载', run: () => s.requestScrape(true)},
    {title: '强制更新总集数', icon: 'refresh', danger: true, detail: '覆盖已有集数', run: () => s.requestEpisodes(true)},
    {title: '导出选中订阅', icon: 'download', divider: true, run: s.exportSelected},
    {title: '删除', icon: 'trash', divider: true, danger: true, run: () => s.deleting.value = s.selectedAnis.value},
  ]
})

function onKey(event: KeyboardEvent) {
  if (event.isComposing || event.defaultPrevented || !selectMode.value || working.value) return
  if ((event.target as Element).closest('input, select, textarea, [aria-expanded="true"]')) return
  if (event.key === 'Escape') {
    s.exitSelect()
    selectButton.value?.focus({preventScroll: true})
  }
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'a') {
    event.preventDefault()
    selectResults()
  }
}
</script>

<template>
  <div class="apl-page library" :style="{'--pinned-height': (batchHeight || filterHeight) + 'px'}" @keydown="onKey">
    <header class="apl-page-head">
      <h1>订阅</h1>
      <LibrarySearch v-if="!railSearch" class="search" @lookup="lookup"/>
      <Segments class="views" role="group" aria-label="显示方式">
        <button type="button" :aria-pressed="isGrid" title="画廊" aria-label="画廊" @click="prefs.viewMode = 'grid'">
          <SymbolIcon name="grid" :size="17"/>
        </button>
        <button type="button" :aria-pressed="!isGrid" title="列表视图" aria-label="列表视图" @click="prefs.viewMode = 'list'">
          <SymbolIcon name="list" :size="18"/>
        </button>
      </Segments>
      <div class="toolbar lg-tools">
        <button ref="selectButton" type="button" class="text-action" :aria-pressed="selectMode"
                :disabled="working || (!selectMode && !ani.all.length)"
                title="多选" @click="s.toggleSelectMode">{{ selectMode ? '取消' : '选择' }}</button>
        <LibraryMenu v-slot="{trigger}" :actions="options">
          <button type="button" v-bind="trigger" class="apl-icon-btn" :disabled="working" title="订阅选项" aria-label="订阅选项">
            <SymbolIcon name="ellipsis" :size="20"/>
          </button>
        </LibraryMenu>
        <button type="button" class="apl-primary" :disabled="working" aria-label="添加订阅" @click="s.adding.value = true">
          <SymbolIcon name="plus" :size="17"/><span>添加订阅</span>
        </button>
        <GlassLayer kind="bar" :radius="999"/>
      </div>
    </header>

    <div ref="filters" class="filters" :class="{'lg-filters': floating, 'can-pin': filterHeight, pinned}">
      <Segments class="statuses" role="group" aria-label="订阅状态">
        <button v-for="filter in statusFilters" :key="filter.value" type="button"
                :aria-pressed="ani.status === filter.value" @click="ani.status = filter.value">
          {{ filter.label }}
        </button>
      </Segments>
      <label v-if="ani.seasons.length > 1 || ani.season" class="season">
        <select v-model="ani.season" aria-label="按放送月份筛选">
          <option value="">全部月份</option>
          <option v-if="ani.season && !ani.seasons.includes(ani.season)" :value="ani.season">{{ ani.season }}</option>
          <option v-for="season in ani.seasons" :key="season" :value="season">{{ season }}</option>
        </select>
        <SymbolIcon name="chevron-down" :size="13"/>
      </label>
      <div class="summary" :class="{active: ani.filtering}">
        <button v-if="ani.filtering" type="button" class="text-action" @click="clearFilters">清除筛选</button>
        <span role="status">{{ ani.filtered.length }} 项</span>
      </div>
      <GlassLayer v-if="floating && filterHeight" kind="bar" :radius="20" class="filter-glass"/>
      <div v-if="working || ani.loading" class="busy" role="progressbar" aria-label="正在更新订阅"/>
    </div>

    <div v-if="selectMode" ref="batchBar" class="batch lg-batch" :aria-busy="working">
      <span role="status">已选 {{ selectedIds.length }} 项</span>
      <button type="button" class="text-action" :disabled="working || !visibleIds.length"
              @click="selectResults">全选 {{ visibleIds.length }} 项</button>
      <button type="button" class="text-action" :disabled="working || !selectedIds.length"
              @click="ani.clearSelection">取消选择</button>
      <LibraryMenu v-slot="{trigger}" :actions="batchOptions" :target="selectedIds.join(',')">
        <button type="button" v-bind="trigger" class="text-action batch-menu" :disabled="working || !selectedIds.length">
          {{ working ? '正在提交…' : '批量操作' }}<SymbolIcon v-if="!working" name="chevron-down" :size="12"/>
        </button>
      </LibraryMenu>
      <div v-if="hiddenCount" class="scope-info" role="status">
        <span>含筛选外的 {{ hiddenCount }} 项，操作将影响全部 {{ selectedIds.length }} 项</span>
        <button type="button" class="text-action" :disabled="working" @click="ani.selected = new Set(inResults)">
          {{ inResults.length ? '只保留当前 ' + inResults.length + ' 项' : '清空选择' }}
        </button>
      </div>
      <GlassLayer kind="bar" :radius="18"/>
    </div>

    <LibraryLoadFailure v-if="ani.loadFailed && ani.all.length"/>
    <div v-if="ani.loading && !ani.all.length" :class="isGrid ? ['gallery', prefs.cardSize] : 'rows'" aria-hidden="true">
      <div v-for="i in 10" :key="i" class="sk"/>
    </div>
    <LibraryLoadFailure v-else-if="ani.loadFailed && !ani.all.length"/>
    <div v-else-if="!ani.filtered.length" class="empty" role="status">
      <SymbolIcon :name="ani.filtering ? 'search' : 'grid'" :size="44"/>
      <h2>{{ ani.filtering ? '没有匹配的订阅' : '暂无订阅' }}</h2>
      <p>{{ ani.filtering ? '试试其他关键词、放送月份或订阅状态。' : '添加第一部番剧，开始追番。' }}</p>
      <button v-if="ani.filtering" type="button" class="text-action" @click="clearFilters">清除筛选</button>
      <button v-else type="button" class="apl-primary" @click="s.adding.value = true">
        <SymbolIcon name="plus" :size="16"/>添加订阅
      </button>
    </div>
    <template v-else-if="isGrid">
      <section v-for="group in shelves" :key="group.label" class="shelf">
        <h2 v-if="group.label">{{ group.label }}<span>{{ group.count }}</span></h2>
        <div class="gallery" :class="prefs.cardSize">
          <LibraryItem v-for="item in group.items" :key="item.id" :s="s" :item="item"
                       :busy="working" @toggle-enabled="toggleEnabled"/>
        </div>
      </section>
      <button v-if="shown < ani.filtered.length" ref="more" type="button" class="apl-show-remaining"
              @click="showAll">显示其余 {{ ani.filtered.length - shown }} 项</button>
    </template>
    <LibraryList v-else :s="s" :busy="working" @toggle-enabled="toggleEnabled"/>

    <AniDialogs :s="s"/>
  </div>
</template>

<style scoped>
.library {
  container: library / inline-size;
  --list-offset: calc(var(--pinned-height) + max(8px, env(safe-area-inset-top)));
}
.toolbar, .filters, .summary, .batch, .season, .text-action {
  display: flex;
  align-items: center;
  gap: 10px;
}
.search { width: clamp(180px, 28cqi, 290px); margin-left: auto; }
h1 + .views { margin-left: auto; }
.views button { min-width: 40px; }
.text-action {
  min-height: 36px;
  min-width: 36px;
  justify-content: center;
  white-space: nowrap;
  color: var(--apl-accent);
  font-size: var(--apl-label);
  font-weight: 500;
  transition: color 145ms ease, opacity 145ms ease, transform 145ms var(--apl-ease);
}
.text-action:enabled:active { transform: scale(.97); opacity: .7; }
.text-action :deep(svg) { transition: transform 170ms var(--apl-ease); }
.text-action[aria-expanded="true"] :deep(svg) { transform: rotate(180deg); }
@media (hover: hover) and (pointer: fine) {
  .text-action:enabled:hover { text-decoration: underline; text-underline-offset: 3px; }
  .season:hover select { color: var(--apl-accent); }
}
button:disabled { cursor: default; opacity: .45; }
.filters {
  position: relative;
  flex-wrap: wrap;
  gap: 6px 14px;
  padding-bottom: 17px;
  margin-bottom: 23px;
  border-bottom: 1px solid var(--apl-separator);
}
.filters.lg-filters {
  --filter-gap: 17px;
  margin: -6px -8px calc(23px + var(--filter-gap) - 6px);
  padding: 6px 8px;
  border: 0;
  border-radius: 20px;
}
.filters.lg-filters.can-pin {
  top: max(8px, env(safe-area-inset-top));
  position: sticky;
  z-index: 2;
  isolation: isolate;
}
.filters.lg-filters:not(.pinned) > .filter-glass,
.filters.lg-filters.pinned::after { visibility: hidden; }
.filters.lg-filters::after {
  position: absolute;
  content: "";
  inset: auto 8px calc(6px - var(--filter-gap));
  height: 1px;
  background: var(--apl-separator);
}
.filters.lg-filters.pinned { box-shadow: var(--lg-float); }
.filters.lg-filters .summary { padding-right: 6px; }
.filters.lg-filters.pinned .statuses { background: transparent; box-shadow: none; }
.filters.lg-filters .busy { inset-inline: 8px; width: auto; }
.filters.lg-filters.pinned .busy { inset-inline: 20px; }
.filters, .batch {
  font-size: var(--apl-label);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.statuses button { min-width: 68px; }
.season {
  position: relative;
  color: var(--apl-secondary);
}
.season select {
  padding: 0 25px 0 5px;
  min-height: 36px;
  appearance: none;
  cursor: pointer;
  color: var(--apl-text);
}
.season option { background: var(--apl-surface); }
.season :deep(svg) { position: absolute; right: 5px; pointer-events: none; }
.summary {
  margin-left: auto;
  gap: 16px;
  color: var(--apl-secondary);
  font-size: var(--apl-caption);
}
.busy {
  position: absolute;
  bottom: -1px;
  height: 2px;
  width: 100%;
  overflow: hidden;
}
.busy::before {
  content: '';
  display: block;
  width: 35%;
  height: 100%;
  background: var(--apl-accent);
  animation: updating 1.3s ease-in-out infinite;
}
@keyframes updating {
  from { transform: translateX(-100%); }
  to { transform: translateX(300%); }
}
.batch {
  position: sticky;
  top: max(8px, env(safe-area-inset-top));
  z-index: 2;
  padding: 6px 14px;
  border-radius: 13px;
  margin-bottom: 22px;
  flex-wrap: wrap;
  gap: 2px 16px;
  background: var(--apl-surface);
  box-shadow: 0 0 0 1px var(--apl-separator), 0 3px 14px #0000000d;
}
.batch-menu { margin-left: auto; gap: 5px; }
.scope-info {
  flex: 1 0 100%;
  min-width: 0;
  white-space: normal;
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 0 12px;
  border-top: 1px solid var(--apl-separator);
  color: var(--apl-secondary);
  font-size: var(--apl-caption);
}
.scope-info > span { padding-block: 6px; }
.scope-info > button { margin-inline-start: auto; }
@container library (max-width: 430px) {
  .batch { gap: 0 12px; padding-inline: 12px; }
  .batch > span { font-size: var(--apl-caption); }
  .batch { display: grid; grid-template-columns: auto 1fr; justify-items: start; }
  .batch-menu { grid-area: 1 / 2; }
  .batch > button:nth-child(3) { margin-inline-start: auto; }
  .scope-info { grid-column: 1 / -1; width: 100%; }
}
.shelf + .shelf { margin-top: 38px; }
.shelf h2, .empty h2 {
  color: var(--apl-text);
  font-size: var(--apl-section);
  line-height: 1.32;
  font-weight: 650;
  text-wrap: balance;
}
.shelf h2 { margin-bottom: 14px; }
.shelf h2 span {
  margin-left: 9px;
  font-size: var(--apl-body);
  font-weight: 450;
  color: var(--apl-secondary);
  font-variant-numeric: tabular-nums;
}
.gallery {
  --poster-width: 176px;
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(var(--poster-width), 100%), 1fr));
  gap: 28px clamp(16px, 2cqi, 24px);
}
.gallery.small { --poster-width: 145px; }
.gallery.large { --poster-width: 210px; }
.gallery .sk { aspect-ratio: 7 / 10; border-radius: 13px; margin-bottom: 44px; }
.rows .sk { height: 64px; margin-bottom: 12px; }
.empty {
  display: grid;
  justify-items: center;
  padding-top: 14vh;
  gap: 10px;
  text-align: center;
  color: var(--apl-secondary);
}
@container library (max-width: 650px) {
  .toolbar { margin-left: auto; }
  .search { order: 1; flex: 1 1 calc(100% - 120px); }
  .search + .views { order: 2; }
  .filters { padding-bottom: 13px; margin-bottom: 18px; }
  .filters.lg-filters { --filter-gap: 13px; margin-bottom: 25px; }
  .statuses button { min-width: 58px; padding-inline: 8px; }
  .summary { gap: 8px; }
  .gallery { row-gap: 23px; }
}
@container library (max-width: 490px) {
  .library .apl-page-head { gap: 12px 8px; margin-bottom: 12px; }
  .filters { gap: 5px; justify-content: space-between; }
  .summary { display: none; }
  .summary.active { display: flex; width: 100%; justify-content: space-between; }
  .toolbar { gap: 8px; }
  .gallery, .gallery.large { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
@container library (max-width: 325px) {
  .toolbar .apl-primary span { display: none; }
  .toolbar .apl-primary { width: 44px; padding: 0; }
  .statuses button { min-width: 54px; padding-inline: 5px; }
  .season select { padding-left: 0; }
}
@media (max-width: 760px), (pointer: coarse) {
  .text-action, .season select, .toolbar .apl-icon-btn, .toolbar .apl-primary { min-height: 44px; }
  .toolbar .apl-icon-btn { width: 44px; }
  .apl-segments button { min-height: 38px; }
}
@media (max-height: 480px) {
  .batch { position: static; }
  .library { --list-offset: 0px; }
}
@media (prefers-reduced-motion: no-preference) {
  .batch, .empty, .shelf:first-of-type { animation: appear 185ms var(--apl-ease); }
  @keyframes appear { from { opacity: .3; translate: 0 3px; } }
}
@media (prefers-reduced-motion: reduce) {
  .busy::before { animation: none; width: 100%; }
}
</style>
