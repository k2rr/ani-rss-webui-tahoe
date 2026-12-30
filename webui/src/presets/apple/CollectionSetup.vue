<script setup lang="ts">
import {computed, nextTick, ref, useId, watch} from 'vue'
import type {Ani, BgmInfo} from '@shared/types'
import {formatSize} from '@shared/format'
import type {ResolvedMagnet} from '@shared/collectionMagnet'
import MagnetInput from './MagnetInput.vue'
import Segments from './Segments.vue'
import CoverImage from './CoverImage.vue'
import DisclosureGroup from './DisclosureGroup.vue'
import FormSwitch from './FormSwitch.vue'
import Reveal from './Reveal.vue'
import LibraryMenu from './LibraryMenu.vue'
import SymbolIcon from './Symbol.vue'

const props = defineProps<{
  subject?: BgmInfo
  ready: boolean
  file?: File
  source: 'file' | 'magnet'
  magnet?: ResolvedMagnet
  active: boolean
  downloader: string
  readingTool: boolean
  locked: boolean
  busy: string
  results: BgmInfo[]
  note: string
}>()
const emit = defineEmits<{
  source: [value: 'file' | 'magnet']
  magnet: [value?: ResolvedMagnet]
  recheck: []
  file: [value: File | null]
  search: []
  pick: [value: BgmInfo]
  bgm: []
  tmdb: []
  defaultPath: []
}>()
const form = defineModel<Ani>({required: true})
const keyword = defineModel<string>('keyword', {required: true})
const uid = useId()
const searching = defineModel<boolean>('searching', {required: true})
const searchBox = ref<HTMLInputElement>()
const filePicker = ref<HTMLInputElement>()
const fileButton = ref<HTMLButtonElement>()
const subjectButton = ref<HTMLButtonElement>()
const brokenCovers = ref(new Set<string>())
const match = ruleLines('match')
const exclude = ruleLines('exclude')
const fixedPath = computed(() => form.value.customDownloadPath && !!form.value.customDownloadPathTemplate?.trim()
    && !form.value.customDownloadPathTemplate.includes('${'))
const rules = computed(() => [
  form.value.match?.filter(Boolean).length && '匹配 ' + form.value.match.filter(Boolean).length,
  form.value.exclude?.filter(Boolean).length && '排除 ' + form.value.exclude.filter(Boolean).length,
  form.value.globalExclude && '全局排除',
].filter(Boolean).join(' · ') || '未筛选')
function ruleLines(field: 'match' | 'exclude') {
  return computed({
    get: () => form.value[field]?.join('\n') ?? '',
    set: (value: string) => { form.value[field] = value ? value.split(/\r?\n/) : [] },
  })
}
function cover(b: BgmInfo) {
  const url = b.images?.grid || b.images?.small || ''
  return !brokenCovers.value.has(url) && /^https?:\/\//i.test(url) ? url : ''
}
function clearFile() {
  emit('file', null)
  fileButton.value?.focus({preventScroll: true})
}
async function chooseFile() {
  emit('source', 'file')
  await nextTick()
  fileButton.value?.focus({preventScroll: true})
  filePicker.value?.click()
}
function cancelChange() {
  searching.value = false
  void nextTick(() => subjectButton.value?.focus({preventScroll: true}))
}
function escapeSearch(event: KeyboardEvent) {
  if (event.isComposing) return event.stopPropagation()
  if (!keyword.value && !searching.value) return
  event.preventDefault()
  event.stopPropagation()
  if (keyword.value) keyword.value = ''
  else cancelChange()
}

const title = computed(() => props.subject?.nameCn || props.subject?.name || form.value.title || '')
const hasTorrent = computed(() => props.source === 'file' ? !!props.file : !!props.magnet)
const titleSources = () => [
  {title: '使用 Bangumi 标题', icon: 'bookmark', run: () => emit('bgm')},
  {title: '使用 TMDB 标题', icon: 'film', disabled: !form.value.themoviedbName || form.value.title === form.value.themoviedbName,
    run: () => { form.value.title = form.value.themoviedbName }},
]
function fileChanged(event: Event) {
  const input = event.currentTarget as HTMLInputElement
  const next = input.files?.[0]
  if (next) emit('file', next)
  input.value = ''
}
async function changeSubject() {
  searching.value = true
  await nextTick()
  searchBox.value?.select()
}
watch(() => props.subject, () => {
  if (props.ready) cancelChange()
})
</script>

