<script setup lang="ts">
import {computed, ref, useId} from 'vue'
import {formatSize} from '@shared/format'
import {episodeNumber, localResource, mediaFormat, releaseDate, showPreviewRow, type PreviewItem} from './preview'
import FittedText from './FittedText.vue'
import Reveal from './Reveal.vue'
import SymbolIcon from './Symbol.vue'

const props = defineProps<{
  item: PreviewItem
  original: boolean
  blocked: boolean
  selecting: boolean
  selected: boolean
  busy: boolean
}>()
const emit = defineEmits<{pick: []; copy: [value: string, label: string]}>()
const open = ref(false)
const detailsId = useId()
const row = ref<HTMLElement>()
const expanded = computed(() => !props.selecting && open.value)
const local = computed(() => localResource(props.item))
const episode = computed(() => episodeNumber(props.item.episode))
const filename = computed(() => {
  const it = props.item
  return (props.original ? it.title || it.reName : it.reName || it.title) || '未命名资源'
})
const compareName = computed(() => props.original && props.item.reName !== filename.value ? props.item.reName : '')
const date = computed(() => releaseDate(props.item.pubDate))
const size = computed(() => props.item.formatSize || (props.item.length != null ? formatSize(props.item.length) : '—'))
const quality = computed(() => mediaFormat(props.item.title))
const source = computed(() => props.item.master === false ? '备用 RSS' : props.item.master ? '主 RSS' : '未标注来源')
const localState = computed(() => props.item.cacheRequested ? '待核对' : local.value ? props.item.torrentPath ? '有缓存' : '有记录' : '无记录')
const fields = computed(() => {
  const it = props.item
  return [
    {label: '原始标题', value: it.title, copy: true},
    {label: '重命名后', value: it.reName, copy: true},
    {label: '资源来源', value: [it.subgroup, source.value].filter(Boolean).join(' · ')},
    {label: '发布时间', value: it.pubDate ? String(it.pubDate) : ''},
    {label: '下载规则', value: props.blocked ? '禁止下载此集' : '允许下载此集'},
    {label: 'InfoHash', value: it.infoHash, copy: true, mono: true},
    {label: '种子位置', value: it.cacheRequested ? undefined : it.torrentPath, copy: true, mono: true},
    {label: '种子链接', value: it.torrent, copy: true, mono: true},
  ].filter(f => !!f.value)
})

function escape(event: KeyboardEvent) {
  if (!expanded.value) return
  event.stopPropagation()
  collapse()
}

function collapse() {
  open.value = false
  row.value?.focus({preventScroll: true})
  showPreviewRow(row.value, false)
}
function toggle() {
  if (props.selecting) return emit('pick')
  // WebKit 点按不会自动聚焦，Escape 仍应先收起当前资源。
  row.value?.focus({preventScroll: true})
  open.value = !open.value
}
</script>

<template>
  <li class="resource" :class="{expanded, selected}" @keydown.esc="escape">
    <button ref="row" type="button" class="summary resource-grid" :disabled="busy"
            :aria-controls="selecting ? undefined : detailsId" :aria-expanded="selecting ? undefined : expanded"
            :aria-pressed="selecting ? selected : undefined"
            @click="toggle">
      <span class="episode" :class="{wide: episode.length > 3}">
        <span class="sr">集数 </span>{{ episode }}
      </span>
      <span class="file-info">
        <FittedText class="filename" :text="filename"/>
        <span class="resource-meta">
          <template v-if="compareName">
            <SymbolIcon class="rename" name="arrow-right" :size="13"/>
            <span class="sr">重命名后 </span>
            <FittedText :text="compareName"/>
          </template>
          <template v-else>
            <span class="group" :title="item.subgroup">{{ item.subgroup || '未知字幕组' }}</span>
            <span v-if="quality" class="quality">{{ quality }}</span>
          </template>
          <span v-if="item.master === false" class="backup">备用</span>
        </span>
      </span>
      <span class="state">
        <span :class="{done: local}">
          <SymbolIcon :name="local ? 'check-circle' : 'circle'" :filled="local" :size="15"/>{{ localState }}
        </span>
        <span v-if="blocked" class="blocked">禁止下载</span>
      </span>
      <span class="release" :title="item.pubDate">{{ date || '—' }}</span>
      <span class="byte-size">{{ size }}</span>
      <span class="trailing">
        <SymbolIcon v-if="selecting" :name="selected ? 'check-circle' : 'circle'" :size="22" :filled="selected"/>
        <SymbolIcon v-else class="chevron" name="chevron-right" :size="15"/>
      </span>
    </button>

    <div :id="detailsId" :inert="!expanded">
      <Reveal :show="expanded" @revealed="expanded && showPreviewRow(row)">
        <div class="detail">
          <dl>
            <template v-for="f in fields" :key="f.label">
              <dt>{{ f.label }}</dt>
              <dd :class="{mono: f.mono, hash: f.label === 'InfoHash'}">
                <bdi>{{ f.value }}</bdi>
                <button v-if="f.copy && f.value" type="button" class="copy" :aria-label="'复制' + f.label"
                        :title="'复制' + f.label" @click="emit('copy', f.value, f.label)">
                  <SymbolIcon name="copy" :size="17"/>
                </button>
              </dd>
            </template>
          </dl>
          <div class="detail-actions">
            <button type="button" @click="collapse">收起</button>
          </div>
        </div>
      </Reveal>
    </div>
  </li>
</template>

