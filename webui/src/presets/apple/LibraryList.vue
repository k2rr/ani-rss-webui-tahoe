<script setup lang="ts">
import {computed, nextTick, ref, watch} from 'vue'
import type {Ani} from '@shared/types'
import type {AniScreen} from '@/composables/useAniScreen'
import LibraryItem from './LibraryItem.vue'
import ChoiceMenu, {pageChoices, pageSizes} from './ChoiceMenu.vue'
import SymbolIcon from './Symbol.vue'

const {s, busy} = defineProps<{s: AniScreen; busy?: boolean}>()
const emit = defineEmits<{toggleEnabled: [item: Ani]}>()
const list = ref<HTMLElement>()
const columns = [
  {key: 'title', label: '标题'},
  {key: 'subgroup', label: '字幕组'},
  {key: 'currentEpisodeNumber', label: '进度'},
  {key: 'enable', label: '状态'},
  {key: 'lastDownloadTime', label: '上次下载'},
] as const
const visible = computed(() => columns.filter(c => c.key !== 'lastDownloadTime' || s.prefs.showLastDownloadTime))
const sorts = computed(() => [{key: '' as const, label: '默认排序'}, ...visible.value])
type SortKey = typeof columns[number]['key']
const sortKey = ref<SortKey | ''>('')
const descending = ref(false)
const collator = new Intl.Collator('zh-CN', {numeric: true, sensitivity: 'base'})
const sorted = computed(() => {
  const key = sortKey.value
  if (!key) return s.ani.filtered
  return [...s.ani.filtered].sort((a, b) => {
    const compare = key === 'title' || key === 'subgroup'
      ? collator.compare(a[key] ?? '', b[key] ?? '')
      : Number(a[key] ?? 0) - Number(b[key] ?? 0)
    return descending.value ? -compare : compare
  })
})

function sortBy(key: SortKey) {
  if (sortKey.value !== key) {
    sortKey.value = key
    descending.value = false
  } else if (descending.value) {
    sortKey.value = ''
    descending.value = false
  } else descending.value = true
}

const page = ref(1)
const pageSize = ref(50)
const pages = computed(() => pageSize.value ? Math.max(1, Math.ceil(sorted.value.length / pageSize.value)) : 1)
const pageOptions = computed(() => pageChoices(pages.value))
const rows = computed(() => pageSize.value
  ? sorted.value.slice((page.value - 1) * pageSize.value, page.value * pageSize.value)
  : sorted.value)
watch([sortKey, descending, () => s.ani.keyword, () => s.ani.status, () => s.ani.season], () => page.value = 1)
watch(pages, max => page.value = Math.max(1, Math.min(page.value, max)))
watch(visible, cols => {
  if (!cols.some(c => c.key === sortKey.value)) sortKey.value = ''
})

async function jump(n: number) {
  page.value = Math.min(pages.value, Math.max(1, n))
  await nextTick()
  list.value?.focus({preventScroll: true})
  list.value?.scrollIntoView({block: 'start', behavior: 'instant'})
}
</script>