<template>
  <h3>来源</h3>
  <div class="content-box">
    <Segments class="method" role="group" aria-label="合集来源">
      <button type="button" :aria-pressed="source === 'file'" @click="emit('source', 'file')">种子文件</button>
      <button type="button" :aria-pressed="source === 'magnet'" @click="emit('source', 'magnet')">磁力链接</button>
    </Segments>
    <MagnetInput v-if="source === 'magnet'" :active="active" :locked="locked" :result="magnet"
                 :downloader="downloader" :reading-tool="readingTool" @recheck="emit('recheck')"
                 @change="emit('magnet', $event)" @choose-file="chooseFile"/>
    <div v-else class="line">
      <input ref="filePicker" hidden type="file" accept=".torrent" @change="fileChanged"/>
      <button ref="fileButton" class="choose" type="button" @click="filePicker?.click()">
        <SymbolIcon name="download" :size="20"/>
        <span v-if="file" class="picked">
          <span class="file-name" dir="auto">{{ file.name }}</span>
          <small>{{ busy === 'upload' ? '正在读取…' : formatSize(file.size) }}</small>
        </span>
        <span v-else class="prompt">选择种子文件</span>
        <small v-if="!file">.torrent</small>
      </button>
      <button v-if="file" class="clear" aria-label="移除种子文件" type="button" @click="clearFile">
        <SymbolIcon name="close-circle" :size="19" filled/>
      </button>
    </div>
    <div v-if="ready && !searching" class="line">
      <button ref="subjectButton" class="choose" type="button" @click="changeSubject">
        <SymbolIcon name="bookmark" :size="20"/>
        <span class="picked"><small>Bangumi 条目</small><span dir="auto">{{ title }}</span></span>
        <span class="link">更换</span>
      </button>
    </div>
    <div v-else class="search" @keydown.esc="searching && ($event.stopPropagation(), cancelChange())">
      <div class="label">
        <label :for="uid + '-search'">Bangumi 条目</label>
        <button v-if="ready" class="link" type="button" @click="cancelChange">取消更换</button>
      </div>
      <form class="search-line" role="search" @submit.prevent="emit('search')">
        <input :id="uid + '-search'" ref="searchBox" v-model="keyword" type="search" enterkeyhint="search"
               aria-label="搜索 Bangumi 条目" @keydown.esc="escapeSearch" placeholder="输入番剧名称" autocomplete="off" spellcheck="false"/>
        <button type="submit" class="link" :disabled="!!busy || !keyword.trim()">
          {{ busy === 'search' ? '搜索中…' : '搜索' }}
        </button>
      </form>
      <small role="status" v-if="note || busy === 'pick' || results.length">{{ note || (busy === 'pick' ? '正在读取条目信息…' : '找到 ' + results.length + ' 个条目') }}</small>
      <div v-if="results.length" class="hits apl-fade-in" role="group" aria-label="搜索结果">
        <button v-for="r in results" :key="r.id" type="button" :disabled="!!busy" @click="emit('pick', r)">
          <span class="cover">
            <CoverImage v-if="cover(r)" proxy :src="cover(r)" loading="lazy" @error="brokenCovers.add($event)"/>
            <SymbolIcon v-else name="film" :size="17"/>
          </span>
          <span>{{ r.nameCn || r.name || '未命名条目' }}<small>{{ [r.date, '#' + r.id].filter(Boolean).join(' · ') }}</small></span>
          <SymbolIcon name="chevron-right" :size="14"/>
        </button>
      </div>
    </div>
  </div>
  <p v-if="(!ready || !hasTorrent) && (source === 'file' || hasTorrent)" class="tip">{{ hasTorrent ? '选择 Bangumi 条目后即可预览。' :
    ready ? '选择种子文件后即可预览。' : '选择种子和 Bangumi 条目后即可预览。' }}合集下载仅支持 qBittorrent。</p>

  <template v-if="ready && !searching">
    <h3>番剧信息</h3>
    <div class="content-box metadata apl-fade-in">
      <div class="field">
        <div class="label">
          <label :for="uid + '-title'">标题</label>
          <LibraryMenu v-slot="{trigger}" :actions="titleSources">
            <button class="link" v-bind="trigger" type="button" :disabled="!!busy">
              {{ busy === 'bgm' ? '获取中…' : '选用标题' }}<SymbolIcon name="chevron-down" :size="14"/>
            </button>
          </LibraryMenu>
        </div>
        <div class="growing" :data-value="form.title">
          <textarea :id="uid + '-title'" v-model="form.title" rows="1" placeholder="番剧名称" required
                    @keydown.enter="!$event.isComposing && $event.preventDefault()"/>
        </div>
      </div>
      <div class="field">
        <div class="label">
          <label :for="uid + '-tmdb'">TMDB 名称</label>
          <button class="link" type="button" :disabled="!!busy" @click="emit('tmdb')">{{ busy === 'tmdb' ? '获取中…' : '按标题获取' }}</button>
        </div>
        <div class="growing" :data-value="form.themoviedbName">
          <textarea :id="uid + '-tmdb'" v-model="form.themoviedbName" rows="1" placeholder="未设置"
                    @keydown.enter="!$event.isComposing && $event.preventDefault()"/>
        </div>
      </div>
      <div class="field">
        <label :for="uid + '-group'">字幕组</label>
        <div class="growing" :data-value="form.subgroup">
          <textarea :id="uid + '-group'" v-model="form.subgroup" rows="1" placeholder="从种子文件识别"
                    @keydown.enter="!$event.isComposing && $event.preventDefault()"/>
        </div>
        <small v-if="busy === 'group'" role="status">正在识别字幕组…</small>
      </div>
      <div v-if="!form.ova" class="pair">
        <label class="field">季数<input v-model.number="form.season" type="number" min="0" step="1"/></label>
        <label class="field">集数偏移<input v-model.number="form.offset" type="number" step="1"/></label>
      </div>
    </div>
    <p v-if="fixedPath" role="status" class="tip">当前使用固定位置，修改标题或季数不会改变目录。</p>

    <h3>下载与文件</h3>
    <section class="options" aria-label="下载与文件">
      <DisclosureGroup title="匹配与排除" icon="funnel" :summary="rules">
        <label class="field">匹配<textarea v-model="match" rows="2" spellcheck="false" placeholder="不限制"/>
          <small>每行一条正则，完整路径需匹配全部规则。</small>
        </label>
        <label class="field">排除<textarea v-model="exclude" rows="3" spellcheck="false" placeholder="不排除"/>
          <small>每行一条正则，匹配任意一条就排除该文件。</small>
        </label>
        <FormSwitch v-model="form.globalExclude" label="同时使用全局排除规则"/>
        <template v-if="!form.ova">
          <FormSwitch v-model="form.customEpisode" label="自定义集数规则"/>
          <Reveal :show="form.customEpisode">
            <div class="dependent">
              <label class="field">集数正则<textarea v-model="form.customEpisodeStr" rows="2" spellcheck="false"/></label>
              <label class="field">捕获组序号<input v-model.number="form.customEpisodeGroupIndex" type="number" step="1" min="0"/>
                <small>0 取完整匹配，1 取第一个括号中的内容。</small></label>
            </div>
          </Reveal>
        </template>
      </DisclosureGroup>
      <DisclosureGroup title="自定义位置" icon="folder" :summary="!form.customDownloadPath ? '使用默认位置' : fixedPath ? '固定位置' : '路径模板'">
        <FormSwitch v-model="form.customDownloadPath" label="自定义下载位置"/>
        <Reveal :show="form.customDownloadPath">
          <div class="dependent">
            <label class="field">路径模板<textarea v-model="form.customDownloadPathTemplate" rows="3" spellcheck="false"/></label>
            <button type="button" class="link" :disabled="!!busy" @click="emit('defaultPath')">
              {{ busy === 'fillPath' ? '正在获取…' : '填入默认位置' }}
            </button>
            <small>填入后将使用当前解析出的固定目录。关闭自定义位置可恢复默认模板。</small>
          </div>
        </Reveal>
      </DisclosureGroup>
      <DisclosureGroup v-if="!form.ova" title="重命名模板" icon="edit" :summary="form.customRenameTemplateEnable ? '自定义' : '使用全局设置'">
        <FormSwitch v-model="form.customRenameTemplateEnable" label="自定义重命名模板"/>
        <Reveal :show="form.customRenameTemplateEnable">
          <label class="field">命名模板<textarea v-model="form.customRenameTemplate" rows="3" spellcheck="false"
              placeholder="${title} S${seasonFormat}E${episodeFormat}"/></label>
        </Reveal>
        <a class="link" href="https://docs.wushuo.top/config/basic/rename#rename-template"
           target="_blank" rel="noopener noreferrer">查看可用占位符<SymbolIcon name="open" :size="15"/></a>
      </DisclosureGroup>
    </section>
    <small v-if="form.ova" class="tip">剧场版按标题命名，可通过匹配与排除筛选不同的文件版本。</small>
  </template>
