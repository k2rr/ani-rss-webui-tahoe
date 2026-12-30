<script setup lang="ts">
import {computed, nextTick, ref, useId, watch} from 'vue'
import CoverImage from './CoverImage.vue'
import type {Ani} from '@shared/types'
import {useReturnFocus} from '@/composables/useReturnFocus'
import {localResource, matchingResources, type PreviewItem} from './preview'
import DangerConfirm from '@/components/common/DangerConfirm.vue'
import Segments from './Segments.vue'
import SymbolIcon from './Symbol.vue'
import FittedText from './FittedText.vue'
import ResourceRow from './ResourceRow.vue'
import LibraryMenu from './LibraryMenu.vue'
import Reveal from './Reveal.vue'
import {useProgressiveRows} from './progressiveRows'

const props = defineProps<{
  item: Ani
  items: PreviewItem[]
  path: string
  missing: number[]
  blocked: Set<number>
  loading: boolean
  failed: string
  actionError: string
  cacheMoved: boolean
  busy: string
  deferSave: boolean
  canManageCache: boolean
  episodes: number
  hashes: number
}>()
const picked = defineModel<number[]>('picked', {required: true})
const emit = defineEmits<{
  close: []
  reload: []
  copy: [text: string, label: string]
  block: [value: boolean]
  remove: []
}>()

const filter = ref<'all' | 'local' | 'missing'>('all')
const keyword = ref('')
const search = ref<HTMLInputElement>()
const searchTrigger = ref<HTMLButtonElement>()
const selectTrigger = ref<HTMLButtonElement>()
const closeTrigger = ref<HTMLButtonElement>()
const allTrigger = ref<HTMLButtonElement>()
const folderTrigger = ref<HTMLButtonElement>()
const filterBar = ref<HTMLElement>()
const scroll = ref<HTMLElement>()
const selecting = ref(false)
const original = ref(false)
const showFolder = ref(false)
const showMissing = ref(false)
const showSearch = ref(false)
const confirmDeletion = ref(false)
const coverFailed = ref(false)
const folderId = useId()
const promptId = useId()
const title = computed(() => props.item.title || props.item.jpTitle || '未命名订阅')
const image = computed(() => coverFailed.value ? '' : props.item.cover)
const pendingCount = computed(() => props.items.filter(it => it.cacheRequested).length)
const localCount = computed(() => props.items.filter(localResource).length)
const filters = computed(() => [
  {id: 'all', text: '全部', count: props.items.length},
  {id: 'local', text: '有记录', count: localCount.value},
  {id: 'missing', text: '无记录', count: props.items.length - localCount.value - pendingCount.value},
] as const)
const shown = computed(() => matchingResources(props.items, filter.value, keyword.value))
const {shown: displayCount, reset, showAll} =
  useProgressiveRows(() => shown.value.length, '.results .summary', scroll)
const rendered = computed(() => shown.value.slice(0, displayCount.value))
const chosen = computed(() => new Set(picked.value))
const selectedHere = computed(() => shown.value.filter(({i}) => chosen.value.has(i)).map(({i}) => i))
const hidden = computed(() => picked.value.length - selectedHere.value.length)
const allSelected = computed(() => shown.value.length && selectedHere.value.length === shown.value.length)
const selectionText = computed(() => {
  if (!picked.value.length) return '选择资源'
  const affected = props.episodes && props.episodes !== picked.value.length ? ' · ' + props.episodes + ' 集' : ''
  return '已选 ' + picked.value.length + ' 项' + affected
})
const missingText = computed(() => props.missing.length > 3
  ? '可能缺少' + (props.missing.length >= 51 ? '至少 ' : ' ') + props.missing.length + ' 集'
  : '可能缺少第 ' + props.missing.join('、') + ' 集')
