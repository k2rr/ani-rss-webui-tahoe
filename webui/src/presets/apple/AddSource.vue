<script setup lang="ts">
import Segments from './Segments.vue'
import GlassLayer from './glass/GlassLayer.vue'
import ChoiceMenu from './ChoiceMenu.vue'
import CoverImage from './CoverImage.vue'
import {computed, nextTick, ref, useId, watch} from 'vue'
import {subjectAddress, validFeedAddress} from '@shared/subscription'
import type {BgmInfo} from '@shared/types'
import {useAniStore} from '@/stores/ani'
import {subjectId} from '@/components/ani/sourceCatalog'
import SymbolIcon from './Symbol.vue'

const methods = [
  {id: 'browse', title: '浏览番剧'},
  {id: 'rss', title: '粘贴 RSS'},
  {id: 'search', title: '搜索条目'},
] as const
const details = {
  mikan: {icon: 'calendar', hint: '按播出日查看当季新番'},
  anibt: {icon: 'film', hint: '按季度或番名查找番剧'},
  garden: {icon: 'tv', hint: '浏览本季番剧，选择字幕组'},
}
type Catalog = keyof typeof details
type Method = typeof methods[number]['id']
type View = 'poster' | 'list'

const props = defineProps<{
  sources: readonly {id: Catalog; name: string; ph: string}[]
  busy: boolean
  searchError: string
  readingTitle: string
  results: BgmInfo[]
  lastQuery: string
  coverOf: (item: BgmInfo) => string
  view: View
}>()
const emit = defineEmits<{
  close: []
  browse: [id: Catalog]
  parse: []
  search: []
  cancelSearch: []
  pick: [item: BgmInfo]
  'update:view': [view: View]
}>()
const source = defineModel<Catalog | 'other'>('source', {required: true})
const sourceOptions = computed(() => [
  ...props.sources.map(s => ({key: s.id, label: s.name})),
  {key: 'other' as const, label: '其它 RSS'},
])
const url = defineModel<string>('url', {required: true})
const bgmUrl = defineModel<string>('bgmUrl', {required: true})
const keyword = defineModel<string>('keyword', {required: true})

const uid = useId()
const method = ref<Method>('browse')
const direction = ref('apl-fade-in')
const aniStore = useAniStore()
const subscribed = computed(() => new Set(aniStore.all.map(ani => subjectId(ani.bgmUrl)).filter(Boolean)))
const placeholder = computed(() => props.sources.find(s => s.id === source.value)?.ph || 'https://example.com/feed.xml')
const canParse = computed(() => !!url.value.trim() && (source.value !== 'other' || !!bgmUrl.value.trim()))
const checkRss = ref(false)
const checkBgm = ref(false)
const badRss = computed(() => checkRss.value && !!url.value.trim() && !validFeedAddress(url.value))
const badBgm = computed(() => checkBgm.value && source.value === 'other'
  && !!bgmUrl.value.trim() && !subjectAddress(bgmUrl.value))
watch(source, () => { checkRss.value = checkBgm.value = false })
const searched = computed(() => !!props.lastQuery && keyword.value.trim() === props.lastQuery)
const matches = computed(() => props.results.map(b => ({
  item: b,
  cover: props.coverOf(b),
  title: b.nameCn || b.name || '未命名条目',
  url: b.id && /^\d+$/.test(String(b.id)) ? `https://bgm.tv/subject/${b.id}` : subjectAddress(b.url),
  subscribed: subscribed.value.has(String(b.id)),
})))

// 在「其它 RSS」内查找时保留来源和地址，选中结果只回填表单。
const lookup = ref(false)
const chosenTitle = ref('')
const searchInput = ref<HTMLInputElement>()
const lookupButton = ref<HTMLButtonElement>()

function changeMethod(next: Method) {
  if (next === method.value) return
  emit('cancelSearch')
  direction.value = 'apl-fade-in'
  method.value = next
}

function browse(event: MouseEvent, id: Catalog) {
  // Safari 点击按钮时不自动聚焦，记录准确入口，返回时能在原位置继续。
  if (event.currentTarget instanceof HTMLElement) event.currentTarget.focus({preventScroll: true})
  emit('browse', id)
}

async function toggleLookup(open: boolean) {
  emit('cancelSearch')
  direction.value = open ? 'apl-forward' : 'apl-back'
  lookup.value = open
  await nextTick()
  if (open) searchInput.value?.focus()
  else lookupButton.value?.focus()
}

function escapeLookup(event: KeyboardEvent) {
  if (!lookup.value || event.isComposing) return
  event.stopPropagation()
  event.preventDefault()
  void toggleLookup(false)
}