</template>

<style scoped>
.content-box {
  padding: 0 16px;
  background: var(--apl-surface);
  border-radius: var(--apl-radius);
  color: var(--apl-text);
}
.line, .choose, .label, .link, .clear, .hits button, .search-line {
  display: flex;
  align-items: center;
  gap: 10px;
}
.method { display: flex; width: 100%; margin-top: 14px; }
.method > button { flex: 1 1 50%; min-height: 36px; font-size: var(--apl-label); }
.content-box:has(.method) { display: flow-root; }
.line + .line, .line + .search, .magnet-input + .line, .magnet-input + .search, .hits button + button { border-top: 1px solid var(--apl-separator); }
.line { min-height: 56px; }
.choose { min-width: 0; flex: 1; font-size: var(--apl-body); text-align: start; min-height: 52px; padding-block: 10px; }
.choose > svg, .link, .prompt { color: var(--apl-accent); }
.picked, .prompt, .hits button > span, .search-line input { min-width: 0; flex: 1; }
.picked { display: grid; grid-template-columns: minmax(0, 1fr); gap: 1px; overflow-wrap: anywhere; }
.file-name { white-space: pre-wrap; text-autospace: no-autospace; }
.options { background: var(--apl-surface); border-radius: var(--apl-radius); }
.pair { display: grid; gap: 14px; grid-template-columns: repeat(2, minmax(0, 1fr)); }
.dependent { display: grid; grid-template-columns: minmax(0, 1fr); gap: 10px; }
.dependent button { justify-self: start; }
.options textarea { font-family: var(--apl-mono); font-size: var(--apl-label); resize: vertical; white-space: pre-wrap; }
@media (max-width: 600px) { .options textarea { font-size: 1rem; } }
@media (hover:hover) { .link:enabled:hover, .choose:hover .link { text-decoration: underline; } }
@media (prefers-reduced-motion:no-preference) { button { transition: color .15s, opacity .15s; } }
.clear { justify-content: center; min-width: 38px; min-height: 44px; color: var(--apl-tertiary); margin-right: -8px; }
small, .tip { display: block; color: var(--apl-secondary); font-size: var(--apl-caption); text-wrap: pretty; }
.tip { margin: 8px 12px 0; }
.search { padding: 13px 0 16px; display: grid; gap: 7px; }
.label { justify-content: space-between; }
.label:has(.link) { min-height: 32px; margin-block: -5px -4px; }
.link { font-size: var(--apl-label); font-weight: 500; min-height: 32px; gap: 4px; }
button:disabled { opacity: .45; }
.search-line .link { min-height: 44px; padding-inline: 4px; }
.hits { margin-top: 3px; max-height: 196px; overflow: auto; }
.hits button { width: 100%; min-height: 52px; padding-block: 8px; text-align: start; font-size: var(--apl-body); }
.hits .cover { display: grid; place-items: center; background: var(--apl-fill); width: 34px; height: 46px; flex: none; border-radius: 6px; overflow: hidden; }
.hits img { width: 100%; height: 100%; object-fit: cover; }
.hits button > span { overflow-wrap: anywhere; }
.hits button:focus-visible { outline-offset: -2px !important; }
.hits svg { color: var(--apl-tertiary); }
.metadata { display: grid; gap: 18px; padding-block: 16px; }
.field, .growing, .metadata, .search { grid-template-columns: minmax(0, 1fr); }
.field, .growing { display: grid; gap: 6px; }
label { font-size: var(--apl-label); font-weight: 550; }
input[hidden] { display: none; }
input:not([type="file"]), textarea, .growing::after {
  display: block; min-width: 0; min-height: 44px; width: 100%; background: var(--apl-fill);
  border-radius: 11px; font: 400 1rem/24px var(--apl-font); padding: 10px 13px;
  color: var(--apl-text); border: 0; appearance: none; overflow-wrap: anywhere;
  text-autospace: no-autospace;
}
input:focus, textarea:focus { outline: 2px solid var(--apl-accent); outline-offset: 1px; }
.growing textarea, .growing::after { grid-area: 1 / 1; white-space: pre-wrap; text-wrap: pretty; max-height: 120px; resize: none; }
.growing::after { content: attr(data-value) " "; visibility: hidden; overflow: hidden; }
</style>