const labels = () => [
  {title: '重命名后', icon: original.value ? 'logs' : 'check', run: () => { original.value = false }},
  {title: '原始标题', icon: original.value ? 'check' : 'logs', run: () => { original.value = true }},
]
function toggleAll() {
  if (props.busy) return
  const indices = new Set(shown.value.map(r => r.i))
  picked.value = allSelected.value ? picked.value.filter(i => !indices.has(i)) : [...new Set([...picked.value, ...indices])]
}
function pick(i: number) {
  if (!selecting.value || props.busy) return
  picked.value = chosen.value.has(i) ? picked.value.filter(n => n !== i) : [...picked.value, i]
}
function toggleSelect() {
  if (props.busy) return
  picked.value = []
  selecting.value = !selecting.value
}
function escapeSearch(event: KeyboardEvent) {
  if (!event.isComposing && !keyword.value && !showSearch.value) return
  event.stopPropagation()
  if (event.isComposing) return
  event.preventDefault()
  if (keyword.value) clearSearch()
  else {
    showSearch.value = false
    searchTrigger.value?.focus({preventScroll: true})
  }
}
function escapeSelection(event: KeyboardEvent) {
  if (event.isComposing || confirmDeletion.value || props.busy || !selecting.value) return
  event.stopPropagation()
  toggleSelect()
  selectTrigger.value?.focus({preventScroll: true})
}
async function toggleSearch() {
  showSearch.value = !showSearch.value
  if (!showSearch.value) keyword.value = ''
  else {
    await nextTick()
    search.value?.focus()
  }
}
function clearSearch() {
  keyword.value = ''
  search.value?.focus()
}
function changeRule(block: boolean) {
  if (!props.busy && props.episodes && !hidden.value) emit('block', block)
}
function remove() {
  if (props.busy || !props.canManageCache || !props.hashes || hidden.value) return
  confirmDeletion.value = false
  emit('remove')
}
function keepVisible() {
  if (props.busy) return
  picked.value = selectedHere.value
  const trigger = allTrigger.value
  const target = trigger && !trigger.disabled ? trigger : selectTrigger.value
  target?.focus({preventScroll: true})
}
function reload() {
  closeTrigger.value?.focus({preventScroll: true})
  emit('reload')
}
function resetFilters() {
  keyword.value = ''
  filter.value = 'all'
  void nextTick(() => filterBar.value?.querySelector('button')?.focus({preventScroll: true}))
}
watch([filter, keyword], () => {
  reset()
  // 过滤时回到结果开头，并保留外层窗口位置。
  if (scroll.value) scroll.value.scrollTop = 0
})
watch(() => props.items, () => {
  reset()
  selecting.value = showFolder.value = showMissing.value = showSearch.value = false
  keyword.value = ''
  filter.value = 'all'
  picked.value = []
})
watch(() => props.canManageCache, can => { if (!can) confirmDeletion.value = false })
watch(pendingCount, count => {
  if (count) {
    filter.value = 'all'
    keyword.value = ''
    selecting.value = false
    if (scroll.value) scroll.value.scrollTop = 0
    void nextTick(() => selectTrigger.value?.focus({preventScroll: true}))
  }
})
useReturnFocus(() => confirmDeletion.value)
</script>