<template>
  <section ref="list" class="library-list" tabindex="-1" :aria-label="`订阅列表，第 ${page} 页，共 ${pages} 页`"
           :class="{'has-time': s.prefs.showLastDownloadTime}">
    <div class="column-headings">
      <button v-for="col in visible" :key="col.key" type="button" :aria-pressed="sortKey === col.key"
              :aria-label="col.label + (sortKey === col.key ? descending ? '降序' : '升序' : '排序')"
              :title="sortKey !== col.key ? '按' + col.label + '升序' : descending ? '恢复默认排序' : '切换到降序'"
              @click="sortBy(col.key)">
        {{ col.label }}
        <SymbolIcon v-if="sortKey === col.key" :class="{up: !descending}" name="arrow-down" :size="14"/>
      </button>
    </div>
    <div class="compact-sort">
      <label class="sort-picker">
        <SymbolIcon name="sort" :size="16"/>
        <ChoiceMenu v-model="sortKey" :options="sorts" label="排序方式" separate-first @update:model-value="descending = false"/>
        <SymbolIcon name="chevron-down" :size="12"/>
      </label>
      <button v-if="sortKey" type="button" :aria-label="descending ? '当前降序，切换到升序' : '当前升序，切换到降序'"
              @click="descending = !descending">
        {{ descending ? '降序' : '升序' }}<SymbolIcon name="arrow-down" :class="{up: !descending}" :size="14"/>
      </button>
    </div>

    <div :key="page" class="rows">
      <LibraryItem v-for="item in rows" :key="item.id" :s="s" :item="item" :busy="busy" row
                   @toggle-enabled="emit('toggleEnabled', $event)"/>
    </div>

    <footer class="pagination">
      <label class="per-page">
        每页
        <ChoiceMenu v-model="pageSize" :options="pageSizes" label="每页条数" @update:model-value="jump(1)"/>
        <SymbolIcon name="chevron-down" :size="12"/>
      </label>
      <template v-if="pages > 1">
        <button type="button" :disabled="page === 1" aria-label="上一页" @click="jump(page - 1)">
          <SymbolIcon name="chevron-right" class="up" :size="16"/>
        </button>
        <label>
          <ChoiceMenu :model-value="page" :options="pageOptions" label="页码" @update:model-value="jump"/>
          / {{ pages }}
        </label>
        <button type="button" :disabled="page === pages" aria-label="下一页" @click="jump(page + 1)">
          <SymbolIcon name="chevron-right" :size="16"/>
        </button>
      </template>
    </footer>
  </section>
</template>

<style scoped>
.library-list {
  --row-columns: 44px minmax(0, 1fr) minmax(6rem, 15%) 6rem 4rem 92px;
  color: var(--apl-secondary);
  font-size: var(--apl-caption);
  scroll-margin-top: var(--list-offset);
  outline: none;
}
.has-time { --row-columns: 44px minmax(0, 1fr) minmax(6rem, 15%) 6rem 4rem 9.5rem 92px; }
.column-headings {
  display: grid;
  grid-template-columns: var(--row-columns);
  padding-inline: 8px;
  gap: 12px;
  border-bottom: 1px solid var(--apl-separator);
}
.column-headings button:first-child { grid-column: 2; }
button, label, .pagination, .compact-sort {
  display: flex;
  align-items: center;
  gap: 5px;
}
button, label, select {
  min-width: 40px;
  min-height: 40px;
  font-weight: 500;
  cursor: pointer;
  scroll-margin-top: var(--list-offset);
}
button, select { transition: color 150ms ease, background-color 150ms ease, transform 150ms var(--apl-ease); }
button :deep(svg) { transition: transform 190ms var(--apl-settle); }
button[aria-pressed="true"] { color: var(--apl-text); font-weight: 600; }
button:enabled:active { color: var(--apl-accent); }
.pagination button:enabled:active { transform: scale(.95); }
@media (hover: hover) and (pointer: fine) {
  button:enabled:hover, select:hover { color: var(--apl-accent); }
}
@media (prefers-reduced-motion: no-preference) {
  .rows { animation: show-rows 170ms var(--apl-ease); }
  @keyframes show-rows { from { opacity: .45; } }
}
button:disabled { opacity: .4; cursor: default; }
label :deep(.choice-trigger) {
  appearance: none;
  padding-inline: 5px;
  color: var(--apl-text);
  font-variant-numeric: tabular-nums;
}
label :deep(option) { background: var(--apl-surface); }
label { position: relative; }
label :deep(svg) { pointer-events: none; }
.per-page :deep(.choice-trigger), .sort-picker :deep(.choice-trigger) { padding-right: 24px; }
.sort-picker :deep(button.choice-trigger) { min-width: calc(4em + 29px); text-align: start; }
label :deep(svg:last-child) { position: absolute; right: 6px; }
.compact-sort { display: none; justify-content: space-between; }
.pagination {
  padding-top: 12px;
  flex-wrap: wrap;
  font-variant-numeric: tabular-nums;
}
.per-page { margin-right: auto; }
.pagination button { border-radius: 50%; background: var(--apl-fill); justify-content: center; }
.pagination :deep(.choice-trigger) { text-align: center; color: var(--apl-accent); }
.up { transform: rotate(180deg); }
@media (pointer: coarse), (max-width: 760px) {
  button, select { min-height: 44px; }
  .pagination button { min-width: 44px; }
}
@container library (max-width: max(820px, 51.25rem)) {
  .column-headings { display: none; }
  .compact-sort { display: flex; }
}
</style>
