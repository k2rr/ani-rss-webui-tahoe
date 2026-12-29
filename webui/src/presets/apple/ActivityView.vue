<script setup lang="ts">
import GlassLayer from './glass/GlassLayer.vue'
import Segments from './Segments.vue'
import {computed, nextTick, onDeactivated, onMounted, ref, watch} from 'vue'
import {logTime, logTimeFull} from '@shared/logs'
import {logText, useLogsStore, type LogEntry} from '@/stores/logs'
import {useUiStore} from '@/stores/ui'
import SymbolIcon from './Symbol.vue'

const {follow, short, refreshing} = defineProps<{
  follow: boolean
  short: (name: string) => string
  refreshing: boolean
}>()
const emit = defineEmits<{
  ready: [el: HTMLElement]
  scroll: []
  toggleFollow: []
  refresh: []
  action: [mode: 'clear' | 'download']
}>()
const logs = useLogsStore()
const ui = useUiStore()
const search = ref<HTMLInputElement>()
const box = ref<HTMLElement>()
const detail = ref<LogEntry>()
const detailOpen = ref(false)
const sourceOpen = ref(false)
const copying = ref(false)
let detailIndex = 0
const fullText = ref<HTMLElement>()
const filtering = computed(() => !!(logs.keyword.trim() || logs.level.length || logs.loggerNames.length))

// 长列表仅占一个 Tab 停靠点。跟随时从最新一条开始，用方向键逐条查看。
const focused = ref<number>()
const tabStop = computed(() => {
  if (focused.value !== undefined && logs.filtered.some(l => l.rowKey === focused.value)) return focused.value
  return (follow ? logs.filtered.at(-1) : logs.filtered[0])?.rowKey
})

function moveFocus(index: number) {
  const row = box.value?.querySelectorAll<HTMLButtonElement>('.inspect button')[index]
  row?.focus()
}

// 身份仍在时由 Vue 复用原按钮。被挤出队列时，只有仍在本列表阅读的人需要补偿焦点。
watch(() => logs.filtered, async (rows, before) => {
  const key = focused.value
  if (key === undefined || detailOpen.value || rows.some(l => l.rowKey === key)) return
  const index = before.findIndex(l => l.rowKey === key)
  if (index === -1 || !box.value?.contains(document.activeElement)) return
  await nextTick()
  if (document.activeElement !== document.body || !box.value?.isConnected || detailOpen.value) return
  if (rows.length) moveFocus(Math.min(index, rows.length - 1))
  else box.value.focus()
})

// 轮询挤掉最后一条匹配的日志时，仍然允许取消该筛选项。
const levelOrder = ['TRACE', 'DEBUG', 'INFO', 'WARN', 'ERROR', 'FATAL']
const levels = computed(() => [...new Set([...logs.levels, ...logs.level])]
  .sort((a, b) => levelOrder.indexOf(a.toUpperCase()) - levelOrder.indexOf(b.toUpperCase())))
const sources = computed(() => [...new Set([...logs.allLoggers, ...logs.loggerNames])].sort())
const sourceLabel = computed(() => {
  const names = logs.loggerNames
  if (!names.length) return '全部来源'
  return names.length === 1 ? short(names[0]) : `已选 ${names.length} 个来源`
})

function toggle(values: string[], item: string) {
  const index = values.indexOf(item)
  if (index === -1) values.push(item)
  else values.splice(index, 1)
}

function resetSearch() {
  logs.keyword = ''
  search.value?.focus()
}

function resetFilters() {
  logs.level = []
  logs.loggerNames = []
  resetSearch()
}

// 打开详情时固定原消息。等弹层离场后再释放正文，避免关闭时出现空白。
const entry = computed(() => detail.value ? logText(detail.value) : '')
function inspect(row: LogEntry, index: number) {
  detailIndex = index
  detail.value = row
  detailOpen.value = true
}

function dismissDetail() {
  if (detailOpen.value) return
  const index = logs.filtered.findIndex(l => l.rowKey === detail.value?.rowKey)
  detail.value = undefined
  if (!box.value?.isConnected) return
  const active = document.activeElement
  if (active !== document.body && !active?.closest('.v-overlay:not(.v-overlay--active)')) return
  if (logs.filtered.length) moveFocus(index >= 0 ? index : Math.min(detailIndex, logs.filtered.length - 1))
  else box.value.focus()
}