function choose(hit: typeof matches.value[number]) {
  if (props.busy) return
  if (!lookup.value) return emit('pick', hit.item)
  bgmUrl.value = hit.url
  chosenTitle.value = hit.title
  void toggleLookup(false)
}

function submitSearch() {
  if (!props.busy && keyword.value.trim()) emit('search')
}

function submitRss() {
  if (!canParse.value || props.busy) return
  checkRss.value = checkBgm.value = true
  if (badRss.value || badBgm.value) {
    document.getElementById(uid + (badRss.value ? '-rss' : '-bgm'))?.focus()
    return
  }
  emit('parse')
}
</script>

<template>
  <v-card class="ani-add-card" @keydown.esc="escapeLookup">
    <GlassLayer kind="sheet" :radius="28"/>
    <header class="sheet-header">
      <button v-if="lookup" class="text-action back" type="button" aria-label="返回其它 RSS" @click="toggleLookup(false)">
        <SymbolIcon name="chevron-left" :size="18"/>返回
      </button>
      <h2>{{ lookup ? '查找 Bangumi 条目' : '添加订阅' }}</h2>
      <button class="close" type="button" aria-label="关闭添加订阅" @click="emit('close')">
        <SymbolIcon name="close" :size="18"/>
      </button>
    </header>

    <Segments v-if="!lookup" class="methods" role="group" aria-label="添加方式">
      <button v-for="m in methods" :key="m.id" type="button" :aria-pressed="method === m.id"
              @click="changeMethod(m.id)">
        {{ m.title }}
      </button>
    </Segments>

    <v-card-text :key="lookup ? 'lookup' : method" class="scroll-area" :class="direction">
      <section v-if="method === 'browse'" class="panel" :aria-labelledby="uid + '-sources'">
        <h3 :id="uid + '-sources'">选择番剧来源</h3>
        <div class="rows">
          <button v-for="s in sources" :key="s.id" type="button" aria-haspopup="dialog" class="browse row" @click="browse($event, s.id)">
            <span class="badge" :data-source="s.id"><SymbolIcon :name="details[s.id].icon" :size="21"/></span>
            <span class="copy">
              <strong>{{ s.name }}</strong>
              <span class="secondary">{{ details[s.id].hint }}</span>
            </span>
            <SymbolIcon class="chevron" name="chevron-right" :size="16"/>
          </button>
        </div>
      </section>

      <form v-else-if="method === 'rss' && !lookup" class="panel rss" @submit.prevent="submitRss">
        <div>
          <label :for="uid + '-source'">RSS 来源</label>
          <div class="select">
            <ChoiceMenu :id="uid + '-source'" v-model="source" :options="sourceOptions" label="RSS 来源"/>
            <SymbolIcon class="select-arrow" name="chevron-down" :size="18"/>
          </div>
        </div>
        <div>
          <label :for="uid + '-rss'">RSS 地址</label>
          <textarea :id="uid + '-rss'" v-model="url" :aria-describedby="uid + '-rss-info'"
                    :placeholder="placeholder" class="field" :aria-invalid="badRss" @blur="checkRss = true"
                    rows="3" required inputmode="url"
                    spellcheck="false" autocapitalize="none" autocorrect="off" autocomplete="off"
                    @keydown.meta.enter.prevent="submitRss" @keydown.ctrl.enter.prevent="submitRss"/>
          <p :id="uid + '-rss-info'" class="secondary hint" :class="{invalid: badRss}" role="status">
            {{ badRss ? '请粘贴以 https:// 或 http:// 开头的完整 RSS 地址。' : source === 'other' ? 'Aria2 不支持只提供磁力链接的 RSS。' : '请使用单部番剧的订阅地址，不支持聚合订阅。' }}
          </p>
        </div>
        <div v-if="source === 'other'">
          <div class="field-heading">
            <label :for="uid + '-bgm'">Bangumi 条目地址</label>
            <button ref="lookupButton" class="text-action" type="button" aria-label="查找 Bangumi 条目" @click="toggleLookup(true)">
              <SymbolIcon name="search" :size="16"/>查找
            </button>
          </div>
          <input :id="uid + '-bgm'" v-model="bgmUrl" class="field" :aria-describedby="uid + '-bgm-info'"
                 required inputmode="url" placeholder="https://bgm.tv/subject/123456"
                 spellcheck="false" autocapitalize="none" autocorrect="off" autocomplete="off"
                 :aria-invalid="badBgm" @blur="checkBgm = true" @input="chosenTitle = ''"/>
          <p :id="uid + '-bgm-info'" class="secondary hint" :class="{invalid: badBgm}" role="status">
            {{ badBgm ? '请填写以条目编号结尾的地址，或点「查找」选择条目。' : subjectAddress(bgmUrl) && /[?#]/.test(bgmUrl) ? '将使用 ' + subjectAddress(bgmUrl) : chosenTitle ? '已选择《' + chosenTitle + '》' : '用于识别番名、季度和总集数。' }}
          </p>
        </div>
        <button class="apl-primary parse" type="submit" :disabled="!canParse">解析订阅</button>
      </form>

      <section v-else class="panel search" aria-label="搜索 Bangumi 条目" :aria-busy="busy">
        <form role="search" @submit.prevent="submitSearch">
          <label :for="uid + '-search'">番剧名称</label>
          <div class="query">
            <input :id="uid + '-search'" ref="searchInput" v-model="keyword" type="search" class="field"
                   :aria-describedby="uid + '-search-info'" placeholder="在 Bangumi 搜索" enterkeyhint="search"
                   autocomplete="off"/>
            <button class="apl-primary" type="submit" :disabled="busy || !keyword.trim()">搜索</button>
          </div>
          <p :id="uid + '-search-info'" class="secondary hint">
            {{ lookup ? '选择条目后，将自动填入条目地址。' : '选择条目后，在订阅信息中补充字幕组和 RSS 地址。' }}
          </p>
        </form>

        <div v-if="busy && !readingTitle" role="status" class="empty">
          <v-progress-circular aria-hidden="true" indeterminate color="primary" :size="24" :width="2"/>
          正在搜索 Bangumi…
          <button type="button" class="text-action" @click="emit('cancelSearch')">取消搜索</button>
        </div>
        <div v-else-if="searchError && !searched" class="empty" role="alert">
          <strong>搜索失败</strong>
          <span>{{ searchError }}</span>
          <button type="button" class="text-action" @click="submitSearch">重新搜索</button>
        </div>
        <template v-else-if="searched && matches.length">
          <div v-if="searchError" class="hint invalid" role="alert">{{ searchError }}</div>
          <div class="result-bar">
            <h3 role="status">{{ matches.length }} 个条目</h3>
            <Segments class="views" role="group" aria-label="视图模式">
              <button type="button" aria-label="海报墙模式" title="海报墙" :aria-pressed="view === 'poster'"
                      @click="emit('update:view', 'poster')">
                <SymbolIcon name="grid" :size="18"/>
              </button>
              <button type="button" aria-label="列表模式" title="列表" :aria-pressed="view === 'list'"
                      @click="emit('update:view', 'list')">
                <SymbolIcon name="list" :size="19"/>
              </button>
            </Segments>
          </div>
          <div :key="view" class="apl-fade-in" :class="view === 'list' ? 'rows' : 'posters'">
            <button v-for="hit in matches" :key="hit.item.id ?? hit.url" type="button"
                    :class="view === 'list' ? 'row' : 'poster'" :disabled="lookup ? !hit.url : !hit.item.id"
                    :aria-disabled="busy || undefined"
                    @click="choose(hit)">
              <span class="cover">
                <SymbolIcon name="tv" :size="22"/>
                <CoverImage v-if="hit.cover" :key="hit.cover" proxy :src="hit.cover" alt="" loading="lazy" decoding="async"/>
              </span>
              <span class="copy">
                <strong :title="hit.title">{{ hit.title }}</strong>
                <span v-if="hit.item.name && hit.item.name !== hit.title" class="secondary original" :title="hit.item.name">
                  {{ hit.item.name }}
                </span>
                <span v-if="hit.item.rating?.score || hit.item.date || hit.subscribed" class="secondary metadata">
                  <span v-if="hit.item.rating?.score"><SymbolIcon name="star" :size="13"/>{{ hit.item.rating.score.toFixed(1) }}</span>
                  <time v-if="hit.item.date">{{ hit.item.date }}</time>
                  <span v-if="hit.subscribed"><SymbolIcon name="check" :size="15"/>已订阅</span>
                </span>
              </span>
              <SymbolIcon v-if="view === 'list'" class="chevron" name="chevron-right" :size="16"/>
            </button>
          </div>
        </template>
        <div v-else-if="searched" class="empty" role="status">
          <SymbolIcon name="search" :size="30"/>
          没有找到相关条目，请换个关键词。
        </div>
      </section>
    </v-card-text>
    <div v-if="readingTitle" class="reading" role="status">
      <v-progress-circular aria-hidden="true" indeterminate color="primary" :size="18" :width="2"/>
      <span>正在读取《{{ readingTitle }}》…</span>
      <button type="button" class="text-action" @click="emit('cancelSearch')">取消</button>
    </div>
  </v-card>
</template>

<style scoped>
.sheet-header {
  flex: none;
  display: grid;
  grid-template-columns: minmax(56px, 1fr) auto minmax(56px, 1fr);
  align-items: center;
  min-height: 66px;
  padding: 6px calc(var(--apl-sheet-gutter) - 5px);
}
h2 {
  grid-column: 2;
  text-align: center;
  font-size: 1.125rem;
  font-weight: 600;
  line-height: 1.35;
  overflow-wrap: anywhere;
}
.close {
  grid-column: 3;
  justify-self: end;
  width: 44px;
  height: 44px;
  display: grid;
  place-items: center;
  border-radius: 50%;
  color: var(--apl-secondary);
}
.close::before, .close .apl-symbol { grid-area: 1 / 1; }
.close::before {
  content: "";
  width: 34px;
  height: 34px;
  background: var(--apl-fill);
  border-radius: inherit;
}
.text-action {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 44px;
  gap: 4px;
  color: var(--apl-accent);
  font-size: var(--apl-body);
  font-weight: 500;
  border-radius: 9px;
}
.back { justify-self: start; gap: 1px; }
.methods {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  flex: none;
  align-self: center;
  width: min(560px, 100% - 2 * var(--apl-sheet-gutter));
}
.methods > button {
  padding: 6px 3px;
  min-width: 0;
  min-height: 36px;
  font-size: var(--apl-label);
  line-height: 1.4;
  white-space: normal;
}
.scroll-area {
  --apl-sheet-gap: 24px;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
}
.panel {
  max-width: 560px;
  margin-inline: auto;
  min-height: min(276px, 45dvh);
}
h3, label {
  display: block;
  width: fit-content;
  margin: 0 2px 8px;
  color: var(--apl-text);
  font-size: var(--apl-label);
  font-weight: 550;
  line-height: 1.5;
}
.secondary {
  font-size: var(--apl-caption);
  line-height: 1.45;
  color: var(--apl-secondary);
}
.rows {
  --inset: 16px;
  --gap: 13px;
  background-color: var(--apl-grouped);
  border-radius: 15px;
}
.row {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: center;
  text-align: start;
  gap: var(--gap);
  position: relative;
  width: 100%;
  padding: 12px var(--inset);
  color: var(--apl-text);
  transition: background-color .15s var(--apl-ease);
}
.row:first-child { border-start-start-radius: inherit; border-start-end-radius: inherit; }
.row:last-child { border-end-start-radius: inherit; border-end-end-radius: inherit; }
.row + .row::before {
  content: "";
  position: absolute;
  inset: 0 0 auto calc(var(--inset) + 48px + var(--gap));
  height: 1px;
  background-color: var(--apl-separator);
}
.row.browse { min-height: 82px; }
.row.browse::before { left: calc(var(--inset) + 38px + var(--gap)); }
.badge {
  display: grid;
  place-items: center;
  width: 38px;
  height: 38px;
  border-radius: 10px;
  color: var(--apl-text);
  background: var(--apl-surface);
  box-shadow: 0 0 0 .5px var(--apl-separator);
}
.copy {
  display: flex;
  flex-direction: column;
  min-width: 0;
  gap: 3px;
}
strong {
  font-size: var(--apl-body);
  font-weight: 600;
  line-height: 1.4;
  overflow-wrap: anywhere;
}
.browse strong { font-size: 1rem; }
.chevron { color: var(--apl-tertiary); }

/* 固定标签与控件的距离，辅助说明属于当前控件，下一组重新留出完整间距。 */
.rss { display: flex; flex-direction: column; gap: 24px; }
.field, .select :deep(.choice-trigger) {
  display: block;
  min-width: 0;
  width: 100%;
  min-height: 44px;
  border: none;
  border-radius: 11px;
  padding: 10px 13px;
  background: var(--apl-fill);
  color: var(--apl-text);
  font-size: var(--apl-body);
  line-height: 1.5;
  caret-color: var(--apl-accent);
  transition: box-shadow .15s var(--apl-ease);
  appearance: none;
  -webkit-appearance: none;
}
.field::placeholder { color: var(--apl-secondary); opacity: 1; }
.field:focus, .select :deep(.choice-trigger:focus) {
  outline: none;
  box-shadow: inset 0 0 0 1px var(--apl-accent), 0 0 0 3px color-mix(in srgb, var(--apl-accent) 20%, transparent);
}
.select { position: relative; }
.select :deep(.choice-trigger) { padding-inline-end: 44px; cursor: pointer; text-align: start; }
.select :deep(option) { background: var(--apl-surface); color: var(--apl-text); }
.select-arrow {
  position: absolute;
  inset-inline-end: 13px;
  top: 50%;
  translate: 0 -50%;
  pointer-events: none;
  color: var(--apl-secondary);
}
textarea.field {
  min-height: 92px;
  max-height: 224px;
  resize: vertical;
  field-sizing: content;
  overflow-wrap: anywhere;
}
.hint { margin: 7px 2px 0; }
.hint.invalid { color: var(--apl-danger); font-size: var(--apl-caption); }
.field[aria-invalid="true"] { box-shadow: inset 0 0 0 1.5px var(--apl-danger); }
.field-heading, .result-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 8px;
}
.field-heading label, .result-bar h3 { margin-bottom: 0; }
.field-heading .text-action {
  flex: none;
  margin: -11px -4px -8px 0;
  padding-inline: 6px;
  font-size: var(--apl-label);
}
.panel .apl-primary { min-height: 44px; font-size: var(--apl-body); }
.parse { min-width: 110px; align-self: flex-end; }

/* 一套结果内容在列表和海报间切换，海报加载失败时保留占位图。 */
.query { display: flex; gap: 12px; }
.query .field { flex: 1; }
.result-bar { margin-top: 22px; margin-bottom: 12px; }
.views > button { min-width: 44px; min-height: 36px; padding-inline: 8px; }
.empty {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 12px;
  flex-direction: column;
  min-height: 160px;
  text-align: center;
  color: var(--apl-secondary);
  font-size: var(--apl-label);
}
.reading {
  flex: none;
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: center;
  gap: 10px;
  padding: 6px var(--apl-sheet-gutter);
  border-top: 1px solid var(--apl-separator);
  font-size: var(--apl-label);
}
.reading > span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.reading > button { min-width: 44px; }
.posters {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(118px, 100%), 1fr));
  gap: 20px 14px;
  align-items: start;
}
.poster {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 9px;
  min-width: 0;
  width: 100%;
  border-radius: 10px;
  text-align: start;
  color: var(--apl-text);
}
.cover {
  position: relative;
  display: grid;
  place-items: center;
  width: 48px;
  aspect-ratio: 2 / 3;
  border-radius: 7px;
  background: var(--apl-fill);
  color: var(--apl-tertiary);
  overflow: hidden;
}
.cover img {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.poster .cover { width: 100%; border-radius: 10px; }
.poster .cover img { transition: transform var(--m-dur-slow) var(--apl-settle); }
.poster strong {
  font-size: var(--apl-label);
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.original {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.metadata {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 2px 8px;
  font-variant-numeric: tabular-nums;
}
.metadata span { display: inline-flex; align-items: center; gap: 3px; }
.poster .secondary { font-size: var(--apl-footnote); }
.text-action:active, .close:active, .poster:active { opacity: .56; }
.row:enabled:active { background-color: var(--apl-fill); }
@media (hover: hover) {
  .text-action:hover, .close:hover { color: var(--apl-text); }
  .row:enabled:hover { background-color: var(--apl-fill); }
  .poster:enabled:hover strong { color: var(--apl-accent); }
  .poster:enabled:hover .cover img { transform: scale(1.03); }
}
@media (max-width: 760px), (pointer: coarse) {
  .field, .select :deep(.choice-trigger) { font-size: max(16px, 1rem); }
  .methods > button, .views > button { min-height: 44px; }
}
@media (prefers-reduced-motion: reduce) {
  .row, .field, .select :deep(.choice-trigger), .poster .cover img { transition: none; }
  .poster:enabled:hover .cover img { transform: none; }
}
@media (max-width: 600px) {
  .sheet-header { min-height: 60px; }
  .scroll-area { --apl-sheet-gap: 20px; }
  .rss { gap: 22px; }
  .parse { align-self: stretch; }
  .rows { --inset: 13px; --gap: 11px; }
}
@media (max-width: 380px) {
  .rows { --inset: 11px; --gap: 9px; }
  .query { gap: 9px; }
  .posters { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px 12px; }
}
@media (max-height: 480px) {
  .sheet-header { min-height: 52px; padding-block: 4px; }
  .scroll-area { --apl-sheet-gap: 16px; }
  .rss { gap: 20px; }
}
@media (prefers-contrast: more), (forced-colors: active) {
  .field, .select :deep(.choice-trigger) { outline: 1px solid currentColor; }
  .field:focus, .select :deep(.choice-trigger:focus) { outline: 2px solid var(--apl-accent); }
}
</style>