<template>
  <v-card class="resource-sheet" @keydown.esc="escapeSelection" :aria-busy="loading || !!busy"
          :style="{'--rows': Math.min(8, items.length)}">
    <header class="sheet-toolbar">
      <button v-if="deferSave" ref="closeTrigger" type="button" class="back" :disabled="!!busy" aria-label="返回订阅表单" @click="emit('close')">
        <SymbolIcon name="chevron-left" :size="19"/>返回
      </button>
      <button v-else ref="closeTrigger" type="button" class="apl-icon-btn close" aria-label="关闭预览" :disabled="!!busy" @click="emit('close')">
        <SymbolIcon name="close" :size="17"/>
      </button>
      <h2 aria-live="polite">{{ selecting ? selectionText : '订阅预览' }}</h2>
      <button ref="selectTrigger" v-if="!failed && items.length" class="action" type="button" :class="{finish: selecting}"
              :disabled="!!busy || loading" @click="toggleSelect">{{ selecting ? '完成' : '选择' }}</button>
    </header>

    <div class="resource-scroll" ref="scroll" role="region" tabindex="0" aria-label="订阅信息与匹配文件">
      <section class="overview" aria-label="订阅信息">
        <div class="art">
          <CoverImage v-if="image" :src="image" @error="coverFailed = true"/>
          <SymbolIcon v-else name="film" :size="25"/>
        </div>
        <div class="about">
          <h3 dir="auto">{{ title }}</h3>
          <button v-if="path" ref="folderTrigger" type="button" class="folder" :aria-controls="folderId"
                  :aria-expanded="showFolder" @click="showFolder = !showFolder">
            <SymbolIcon name="folder" :size="16"/>
            <span class="d-sr-only">下载位置</span>
            <FittedText kind="path" :text="path"/>
            <SymbolIcon name="chevron-down" class="arrow" :size="12"/>
          </button>
          <p v-else-if="!loading && !failed" class="muted">未提供下载位置</p>
        </div>
        <button v-if="missing.length" type="button" class="warning" :aria-controls="promptId"
                :aria-expanded="showMissing" @click="showMissing = !showMissing">
          <SymbolIcon name="warning" :size="16"/>{{ missingText }}
          <SymbolIcon name="chevron-down" class="arrow" :size="12"/>
        </button>
      </section>
      <div class="supplement" :id="folderId" :inert="!showFolder" @keydown.esc.stop="showFolder = false; folderTrigger?.focus({preventScroll:true})">
        <Reveal :show="showFolder">
          <div class="extra">
            <div><strong>下载位置</strong><p dir="auto">{{ path }}</p></div>
            <button type="button" class="copy" aria-label="复制下载位置" title="复制下载位置" @click="emit('copy', path, '下载位置')">
              <SymbolIcon name="copy" :size="18"/>
            </button>
          </div>
        </Reveal>
      </div>
      <div class="supplement" :id="promptId" :inert="!showMissing">
        <Reveal :show="showMissing">
          <div class="extra">
            <div><strong>{{ missing.length >= 51 ? '可能缺少的集数（只显示前 51 个）' : '可能缺少的集数' }}</strong><p>第 {{ missing.join('、') }} 集</p>
              <p class="muted">仅检查本次匹配的首尾集之间的整数集号，半集取整数部分。请核对字幕组、匹配规则与集数偏移。</p></div>
          </div>
        </Reveal>
      </div>

      <div v-if="loading" class="message" role="status">
        <v-progress-circular aria-hidden="true" indeterminate width="2" size="24"/><p>正在读取资源…</p>
      </div>
      <div v-else-if="failed" class="message" role="alert">
        <SymbolIcon name="alert-circle" :size="36"/><h3>未能载入预览</h3>
        <p>{{ failed }}</p><p v-if="deferSave">已填写的内容仍在。</p>
        <button class="apl-primary" type="button" @click="reload">重试</button>
      </div>
      <div v-else-if="!items.length" class="message" role="status">
        <SymbolIcon name="search" :size="34"/><h3>没有匹配的资源</h3>
        <p>请检查 RSS 地址和匹配规则。</p>
        <button type="button" class="action" @click="reload">重新载入</button>
      </div>
      <template v-else>
        <div v-if="pendingCount" class="cache-update" role="status">
          <span>{{ pendingCount }} 项待核对。服务未返回删除数量，重新预览可能重建缓存。</span>
          <button type="button" :disabled="!!busy || selecting" @click="reload">重新预览</button>
        </div>
        <div ref="filterBar" class="tools">
          <div class="tools-line">
            <Segments role="group" aria-label="本地记录">
              <button v-for="f in filters" :key="f.id" type="button" :aria-pressed="filter === f.id"
                      :aria-label="f.text + ' ' + f.count"
                      :disabled="!!busy" @click="filter = f.id">
                {{ f.text }} <span class="counter">{{ f.count }}</span>
              </button>
            </Segments>
            <button ref="searchTrigger" class="small-search" :disabled="!!busy" :class="{active: showSearch || keyword}" type="button"
                    aria-label="搜索预览资源" :aria-expanded="showSearch" @click="toggleSearch">
              <SymbolIcon name="search" :size="19"/>
            </button>
          </div>
          <div class="search" :class="{shown: showSearch || keyword}" role="search">
            <SymbolIcon name="search" :size="16"/>
            <input ref="search" v-model="keyword" type="search" :disabled="!!busy" autocomplete="off"
                   aria-label="搜索文件名、字幕组或集数" placeholder="搜索文件名、字幕组或集数"
                   @keydown.esc="escapeSearch"/>
            <button v-if="keyword" type="button" :disabled="!!busy" aria-label="清除搜索" @click="clearSearch">
              <SymbolIcon name="close-circle" filled :size="17"/>
            </button>
          </div>
        </div>
        <p class="record-tip muted">有记录表示发现种子缓存或媒体文件，视频可能尚未下完。</p>
        <div class="column-bar resource-grid">
          <span class="ep-label">集数</span>
          <div class="name-column">
            <LibraryMenu :actions="labels" v-slot="{trigger}">
              <button type="button" class="column-choice" v-bind="trigger"
                      :aria-label="'文件名显示方式，当前为' + (original ? '原始标题' : '重命名后')">
                {{ original ? '原始标题' : '重命名后' }}<SymbolIcon name="chevron-down" :size="12"/>
              </button>
            </LibraryMenu>
            <span v-if="keyword" aria-live="polite" class="found">{{ shown.length }} 项</span>
          </div>
          <span class="state-label">本地状态</span>
          <span class="date-label">发布日期</span>
          <span class="size-label">大小</span>
          <button v-if="selecting" type="button" class="select-all" :disabled="!!busy || !shown.length"
                  :aria-label="(allSelected ? '取消选择当前 ' : '全选当前 ') + shown.length + ' 项'" @click="toggleAll">
            <SymbolIcon :name="allSelected ? 'check-circle' : 'circle'" :filled="!!allSelected" :size="22"/>
          </button>
        </div>
        <ul v-if="shown.length" class="results" aria-label="资源列表">
          <ResourceRow v-for="{it, i} in rendered" :key="i" :item="it" :original="original" :busy="!!busy"
                       :selected="chosen.has(i)" :selecting="selecting"
                       :blocked="it.episode != null && blocked.has(it.episode)" @pick="pick(i)" @copy="(v, l) => emit('copy', v, l)"/>
        </ul>
        <div v-else class="message no-match" role="status">
          <h3>{{ keyword ? '没有符合搜索条件的资源' : filter === 'local' ? '没有带本地记录的资源' : '没有标记为无记录的资源' }}</h3>
          <button class="action" type="button" @click="resetFilters">显示全部</button>
        </div>
        <button v-if="displayCount < shown.length" ref="more" type="button" class="apl-show-remaining"
                @click="showAll">显示其余 {{ shown.length - displayCount }} 项</button>
      </template>
    </div>

    <Transition name="selection">
      <footer v-if="selecting && !loading && !failed" class="selection">
        <p class="action-error" role="alert" v-if="actionError">{{ actionError }}</p>
        <p v-if="cacheMoved && hashes" class="muted scope-note">当前条目与库中的缓存目录不一致，请保存后重新预览。</p>
        <div class="scope">
          <button ref="allTrigger" type="button" :disabled="!!busy || !shown.length" @click="toggleAll">{{ allSelected ? '取消全选' : '全选' }}</button>
          <span v-if="hidden" class="muted" role="status">{{ hidden }} 项在筛选外</span>
          <button v-if="hidden" type="button" :disabled="!!busy" @click="keepVisible">仅保留当前</button>
          <span v-else-if="picked.length && episodes" class="muted">下载规则影响 {{ episodes }} 集的所有版本</span>
          <span v-else class="muted">点选要操作的资源</span>
        </div>
        <div class="commands">
          <button type="button" :disabled="!episodes || !!busy || !!hidden" @click="changeRule(false)">
            {{ busy === 'allow' ? '允许中…' : '允许下载' }}
          </button>
          <button type="button" :disabled="!episodes || !!busy || !!hidden" @click="changeRule(true)">
            {{ busy === 'block' ? '禁止中…' : '禁止下载' }}
          </button>
          <button v-if="canManageCache" type="button" class="delete" aria-label="删除缓存，保留视频和下载任务" :disabled="!hashes || !!busy || !!hidden"
                  @click="confirmDeletion = true">{{ busy === 'torrent' ? '删除中…' : '删除缓存' }}</button>
        </div>
      </footer>
    </Transition>
    <DangerConfirm v-if="canManageCache" v-model="confirmDeletion" title="删除种子缓存？" ok-text="删除缓存"
                   :loading="busy === 'torrent'" @ok="remove">
      本订阅已选 {{ picked.length }} 项，涉及 {{ hashes }} 个可识别的种子。相同标识的资源共用一份缓存。
      <p>保留下载任务和视频。再次预览时可能重新生成缓存。</p>
      <p v-if="deferSave">取消编辑订阅也无法撤销这次删除。</p>
    </DangerConfirm>
  </v-card>
</template>

<style scoped src="./resources.css"></style>