async function copyEntry() {
  if (!detailOpen.value || copying.value || !entry.value) return
  const selected = detail.value
  copying.value = true
  try {
    await navigator.clipboard.writeText(entry.value)
    if (detailOpen.value && detail.value === selected) ui.success('日志已复制')
  } catch {
    if (!detailOpen.value || detail.value !== selected) return
    // 内网 HTTP 可能不可用。只选中原文，避免一并复制提示和按钮。
    const area = fullText.value
    const selection = window.getSelection()
    area?.focus()
    if (area && selection) selection.selectAllChildren(area)
    ui.info(selection?.toString() === entry.value ? '日志已选中，请手动复制' : '无法自动复制，请手动选择日志正文')
  } finally {
    copying.value = false
  }
}

onDeactivated(() => {
  sourceOpen.value = detailOpen.value = false
  detail.value = focused.value = undefined
})
onMounted(() => {
  if (box.value) emit('ready', box.value)
})
</script>

<template>
  <div class="apl-page activity">
    <header class="apl-page-head">
      <h1>日志</h1>
      <div class="search" role="search">
        <SymbolIcon name="search" :size="17"/>
        <input ref="search" v-model="logs.keyword" type="search" placeholder="搜索日志内容" aria-label="搜索日志内容"
               autocapitalize="off" autocomplete="off" spellcheck="false"
               @keydown.esc.stop="!$event.isComposing && resetSearch()"/>
        <button v-if="logs.keyword" type="button" aria-label="清除搜索" @click="resetSearch">
          <SymbolIcon name="close" :size="12"/>
        </button>
      </div>
      <div class="actions lg-tools">
        <button class="apl-icon-btn" type="button" title="立刻刷新" :aria-label="refreshing ? '正在刷新日志' : '立刻刷新'"
                :aria-disabled="refreshing || logs.clearing" :aria-busy="refreshing" @click="emit('refresh')">
          <SymbolIcon name="refresh" :size="18" :class="{spinning: refreshing}"/>
        </button>
        <button class="apl-icon-btn" type="button" title="下载日志" aria-label="下载日志" @click="emit('action', 'download')">
          <SymbolIcon name="download" :size="18"/>
        </button>
        <button class="apl-icon-btn clear" type="button" title="清空日志" aria-label="清空日志"
                :disabled="logs.clearing" @click="emit('action', 'clear')"><SymbolIcon name="trash" :size="18"/></button>
        <GlassLayer kind="bar" :radius="999"/>
      </div>
    </header>

    <div class="filters">
      <Segments v-if="levels.length" role="group" aria-label="日志级别，可多选">
        <button type="button" :aria-pressed="!logs.level.length" title="全部级别" @click="logs.level = []">全部</button>
        <button v-for="level in levels" :key="level" type="button" :aria-pressed="logs.level.includes(level)"
                @click="toggle(logs.level, level)">{{ level }}</button>
      </Segments>
      <v-menu v-model="sourceOpen" content-class="lg-popover" location="bottom start" :close-on-content-click="false"
              :max-width="360" :max-height="420">
        <template #activator="{props}">
          <button class="sources" type="button" v-bind="props" :disabled="!sources.length"
                  :aria-label="'筛选来源，' + sourceLabel" :title="logs.loggerNames.join('\n') || '全部来源'">
            <span>{{ sourceLabel }}</span><SymbolIcon name="chevron-down" :size="13"/>
          </button>
        </template>
        <v-list density="compact" class="source-list" role="menu" aria-label="日志来源，可多选">
          <v-list-item role="menuitemcheckbox" :aria-checked="!logs.loggerNames.length"
                       title="全部来源" @click="logs.loggerNames = []">
            <template #append><SymbolIcon v-if="!logs.loggerNames.length" name="check" :size="16"/></template>
          </v-list-item>
          <v-list-item v-for="name in sources" :key="name" role="menuitemcheckbox"
                       :aria-checked="logs.loggerNames.includes(name)" @click="toggle(logs.loggerNames, name)">
            <v-list-item-title>{{ short(name) }}</v-list-item-title>
            <v-list-item-subtitle v-if="short(name) !== name">{{ name }}</v-list-item-subtitle>
            <template #append><SymbolIcon v-if="logs.loggerNames.includes(name)" name="check" :size="16"/></template>
          </v-list-item>
        </v-list>
        <GlassLayer kind="menu" :radius="18"/>
      </v-menu>
      <div class="summary">
        <span v-if="logs.loaded" role="status">{{ logs.filtered.length }} 条</span>
        <button v-if="filtering" type="button" @click="resetFilters">清除筛选</button>
        <button type="button" class="follow" :aria-pressed="follow"
                :title="follow ? '暂停跟随' : '恢复跟随最新日志'" @click="emit('toggleFollow')">
          <SymbolIcon :name="follow ? 'pause' : 'play'" :size="13"/>
          {{ follow ? '跟随最新' : '已暂停跟随' }}
        </button>
      </div>
    </div>

    <div v-if="logs.error" class="load-failure" role="alert">
      <span>{{ logs.error }}{{ logs.items.length ? '当前显示上次读取的日志。' : '' }}</span>
      <button type="button" :aria-disabled="refreshing" @click="emit('refresh')">{{ refreshing ? '重试中…' : '重试' }}</button>
    </div>
    <div ref="box" class="log-box" tabindex="0" role="region" aria-label="日志内容" @scroll="emit('scroll')">
      <div v-if="logs.filtered.length" role="table" aria-label="日志列表">
        <div role="row" class="headings">
          <span role="columnheader">时间</span>
          <span role="columnheader">级别</span>
          <span role="columnheader">来源</span>
          <span role="columnheader">消息</span>
          <span role="columnheader" aria-label="详情"></span>
        </div>
        <div v-for="(l, i) in logs.filtered" :key="l.rowKey" class="log-line" role="row">
          <span role="cell" class="log-time" :title="logTimeFull(l.ts)">{{ logTime(l.ts) }}</span>
          <span role="cell" class="level" :data-level="l.level?.toUpperCase()">{{ l.level }}</span>
          <span role="cell" class="log-logger" :title="l.loggerName">{{ l.loggerName && short(l.loggerName) }}</span>
          <span role="cell" class="log-msg">{{ l.message }}</span>
          <span role="cell" class="inspect">
            <button type="button" title="查看日志详情" :aria-label="'查看第 ' + (i + 1) + ' 条日志详情'"
                    :tabindex="l.rowKey === tabStop ? 0 : -1" @focus="focused = l.rowKey" @blur="focused = undefined"
                    aria-haspopup="dialog" aria-keyshortcuts="ArrowUp ArrowDown Home End"
                    @keydown.up.prevent="moveFocus(i - 1)" @keydown.down.prevent="moveFocus(i + 1)"
                    @keydown.home.prevent="moveFocus(0)" @keydown.end.prevent="moveFocus(logs.filtered.length - 1)"
                    @click="inspect(l, i)"><SymbolIcon name="info" :size="16"/></button>
          </span>
        </div>
      </div>
      <div v-else-if="!logs.error || logs.items.length" class="empty" role="status">
        <SymbolIcon :name="filtering ? 'search' : 'logs'" :size="38"/>
        <h2>{{ !logs.loaded ? '正在读取日志…' : filtering ? '没有匹配的日志' : '暂无日志' }}</h2>
        <button v-if="filtering" type="button" @click="resetFilters">清除筛选</button>
      </div>
    </div>

    <v-dialog v-model="detailOpen" max-width="660" scrollable aria-labelledby="entry-title"
              aria-describedby="entry-privacy" @after-leave="dismissDetail">
      <v-card>
        <v-card-title id="entry-title">日志详情</v-card-title>
        <v-card-subtitle id="entry-privacy" class="privacy">原文可能含私人地址、访问凭据和文件路径，分享前请检查。</v-card-subtitle>
        <v-card-text>
          <pre ref="fullText" tabindex="0" class="entry">{{ entry }}</pre>
        </v-card-text>
        <v-card-actions>
          <v-spacer/>
          <v-btn variant="text" @click="detailOpen = false">关闭</v-btn>
          <v-btn color="primary" :disabled="!entry" :loading="copying" @click="copyEntry">复制日志</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>
  </div>