<style scoped>
.resource { position: relative; }
.resource-meta { overflow: hidden; }
@media (prefers-reduced-motion: no-preference) {
  .selected .trailing { animation: apl-fade .16s ease-out; }
}
.resource + .resource::before {
  content: "";
  position: absolute;
  inset: 0 var(--inset) auto calc(var(--inset) + var(--number) + var(--gap));
  height: 1px;
  background: var(--apl-separator);
  transform: scaleY(.66);
}
.summary {
  width: 100%;
  text-align: left;
  min-height: 68px;
  padding-block: 11px;
  font-size: var(--apl-body);
  line-height: 1.4;
  color: inherit;
  transition: background-color 140ms var(--apl-ease);
}
.summary:focus-visible { outline-offset: -3px !important; }
.summary:active { background: var(--apl-fill); }
/* 桌面在 8 行刚好放不下时只收紧上下留白。展开、放大文字和更矮的窗口继续滚动。 */
@container resources (width > 46rem) {
  .summary {
    --room: clamp(60px, (var(--apl-sheet-height, 100dvh) - 19rem) / max(1, var(--rows, 8)), 68px);
    min-height: var(--room);
    padding-block: calc(var(--room) / 2 - 23px);
  }
}
.episode {
  text-align: center;
  color: var(--apl-secondary);
  font-variant-numeric: tabular-nums;
  font-size: 1rem;
  font-weight: 500;
}
.episode.wide { font-size: var(--apl-footnote); overflow-wrap: anywhere; }
.sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
.file-info, .group { min-width: 0; }
.filename { font-weight: 560; line-height: 1.45; }
.resource-meta, .state > span, .trailing, .detail-actions, .detail button {
  display: flex;
  align-items: center;
}
.resource-meta, .state, .release, .byte-size {
  font-size: var(--apl-caption);
  color: var(--apl-secondary);
  white-space: nowrap;
}
.resource-meta { gap: 0; margin-top: 3px; }
.rename { flex: none; margin-right: 5px; }
.group, .quality { text-overflow: ellipsis; overflow: hidden; }
.quality { min-width: 0; flex-shrink: 0; max-width: 60%; }
.quality::before, .backup::before { content: '·'; margin-inline: 6px; color: var(--apl-tertiary); }
.backup { flex: none; }
.state { display: grid; justify-items: start; gap: 3px; }
.state > span { gap: 5px; }
.state .done svg { color: var(--apl-success); }
.state .blocked { color: var(--apl-danger); font-size: var(--apl-footnote); font-weight: 550; }
.byte-size, .release { text-align: end; font-variant-numeric: tabular-nums; text-autospace: no-autospace; }
.byte-size { font-size: var(--apl-label); color: var(--apl-text); }
.trailing { justify-content: center; color: var(--apl-tertiary); }
.chevron { transition: transform .22s var(--apl-ease); }
.expanded .chevron { transform: rotate(90deg); }
.selected .trailing, .expanded .chevron, .detail button { color: var(--apl-accent); }
.resource.selected .summary { background: color-mix(in srgb, var(--apl-accent) 10%, transparent); }
.detail {
  margin: 0 var(--inset) 14px calc(var(--inset) + var(--number) + var(--gap));
  border-radius: 14px;
  background: var(--apl-grouped);
  padding: 15px 17px 6px;
  color: var(--apl-text);
  font-size: var(--apl-label);
}
dl {
  display: grid;
  grid-template-columns: max-content minmax(0, 1fr);
  gap: 9px 22px;
  line-height: 1.52;
}
dt { color: var(--apl-secondary); }
dd { display: flex; gap: 10px; min-width: 0; align-items: flex-start; }
bdi {
  flex: 1 1 auto;
  min-width: 0;
  user-select: text;
  text-autospace: no-autospace;
  overflow-wrap: anywhere;
  white-space: pre-wrap;
  line-break: auto;
}
.mono bdi { font-family: var(--apl-mono); font-size: var(--apl-caption); }
.copy { flex: none; justify-content: center; width: 34px; height: 34px; margin: -6px -7px; border-radius: 9px; }
.detail-actions { gap: 8px; margin-top: 13px; border-top: 1px solid var(--apl-separator); }
.detail-actions button { gap: 6px; min-height: 39px; font-weight: 530; }
.detail-actions button:last-child { margin-left: auto; }
@media (hover: hover) {
  .summary:hover { background-color: color-mix(in srgb, var(--apl-fill) 56%, transparent); }
  .copy:hover { background: var(--apl-fill); }
  .detail-actions button:hover { text-decoration: underline; }
}
@container resources (max-width: 46rem) {
  .release { display: none; }
  .detail { margin-inline: var(--inset); }
}
@container resources (max-width: 35rem) {
  .summary { padding-block: 13px; row-gap: 5px; }
  .episode { grid-column: 1; grid-row: 1 / 3; align-self: start; font-size: var(--apl-body); }
  .file-info { grid-column: 2 / 4; grid-row: 1; }
  .state { grid-column: 2; grid-row: 2; display: flex; flex-wrap: wrap; gap: 5px 10px; }
  .byte-size { grid-column: 3; grid-row: 2; font-size: var(--apl-caption); color: var(--apl-secondary); }
  .trailing { grid-column: 4; grid-row: 1 / 3; }
  .quality { max-width: 64%; }
  .detail { padding: 14px 14px 4px; }
  dl { grid-template-columns: minmax(0, 1fr); gap: 3px; }
  dt { font-size: var(--apl-caption); }
  dd + dt { margin-top: 7px; }
  .hash bdi { flex: 0 1 20.5ch; word-break: break-all; }
  .hash .copy { margin-left: auto; }
  .copy { height: 42px; width: 42px; margin-block: -8px; }
  .detail-actions button { min-height: 45px; }
}
@container resources (max-width: 22rem) {
  .quality { max-width: 48%; }
  .state { font-size: var(--apl-footnote); }
  .state > span { gap: 3px; }
}
</style>