</template>

<style scoped>
.apl-page.activity {
  container: activity / inline-size;
  display: flex;
  flex-direction: column;
  min-height: 100vh;
  min-height: 100dvh;
  padding-bottom: calc(20px + var(--ani-page-bottom));
}
.actions, .filters, .summary, .sources, .follow, .search {
  display: flex;
  align-items: center;
  gap: 10px;
}
.apl-page-head, .filters { flex: none; }
.actions { gap: 8px; }
.actions [aria-busy="true"] { opacity: .6; }
@media (prefers-reduced-motion: no-preference) {
  .spinning { animation: reload .9s linear infinite; }
}
@keyframes reload { to { transform: rotate(360deg); } }
.load-failure {
  display: flex;
  flex: none;
  align-items: center;
  gap: 12px;
  padding: 6px 14px;
  margin-bottom: 12px;
  border-radius: 12px;
  background: var(--apl-fill);
  font-size: var(--apl-label);
}
.load-failure button {
  margin-left: auto;
  min-height: 36px;
  flex: none;
  color: var(--apl-accent);
  font-weight: 550;
}
.actions .clear { color: var(--apl-danger); }
.search {
  width: clamp(180px, 28cqi, 290px);
  margin-left: auto;
  border-radius: 11px;
  padding-left: 11px;
  gap: 7px;
  color: var(--apl-secondary);
  background: var(--apl-fill);
  font-size: var(--apl-label);
}
.search:focus-within { outline: 2px solid var(--apl-accent); outline-offset: 1px; }
.search input {
  flex: 1;
  min-width: 0;
  height: 36px;
  padding-right: 6px;
  color: var(--apl-text);
  appearance: none;
  outline: none;
}
.search input::-webkit-search-cancel-button { appearance: none; }
.search input::placeholder { color: var(--apl-secondary); opacity: 1; }
.search button, .inspect button {
  display: grid;
  place-items: center;
  width: 36px;
  height: 36px;
  border-radius: 50%;
}
.search button :deep(svg) {
  background: var(--apl-tertiary);
  color: var(--apl-surface);
  padding: 2px;
  box-sizing: content-box;
  border-radius: 50%;
}
.filters {
  flex-wrap: wrap;
  gap: 6px 14px;
  margin-bottom: 14px;
  font-size: var(--apl-label);
}
.filters .apl-segments { flex-wrap: wrap; }
.filters .apl-segments button { white-space: normal; overflow-wrap: anywhere; }
.sources, .summary button, .empty button {
  min-height: 36px;
  gap: 5px;
  color: var(--apl-accent);
  font-weight: 500;
  font-size: var(--apl-label);
}
.sources {
  color: var(--apl-text);
  max-width: min(12rem, 40%);
}
.sources span { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.sources:disabled { color: var(--apl-secondary); }
.source-list { min-width: min(16rem, 85vw); }
.source-list :deep(:is(.v-list-item-title, .v-list-item-subtitle)) {
  display: block;
  white-space: normal;
  overflow-wrap: anywhere;
}
.source-list :deep(.v-list-item__append) { margin-left: 12px; color: var(--apl-accent); }
.summary {
  margin-left: auto;
  gap: 4px 16px;
  flex-wrap: wrap;
  white-space: nowrap;
  font-size: var(--apl-caption);
  font-variant-numeric: tabular-nums;
  color: var(--apl-secondary);
}
.summary .follow { margin-left: auto; }

.log-box {
  --columns: 8.5ch 7ch minmax(14ch, 16%) minmax(0, 1fr) 32px;
  /* 横屏或大字时让页面自然长高，底部导航的留白也随之下移。 */
  flex: 1 0 9rem;
  height: 9rem;
  min-height: 9rem;
  overflow-anchor: none;
  position: relative;
  overflow: auto;
  scrollbar-width: thin;
  overscroll-behavior: contain;
  font-size: var(--apl-caption);
  font-variant-ligatures: none;
  line-height: 1.65;
  scroll-padding-top: 40px;
  border-block: 1px solid var(--apl-separator);
}
.log-line, .headings {
  display: grid;
  grid-template-columns: var(--columns);
  align-items: start;
  column-gap: clamp(10px, 1.5cqi, 22px);
  padding: 8px 4px 8px 10px;
  color: var(--apl-secondary);
}
.headings {
  position: sticky;
  top: 0;
  z-index: 1;
  background-color: var(--apl-grouped);
  border-bottom: 1px solid var(--apl-separator);
}
.headings span { font-family: var(--apl-font); font-weight: 550; }
.log-line {
  user-select: text;
  -webkit-user-select: text;
  overflow-wrap: anywhere;
}
.log-line + .log-line { border-top: 1px solid var(--apl-fill); }
.log-time { font-variant-numeric: tabular-nums; white-space: nowrap; }
.log-logger { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.level { font-weight: 600; }
.level[data-level="INFO"] { color: var(--apl-accent); }
.level[data-level="WARN"] { color: #985000; }
html[data-ani-mode="dark"] .level[data-level="WARN"] { color: #ffb960; }
.level:is([data-level="ERROR"], [data-level="FATAL"]) { color: var(--apl-danger); }
.log-msg, .entry {
  color: var(--apl-text);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  tab-size: 4;
}
.inspect {
  margin-block: -7px;
  justify-self: center;
  align-self: start;
}
.inspect button { color: var(--apl-secondary); }
.inspect button:focus-visible { outline-offset: -2px !important; }
.privacy { white-space: normal; overflow-wrap: anywhere; }
.inspect button:hover, .inspect button:focus-visible { color: var(--apl-accent); }
.entry {
  line-height: 1.7;
  font-size: var(--apl-caption);
  font-variant-ligatures: none;
  user-select: text;
  -webkit-user-select: text;
}
.empty {
  display: grid;
  justify-items: center;
  gap: 10px;
  padding-block: min(12vh, 90px) 10px;
  color: var(--apl-tertiary);
  font-family: var(--apl-font);
}
.empty h2 {
  color: var(--apl-text);
  font-size: var(--apl-section);
  line-height: 1.32;
  font-weight: 650;
}
@media (hover: hover) and (pointer: fine) {
  .log-line:is(:hover, :focus-within) { background: var(--apl-fill); }
}
@container activity (max-width: 42rem) {
  .summary { flex: 1 1 100%; }
  .filters { margin-bottom: 6px; gap: 4px 10px; }
  .log-box { scroll-padding-top: 0; }
  /* 同一条记录的三列元数据在上，整行留给正文，长链接和堆栈不被截断。 */
  .headings {
    position: absolute;
    clip-path: inset(50%);
    width: 1px;
    height: 1px;
    overflow: hidden;
    padding: 0;
    border: none;
  }
  .log-line {
    grid-template-columns: 8.5ch 6ch minmax(0, 1fr) 32px;
    gap: 4px 9px;
    padding: 12px 2px;
  }
  .log-msg { grid-column: 1 / -1; font-size: var(--apl-label); }
  .inspect { grid-row: 1; grid-column: 4; }
}
@container activity (max-width: 32rem) {
  .activity .apl-page-head { margin-bottom: 12px; }
  .actions, .sources { margin-left: auto; }
  .search { order: 1; width: 100%; }
  .filters .apl-segments button { padding-inline: 9px; }
}
@container activity (max-width: 23rem) {
  .filters .apl-segments button { padding-inline: 6px; }
  .summary { gap: 4px 9px; }
  .sources { max-width: 100%; font-size: var(--apl-caption); }
}
@container activity (max-width: 17rem) {
  .log-line { grid-template-columns: 8.5ch minmax(0, 1fr) 32px; }
  .inspect { grid-column: 3; }
  .log-logger { grid-column: 1 / -1; }
}
@media (max-width: 760px), (pointer: coarse) {
  .search input { font-size: max(16px, 1rem); height: 40px; }
  .search button, .inspect button { width: 40px; height: 40px; }
  .inspect { margin-block: -9px; }
  .log-line { padding-right: 5px; }
  .summary button, .sources, .filters .apl-segments button { min-height: 40px; }
}
@media (max-height: 520px) {
  .apl-page.activity { padding-block: max(8px, env(safe-area-inset-top)) calc(8px + var(--ani-page-bottom)); }
  .activity .apl-page-head, .filters { margin-bottom: 6px; }
  .log-box { overscroll-behavior: auto; }
}
</style>
