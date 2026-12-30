<script setup lang="ts">
import {computed, defineAsyncComponent, onBeforeUnmount, ref, shallowRef, watch} from 'vue'
import {subjectAddress} from '@shared/subscription'
import {collectionPath, collectionSubgroup, currentCollection, reviewCollection, verifyCollection, type CollectionReview} from '@shared/collection'
import {checkMagnetTask, type ResolvedMagnet} from '@shared/collectionMagnet'
import {useAuthStore} from '@/stores/auth'
import {useReturnFocus} from '@/composables/useReturnFocus'
import {copyPreviewText} from './copyPreviewText'
import {useSheetDisplay} from '@/composables/useSheetDisplay'
import type {Ani, BgmInfo, CollectionInfo} from '@shared/types'
import * as api from '@shared/api'
import {useUiStore} from '@/stores/ui'
import {pickedFile} from '@/composables/pickedFile'

const apple = __PRESET__ === 'apple'
const CollectionSetup = __PRESET__ === 'apple'
    ? defineAsyncComponent(() => import('@/presets/apple/CollectionSetup.vue'))
    : null
const CollectionFiles = __PRESET__ === 'apple'
    ? defineAsyncComponent(() => import('@/presets/apple/CollectionFiles.vue'))
    : null

const model = defineModel<boolean>({required: true})

const emit = defineEmits<{closed: []}>()
const ui = useUiStore()
const auth = useAuthStore()
const downloader = ref('')
const readingTool = ref(false)
const supported = computed(() => downloader.value === 'qBittorrent' && !readingTool.value)
let reading: AbortController | undefined

// 设置页可能有未保存的改动。只取服务器上的下载器类型，避免重新加载全局表单。
async function readTool(controller: AbortController) {
  const timer = setTimeout(() => controller.abort(), 6000)
  try {
    const value = await api.currentDownloadTool(controller.signal)
    return controller.signal.aborted ? '' : value
  } catch {
    return ''
  } finally {
    clearTimeout(timer)
  }
}
async function refreshTool() {
  if (!model.value || locked.value || reading) return
  const sameSession = auth.captureSession()
  if (!sameSession()) {
    downloader.value = ''
    return
  }
  const controller = reading = new AbortController()
  readingTool.value = true
  const next = await readTool(controller)
  if (reading !== controller) return
  reading = undefined
  downloader.value = sameSession() ? next : ''
  readingTool.value = false
}
const {fullscreen} = useSheetDisplay()

/*
 * 合集默认排除的东西：特典目录、字体、无字幕 OP/ED、迷你动画。
 * 抄的是上游 CollectionView 选完 Bangumi 条目之后写死的那两条，
 * 不是订阅用的那套（720p / 合集 / 特别篇）—— 合集里那几条会把整包过滤光。
 */
const COLLECTION_EXCLUDE = ['^(SPs?|CDs|Scans|PV|menu)/', 'Fonts|NCED|NCOP|迷你动画']

/**
 * 一份「什么都填好了」的空订阅。
 *
 * 不能只给 {} —— 后端 CollectionService.preview() 里是直接
 * `exclude.isEmpty()` / `match.isEmpty()` / `if (globalExclude)` 这么用的，
 * 三个都不判空，少一个就是
 * `Cannot invoke "java.util.List.isEmpty()" because "exclude" is null`，
 * 而预览、开始下载、识别字幕组全都要走 preview()，等于整个合集功能都用不了。
 * 上游没这问题只是因为它的种子上传藏在「选完条目」后面，条目一到手就把这些字段填上了；
 * 我们这边允许先传种子，那默认值就得自己备齐。
 *
 * 每次现造一个，不要共用一份常量：里面几个数组会被就地改。
 */
function blankAni(): Ani {
  return {
    title: '', subgroup: '', season: 1, offset: 0,
    match: [], exclude: [...COLLECTION_EXCLUDE], globalExclude: true,
    // 日期给今天而不是空串：重命名模板里的 ${year} 要从这儿取
    releaseDate: new Date().toISOString().slice(0, 10),
    ova: false, enable: true, omit: true, downloadNew: false, notDownload: [],
    currentEpisodeNumber: 0, totalEpisodeNumber: 0, score: 0,
    themoviedbName: '', standbyRssList: [],
    customDownloadPath: false, customDownloadPathTemplate: '',
    customEpisode: false, customEpisodeStr: '', customEpisodeGroupIndex: 0,
    customRenameTemplateEnable: false, customRenameTemplate: '',
    customTagsEnable: false, customTags: [],
    customPriorityKeywordsEnable: false, customPriorityKeywords: [],
    customUploadEnable: false, customUploadPathTarget: '',
    customCompleted: false, customCompletedPathTemplate: '',
    completed: false, message: true, upload: false, procrastinating: false,
  }
}

const busy = ref('')
const files = ref<File | File[] | null>(null)
const source = ref<'file' | 'magnet'>('file')
const magnet = shallowRef<ResolvedMagnet>()
let sourceSession: (() => boolean) | undefined
let needsMagnetGroup = false
let checking: AbortController | undefined
const previewError = ref('')
const lookupNote = ref('')
const formError = ref('')
const startError = ref('')
const review = shallowRef<CollectionReview>()
const preview = computed(() => review.value?.items ?? [])
const count = computed(() => '匹配 ' + preview.value.length + ' 个文件' + (review.value?.episodes ? ' · ' + review.value.episodes + ' 集' : ''))
const previewTrigger = ref<{ $el: HTMLButtonElement }>()
const submitting = computed(() => busy.value === 'start')
const locked = computed(() => submitting.value || busy.value === 'verify')
const location = ref('')
let generation = 0
let automaticGroup = ''
function begin(operation: string) {
  formError.value = ''
  busy.value = operation
  return ++generation
}
function finish(ticket: number) {
  if (ticket === generation) busy.value = ''
}
// 交给宿主的始终是同一份 Base64 种子。磁力原文只存在于独立输入框和解析请求中。
const data = ref<CollectionInfo>({torrent: '', ani: blankAni(), bgmInfo: {}})
const hasSubject = computed(() => !!subjectAddress(data.value.ani?.bgmUrl))
const choosingSubject = ref(false)
const canUseSubject = computed(() => hasSubject.value && !choosingSubject.value)
const canStart = computed(() => !!review.value && !review.value.issue && canUseSubject.value &&
    supported.value && !busy.value && currentCollection(data.value, review.value))
const keyword = ref('')
const results = ref<BgmInfo[]>([])

/** 预览单开一个窗口：一包合集动辄几十个文件，接在表单下面只能一直往下滚 */
const previewOpen = ref(false)

/* 从预览结果的文件名里认字幕组（上游预览框也是这么认的），和当前填的不一样就提示换 */
const detected = computed(() => {
  const sub = collectionSubgroup(preview.value)
  return sub && sub !== data.value.ani?.subgroup ? sub : ''
})

/**
 * 种子读成 base64。
 *
 * 以前是丢给后端 `api/upload?type=getBase64` 换的，但那个 type 开关在上游 3.2.18 之后的
 * 重构里删掉了，改成另一个端点 /api/uploadAndReadToBase64 —— 跟着换就得按后端版本分叉，
 * 老版本上没有那个端点。而合集要的只是那串 base64，文件根本不用上服务器：
 * 浏览器自己读完事，少一跳往返，也就不用管后端是哪一版。
 */
const toBase64 = (f: File) => new Promise<string>((resolve, reject) => {
  const r = new FileReader()
  r.onerror = () => reject(r.error ?? new Error('读取失败'))
  // readAsDataURL 回的是 `data:...;base64,xxxx`，后端只要逗号后面那截
  r.onload = () => resolve(String(r.result).split(',')[1] ?? '')
  r.readAsDataURL(f)
})

function discardSource() {
  files.value = null
  magnet.value = undefined
  sourceSession = undefined
  needsMagnetGroup = false
  location.value = ''
  data.value.torrent = ''
  review.value = undefined
}

function clearTorrent() {
  // 获取元数据的同时可以继续搜索或选择番剧。
  if (!['search', 'pick', 'bgm', 'tmdb', 'fillPath', 'path'].includes(busy.value)) stopPending()
  discardSource()
  previewOpen.value = false
  previewError.value = startError.value = formError.value = ''
  if (automaticGroup && data.value.ani?.subgroup === automaticGroup) data.value.ani.subgroup = ''
  automaticGroup = ''
}

function switchSource(next: 'file' | 'magnet') {
  if (source.value === next || locked.value || !model.value) return
  clearTorrent()
  source.value = next
}

function onMagnet(result?: ResolvedMagnet) {
  if (locked.value || !model.value || source.value !== 'magnet') return
  clearTorrent()
  if (!result || !supported.value) return
  magnet.value = result
  sourceSession = auth.captureSession()
  data.value.torrent = result.torrent
  needsMagnetGroup = true
}

// 磁力解析与条目、标题和路径查询可以并行。等这些操作结束后，按最新表单识别一次。
watch([magnet, canUseSubject, busy], async ([result, selected, operation]) => {
  if (!result || !needsMagnetGroup || !selected || operation || !model.value) return
  const ticket = begin('group')
  try {
    await guessSubgroup(ticket)
  } finally {
    finish(ticket)
  }
})

async function onPick(picked: File | File[] | null) {
  if (locked.value || !model.value || source.value !== 'file') return
  clearTorrent()
  const f = pickedFile(picked)
  if (!f) return
  if (!f.name.toLowerCase().endsWith('.torrent') || !f.size) {
    formError.value = '请选择非空的 .torrent 文件'
    return
  }
  files.value = picked
  sourceSession = auth.captureSession()
  const ticket = begin('upload')
  try {
    const encoded = await toBase64(f)
    if (ticket !== generation) return
    checkSession()
    if (!encoded) throw new Error()
    data.value.torrent = encoded
    await guessSubgroup(ticket)
  } catch {
    if (ticket !== generation) return
    formError.value = sourceSession?.() ? '种子读取失败，请重新选择文件' : changedLogin()
    discardSource()
  } finally {
    finish(ticket)
  }
}

async function guessSubgroup(ticket: number) {
  const previous = data.value.ani?.subgroup
  if (!canUseSubject.value || !data.value.torrent) return
  needsMagnetGroup = false
  if (previous && previous !== '未知字幕组' && previous !== automaticGroup) return
  busy.value = 'group'
  try {
    checkSession()
    const sub = await api.getCollectionSubgroup(data.value)
    checkSession()
    if (!sub || ticket !== generation || data.value.ani?.subgroup !== previous) return
    automaticGroup = sub
    data.value.ani = {...data.value.ani, subgroup: sub}
    if (sub === '未知字幕组') ui.info('没有识别出字幕组，可手动填写')
  } catch {
    if (ticket !== generation) return
    if (!discardIfSessionChanged()) ui.warn('没有识别出字幕组，可手动填写')
  }
}

function stopPending() {
  checking?.abort()
  checking = undefined
  generation++
  busy.value = ''
}
function clearResults() {
  results.value = []
  lookupNote.value = ''
  if (busy.value === 'search' || busy.value === 'pick' ||
    (choosingSubject.value && ['group', 'path', 'fillPath', 'bgm', 'tmdb'].includes(busy.value))) stopPending()
}
watch([keyword, choosingSubject], clearResults, {flush: 'sync'})

async function search() {
  const term = keyword.value.trim()
  if (!term || busy.value || !model.value) return
  const ticket = begin('search')
  results.value = []
  try {
    lookupNote.value = ''
    const hits = await api.searchBgm(term, true)
    if (ticket !== generation || keyword.value.trim() !== term) return
    if (!Array.isArray(hits)) throw new Error()
    results.value = hits.filter(b => b?.id != null)
    if (!results.value.length) lookupNote.value = '没有找到条目，请换个名称再试。'
  } catch {
    if (ticket === generation) lookupNote.value = '搜索失败，请检查连接后重新搜索。'
  } finally {
    finish(ticket)
  }
}

async function pick(b: BgmInfo) {
  if (busy.value || !model.value || !results.value.includes(b)) return
  const ticket = begin('pick')
  lookupNote.value = ''
  try {
    const result = await api.getAniBySubjectId(String(b.id), true)
    if (ticket !== generation) return
    const bgmUrl = subjectAddress(result?.bgmUrl) || subjectAddress(b.url) || subjectAddress('https://bgm.tv/subject/' + b.id)
    if (!result || typeof result !== 'object' || !bgmUrl) throw new Error()
    // 同时替换条目与元数据，不能把失败请求的名称混入上一个条目的内容。
    const sub = data.value.ani?.subgroup
    data.value = {...data.value, bgmInfo: b, ani: {
      ...blankAni(), ...result, bgmUrl, subgroup: sub || '未知字幕组',
      customDownloadPath: !!(result.customDownloadPath && result.customDownloadPathTemplate?.trim()),
      customEpisode: !!(result.customEpisode && result.customEpisodeStr?.trim()),
      match: [], exclude: [...COLLECTION_EXCLUDE],
    }}
    if (apple) {
      busy.value = 'subject'
      choosingSubject.value = false
      keyword.value = b.nameCn || b.name || ''
    }
    if (data.value.torrent) await guessSubgroup(ticket)
  } catch {
    if (ticket === generation) lookupNote.value = '未能读取这条番剧信息，请重新选择。'
  } finally {
    finish(ticket)
  }
}

/*
 * 合集的标题 / TMDB 名和普通订阅一样重要：重命名模板和刮削都按它们走，
 * 名字不对，一整季文件全落错地方。上游合集框里挂着「使用 Bangumi」「使用 TMDB」
 * 「获取 TMDB」「下载位置」四颗，我们一颗都没有 —— 只能听天由命。
 */
async function useBgmName() {
  if (busy.value) return
  const ticket = begin('bgm')
  const snapshot = JSON.stringify(data.value.ani)
  try {
    const t = await api.getBgmTitle(data.value.ani ?? {})
    if (ticket !== generation || snapshot !== JSON.stringify(data.value.ani)) return
    if (!t) return ui.warn('没有查到标题')
    data.value.ani = {...data.value.ani, title: t}
    ui.success('已使用 Bangumi 标题')
  } catch {
    if (ticket === generation) ui.warn('未能获取 Bangumi 标题，可重试或手动填写')
  } finally {
    finish(ticket)
  }
}

async function fetchTmdb() {
  if (busy.value) return
  const ticket = begin('tmdb')
  const snapshot = JSON.stringify(data.value.ani)
  try {
    const r = await api.getThemoviedbName(data.value.ani ?? {})
    if (ticket !== generation || snapshot !== JSON.stringify(data.value.ani)) return
    if (!r?.themoviedbName) return ui.warn('没有查到 TMDB 名称')
    data.value.ani = {...data.value.ani, themoviedbName: r.themoviedbName, tmdb: r.tmdb}
    ui.success('已获取 TMDB 名称')
  } catch {
    if (ticket === generation) ui.warn('未能获取 TMDB 名称，可重试或手动填写')
  } finally {
    finish(ticket)
  }
}

// 预览和提交必须使用同一份表单。任何编辑都作废旧清单，恢复原值也要再核对一次。
watch(() => data.value.ani, () => {
  location.value = formError.value = startError.value = ''
  review.value = undefined
  if (busy.value === 'preview' || busy.value === 'verify') {
    stopPending()
    previewError.value = '表单已变化，请重新预览。'
  }
}, {deep: true, flush: 'sync'})
async function showPath() {
  if (busy.value) return
  const ticket = begin('path')
  const snapshot = JSON.stringify(data.value.ani)
  location.value = ''
  try {
    const r = await api.downloadPath(data.value.ani ?? {})
    if (ticket === generation && snapshot === JSON.stringify(data.value.ani)) {
      location.value = collectionPath(r.downloadPath)
      if (location.value !== review.value?.payload.ani.customDownloadPathTemplate) review.value = undefined
    }
  } catch {
    if (ticket === generation && snapshot === JSON.stringify(data.value.ani)) {
      review.value = undefined
      formError.value = '未能解析下载位置，请检查路径模板后重试。'
    }
  } finally {
    finish(ticket)
  }
}

/**
 * 填入「不启用自定义路径时会下到哪」，当作改模板的起点。
 *
 * 和 AniEditDialog 一样先把 customDownloadPath 置 false 再算 —— 不置的话
 * 后端会拿你正在编辑的这个模板去算，等于原样返回。
 */
async function fillDownloadPath() {
  if (busy.value) return
  const ticket = begin('fillPath')
  const snapshot = JSON.stringify(data.value.ani)
  try {
    const r = await api.downloadPath({...data.value.ani, customDownloadPath: false})
    if (ticket !== generation || snapshot !== JSON.stringify(data.value.ani)) return
    data.value.ani = {...data.value.ani, customDownloadPathTemplate: collectionPath(r.downloadPath)}
    ui.success('已填入当前的默认位置，改名后请重新核对')
  } catch {
    if (ticket === generation && snapshot === JSON.stringify(data.value.ani)) formError.value = '未能读取默认位置，请重试。'
  } finally {
    finish(ticket)
  }
}

function failure(error: unknown, fallback: string) {
  return error instanceof Error && !(error instanceof TypeError) && error.message ? error.message : fallback
}

function changedLogin() {
  return source.value === 'magnet'
    ? '登录状态已更改，请刷新页面后重新解析磁力链接。'
    : '登录状态已更改，请刷新页面后重新选择种子文件。'
}
function checkSession() {
  if (!sourceSession?.()) throw new Error(changedLogin())
}

// 只在当前操作的错误处理里作废来源，过期响应不能清掉用户刚选的新文件。
function discardIfSessionChanged() {
  if (sourceSession?.()) return ''
  discardSource()
  formError.value = changedLogin()
  return formError.value
}

// 路径请求可能耗时。每次携带种子发送预览前，都要核对选取来源时的会话。
const collectionApi = {
  downloadPath: api.downloadPath,
  ambiguousFiles(torrent: string) {
    return magnet.value?.torrent === torrent ? magnet.value.ambiguousFiles : undefined
  },
  async previewCollection(payload: CollectionInfo) {
    checkSession()
    const items = await api.previewCollection(payload)
    checkSession()
    return items
  },
}

async function doPreview() {
  if (busy.value || !model.value || !canUseSubject.value || !data.value.torrent) return
  const ticket = begin('preview')
  review.value = undefined
  previewError.value = startError.value = ''
  previewOpen.value = true
  const active = () => ticket === generation && model.value && previewOpen.value
  try {
    checkSession()
    const result = await reviewCollection(collectionApi, data.value, active)
    if (!active() || !currentCollection(data.value, result)) return
    checkSession()
    review.value = result
    location.value = result.payload.ani.customDownloadPathTemplate
  } catch (error) {
    if (active()) previewError.value = discardIfSessionChanged() || failure(error, '请检查种子、条目和网络连接。')
  } finally {
    finish(ticket)
  }
}

async function applyDetected() {
  if (busy.value || !detected.value) return
  automaticGroup = detected.value
  data.value.ani = {...data.value.ani, subgroup: detected.value}
  await doPreview()
}

async function start() {
  const checked = review.value
  if (!canStart.value || !checked || !model.value) return
  const ticket = begin('verify')
  const active = () => ticket === generation && model.value && checked === review.value
  startError.value = ''
  try {
    checkSession()
    const payload = await verifyCollection(collectionApi, data.value, checked, active)
    if (!active() || !supported.value || !currentCollection(data.value, checked)) return
    if (source.value === 'magnet') {
      if (!magnet.value || magnet.value.torrent !== payload.torrent) throw new Error('请重新解析磁力链接。')
      checkSession()
      checking = new AbortController()
      await checkMagnetTask(magnet.value.hash, checking.signal)
      if (!active() || !supported.value || !currentCollection(data.value, checked)) return
    }
    checkSession()
    // 下载设置可在另一标签页更改。提交前只读复核，失败时不发送种子、不重试提交。
    checking = new AbortController()
    const tool = await readTool(checking)
    if (!active() || !currentCollection(data.value, checked)) return
    checkSession()
    if (tool !== 'qBittorrent') {
      downloader.value = tool
      throw new Error(tool ? '下载器已变更，请确认使用内置 qBittorrent 后重新预览。'
        : '未能复核下载器，本次未提交。请重新检查下载设置。')
    }
    busy.value = 'start'
    await api.startCollection(payload)
    if (!active()) return
    ui.success('合集下载已提交')
    model.value = false
  } catch (error) {
    if (!active()) return
    const note = submitting.value
      ? '提交结果未确认，任务可能已经创建。请先在 qBittorrent 中核对，避免重复下载。'
      : discardIfSessionChanged() || failure(error, '未能复核下载位置与文件，请重新预览。')
    review.value = undefined
    location.value = ''
    startError.value = note
    if (previewOpen.value) previewError.value = note
  } finally {
    if (ticket === generation) checking = undefined
    finish(ticket)
  }
}

useReturnFocus(() => previewOpen.value)
watch(previewOpen, shown => {
  if (!shown && (busy.value === 'preview' || busy.value === 'verify')) stopPending()
}, {flush: 'sync'})
function afterPreview() {
  if (!model.value || previewOpen.value) return
  if (document.activeElement === document.body) previewTrigger.value?.$el.focus({preventScroll: true})
}
watch(model, (shown, _, cleanup) => {
  if (shown) {
    cleanup(() => {
      reading?.abort()
      reading = undefined
      readingTool.value = false
    })
    void refreshTool()
  } else {
    stopPending()
    previewOpen.value = false
  }
}, {flush: 'sync', immediate: true})
watch([downloader, locked], ([tool, busy]) => {
  if (!busy && tool !== 'qBittorrent' && source.value === 'magnet' && magnet.value) discardSource()
}, {flush: 'sync'})
onBeforeUnmount(stopPending)
function reset() {
  if (model.value) return
  discardSource()
  source.value = 'file'
  automaticGroup = ''
  data.value = {torrent: '', ani: blankAni(), bgmInfo: {}}
  keyword.value = ''
  choosingSubject.value = false
  results.value = []
  previewOpen.value = false
  previewError.value = startError.value = lookupNote.value = formError.value = ''
  emit('closed')
}
</script>

<template>
  <v-dialog v-model="model" :fullscreen="fullscreen" :max-width="apple && fullscreen ? undefined : apple ? 656 : 720" aria-label="合集下载"
            :class="{'apl-step': apple, 'apl-step-away': apple && previewOpen}"
            :persistent="submitting || previewOpen" :retain-focus="!previewOpen" scrollable @after-leave="reset">
    <v-card class="ani-utility-card collection-card" :inert="previewOpen" :class="{'needs-subject': !canUseSubject}">
      <v-card-title class="d-flex align-center">
        合集下载
        <v-spacer/>
        <v-btn icon="mdi-close" aria-label="关闭合集下载" :disabled="busy === 'start'" size="small" variant="text" @click="model = false"/>
      </v-card-title>
      <v-divider/>

      <v-card-text :inert="locked" :class="{'apl-editor-scroll': apple}">
        <CollectionSetup v-if="CollectionSetup" v-model="data.ani!" v-model:keyword="keyword"
                         v-model:searching="choosingSubject"
                         :source="source" :magnet="magnet" :active="model" :locked="locked"
                         :downloader="downloader" :reading-tool="readingTool" @recheck="refreshTool"
                         @source="switchSource" @magnet="onMagnet"
                         :subject="data.bgmInfo" :ready="hasSubject" :busy="busy" :file="pickedFile(files)"
                         :results="results" :note="lookupNote" @default-path="fillDownloadPath" @file="onPick" @pick="pick" @search="search"
                         @bgm="useBgmName" @tmdb="fetchTmdb"/>
        <template v-else>
          <div class="text-caption text-medium-emphasis mb-3">
            选择种子和 Bangumi 条目后，即可预览剧集并提交给 qBittorrent。
          </div>
          <v-file-input
              v-model="files"
              :loading="busy === 'upload'"
              accept=".torrent"
              class="mb-3"
              clearable
              label="合集种子（.torrent）"
              prepend-icon="mdi-file-download-outline"
              show-size
              @update:model-value="onPick"
          />

          <v-text-field
              v-model="keyword"
              :loading="busy === 'search'"
              append-inner-icon="mdi-magnify"
              class="mb-2"
              label="搜索 Bangumi 条目"
              @click:append-inner="search"
              @keyup.enter="search"
          />

          <p v-if="lookupNote" class="text-caption" role="status">{{ lookupNote }}</p>
          <v-list v-if="results.length" class="mb-3" density="compact" max-height="200" style="overflow-y:auto">
            <v-list-item v-for="b in results" :key="b.id" :subtitle="b.date" :title="b.nameCn || b.name"
                         @click="pick(b)">
              <template #prepend>
                <v-avatar rounded size="32">
                  <v-img :src="b.images?.grid || b.images?.small"/>
                </v-avatar>
              </template>
            </v-list-item>
          </v-list>

          <v-alert v-if="data.bgmInfo?.id" class="mb-3" density="compact" type="success" variant="tonal">
            已选条目：{{ data.bgmInfo.nameCn || data.bgmInfo.name }}
          </v-alert>

          <!-- 标题和 TMDB 名决定文件最后落到哪个目录，合集一次就是一整季，错了要全挪 -->
          <v-text-field v-model="data.ani!.title" class="mb-1" label="标题">
            <template #append>
              <v-btn :disabled="!hasSubject" :loading="busy === 'bgm'" size="small" variant="tonal" @click="useBgmName">用 Bangumi 名</v-btn>
              <v-btn :disabled="!data.ani?.themoviedbName || data.ani?.title === data.ani?.themoviedbName"
                     class="ml-2" size="small" variant="tonal"
                     @click="data.ani = {...data.ani, title: data.ani!.themoviedbName}">
                用 TMDB 名
              </v-btn>
            </template>
          </v-text-field>

          <v-text-field v-model="data.ani!.themoviedbName" class="mb-1" label="TMDB">
            <template #append>
              <v-btn :disabled="!hasSubject" :loading="busy === 'tmdb'" size="small" variant="tonal" @click="fetchTmdb">获取</v-btn>
            </template>
          </v-text-field>

          <v-text-field v-model="data.ani!.subgroup" class="mb-3" hint="留空则由后端从种子名推断"
                        label="字幕组" persistent-hint/>
        </template>

        <template v-if="!apple || canUseSubject">

          <!--
            自定义位置和重命名模板。

            合集一次落的是一整季，模板不对就是一整季文件全放错地方、全得手工挪。
            这两项在 blankAni() 里一直有字段、也一直跟着 preview / start 发给后端，
            界面上却没有入口 —— 等于只能吃全局模板，普通订阅能改的这里改不了。
            折进折叠面板而不是平铺：多数合集不用改，但要改的时候必须改得到。
          -->
          <v-expansion-panels v-if="!apple" class="mb-3" multiple variant="accordion">
            <v-expansion-panel title="集数与匹配">
              <template #text>
                <v-text-field v-model.number="data.ani!.season" type="number" min="0" label="季数"/>
                <v-text-field v-model.number="data.ani!.offset" type="number" label="集数偏移"/>
                <v-combobox v-model="data.ani!.match" label="匹配" multiple chips closable-chips/>
                <v-combobox v-model="data.ani!.exclude" label="排除" multiple chips closable-chips/>
                <v-switch v-model="data.ani!.globalExclude" label="全局排除" hide-details/>
                <v-switch v-model="data.ani!.customEpisode" label="自定义集数规则" hide-details/>
                <template v-if="data.ani!.customEpisode">
                  <v-text-field v-model="data.ani!.customEpisodeStr" label="集数正则"/>
                  <v-text-field v-model.number="data.ani!.customEpisodeGroupIndex" type="number" min="0" label="捕获组序号"/>
                </template>
              </template>
            </v-expansion-panel>
            <v-expansion-panel title="自定义位置">
              <template #text>
                <v-switch v-model="data.ani!.customDownloadPath" class="mb-2" color="primary" hide-details
                          label="启用"/>
                <v-text-field v-model="data.ani!.customDownloadPathTemplate"
                              :disabled="!data.ani?.customDownloadPath" label="路径模板"/>
                <div class="d-flex align-center flex-wrap ga-2 mt-3">
                  <v-btn :disabled="!hasSubject || !data.ani?.customDownloadPath" :loading="busy === 'fillPath'" size="small"
                         variant="tonal" @click="fillDownloadPath">
                    填入默认位置
                  </v-btn>
                  <span class="text-caption text-medium-emphasis">最终位置点下面的「下载位置」核对</span>
                </div>
              </template>
            </v-expansion-panel>

            <v-expansion-panel title="重命名模板">
              <template #text>
                <v-switch v-model="data.ani!.customRenameTemplateEnable" class="mb-2" color="primary" hide-details
                          label="启用"/>
                <v-text-field v-model="data.ani!.customRenameTemplate"
                              :disabled="!data.ani?.customRenameTemplateEnable"
                              label="模板" placeholder="${title} S${seasonFormat}E${episodeFormat}"/>
                <a class="text-caption doc-link touch-link"
                   href="https://docs.wushuo.top/config/basic/rename#rename-template"
                   rel="noopener" target="_blank">
                  可用占位符看文档
                  <v-icon icon="mdi-open-in-new" size="12"/>
                </a>
                <!-- 改完直接预览：这一栏的对错在「→ 重命名后」那列一眼能看出来 -->
              </template>
            </v-expansion-panel>
          </v-expansion-panels>

          <div class="d-flex flex-wrap ga-2 my-3">
            <v-btn ref="previewTrigger" v-if="!apple" :disabled="!!busy || !canUseSubject || !data.torrent" :loading="busy === 'preview'" prepend-icon="mdi-eye-outline" variant="tonal" @click="doPreview">
              预览剧集
            </v-btn>
            <v-btn :disabled="!!busy || !hasSubject" :loading="busy === 'path'" prepend-icon="mdi-folder-outline" :variant="apple ? 'text' : 'tonal'" @click="showPath">
              下载位置
            </v-btn>
            <v-btn v-if="location" :disabled="!!busy" variant="text" @click="copyPreviewText(location, '下载位置')">复制位置</v-btn>
          </div>
          <p v-if="location" role="status" class="location">{{ location }}</p>
          <p v-if="review?.issue" class="note error" role="alert">{{ review.issue }}</p>
          <p v-else-if="data.torrent && canUseSubject" class="note" role="status">
            {{ review ? count + '，将提交至 qBittorrent。' : '请先预览剧集，核对文件和位置后再下载。仅支持 qBittorrent。' }}
          </p>
        </template>

        <p v-if="!readingTool && !supported && (!apple || source === 'file')" class="note error" role="alert">
          {{ downloader ? '当前下载器为 ' + downloader + '。请先在设置中切换到 qBittorrent。' : '未能确认下载器，请重试。' }}
          <v-btn variant="text" size="small" @click="refreshTool">重新读取</v-btn>
        </p>
      </v-card-text>

      <v-divider/>
      <p v-if="formError || startError" class="activity note error" role="alert">{{ formError || startError }}</p>
      <p v-else-if="locked" class="activity note" role="status">
        {{ submitting ? '正在提交至 qBittorrent，请稍候…' : '正在复核下载位置与文件…' }}
      </p>
      <v-card-actions class="apl-editor-actions">
        <v-btn v-if="apple" ref="previewTrigger" :disabled="!!busy || !canUseSubject || !data.torrent" :loading="busy === 'preview'"
               variant="text" prepend-icon="mdi-eye-outline" @click="doPreview">预览剧集</v-btn>
        <v-spacer/>
        <v-btn v-if="!apple" :disabled="busy === 'start'" variant="text" @click="model = false">取消</v-btn>
        <v-btn :disabled="!canStart" :loading="locked" color="primary" variant="flat" @click="start">
          开始下载
        </v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>

  <!--
    预览单开一窗。
    一包合集是几十上百个文件，接在表单下面就只能一直往下滚 ——
    要对照的「原名 → 重命名后」在最下面，而字幕组、季、偏移这些一改就得重看的输入框在最上面。
    单开之后表格自己滚，关掉就回到表单，两边都不动位置。
  -->
  <v-dialog v-model="previewOpen" aria-label="合集预览" :fullscreen="fullscreen" :max-width="apple && fullscreen ? undefined : 900"
            :transition="apple ? 'apl-push' : 'dialog-transition'" :persistent="submitting" scrollable @after-leave="afterPreview">
    <v-card class="ani-collection-preview">
      <v-card-title class="d-flex align-center">
        合集预览
        <v-spacer/>
        <v-btn icon="mdi-close" :disabled="submitting" aria-label="关闭合集预览" size="small" variant="text" @click="previewOpen = false"/>
      </v-card-title>
      <v-divider/>

      <v-card-text class="collection-scroll" :inert="locked" :aria-busy="busy === 'preview'">
        <div v-if="review" class="destination apl-fade-in">
          <div>
            <strong>下载位置</strong>
            <p class="location" dir="auto">{{ location }}</p>
          </div>
          <v-btn size="small" icon="mdi-content-copy" aria-label="复制下载位置" variant="text" @click="copyPreviewText(location, '下载位置')"/>
        </div>
        <p v-if="review && !supported" class="note error" role="alert">请在设置中确认当前下载器为 qBittorrent。</p>
        <p v-if="review?.issue && preview.length" class="note error" role="alert">{{ review.issue }}</p>
        <p v-else-if="source === 'file' && review && preview.length && supported" class="note">
          提交前请确认 qBittorrent 中没有相同的下载任务，避免改动已有文件。
        </p>
        <v-alert v-if="detected" class="mb-3" density="compact" type="info" variant="tonal">
          <div class="d-flex align-center ga-2 flex-wrap">
            <span class="group-note">文件名中的字幕组为「{{ detected }}」</span>
            <v-spacer/>
            <v-btn :disabled="!!busy" size="small" variant="tonal" @click="applyDetected">
              改成它
            </v-btn>
          </div>
        </v-alert>

        <div v-if="busy === 'preview'" class="message" role="status">
          <v-progress-circular aria-hidden="true" indeterminate size="25" width="2"/>正在核对位置和文件…
        </div>
        <div v-else-if="previewError" class="message" role="alert">
          <strong>{{ startError ? '未能确认下载' : '未能载入合集预览' }}</strong>
          <p>{{ previewError }}</p>
          <v-btn v-if="data.torrent" variant="text" @click="doPreview">{{ startError ? '重新预览' : '重试' }}</v-btn>
        </div>
        <CollectionFiles v-else-if="CollectionFiles && preview.length" :items="preview" class="apl-fade-in"/>
        <v-table v-else-if="preview.length" density="compact">
          <thead>
          <tr>
            <th style="width:56px">集</th>
            <th>文件 / 重命名后</th>
            <th style="width:96px">大小</th>
          </tr>
          </thead>
          <tbody>
          <tr v-for="(it, i) in preview" :key="i">
            <td>{{ it.episode ?? '—' }}</td>
            <td>
              <div class="text-body-2">{{ it.title }}</div>
              <div v-if="it.reName" class="text-caption text-medium-emphasis">→ {{ it.reName }}</div>
            </td>
            <td class="text-caption">{{ it.formatSize || '—' }}</td>
          </tr>
          </tbody>
        </v-table>

        <div v-else-if="review" class="message" role="status">
          <strong>没有匹配的文件</strong>
          <p>返回检查「{{ apple ? '匹配与排除' : '集数与匹配' }}」中的筛选条件和集数规则，或尝试其他种子。</p>
        </div>
      </v-card-text>

      <v-divider/>
      <v-card-actions>
        <span v-if="review" role="status" class="file-count">{{ count }}</span>
        <v-spacer/>
        <v-btn variant="text" :disabled="submitting" @click="previewOpen = false">{{ apple ? (review && !review.issue ? '完成核对' : '返回调整') : '关闭' }}</v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>

<style scoped>
.note, .message, .file-count { font-size: var(--apl-caption, .83rem); overflow-wrap: anywhere; color: var(--apl-secondary, inherit); }
.note { margin: 10px 4px; line-height: 1.55; }
.activity.note { flex: none; max-height: min(24dvh, 150px); overflow-y: auto;
  margin: 0; padding: 10px var(--apl-sheet-gutter, 16px) 0; }
.error { color: var(--apl-danger, rgb(var(--v-theme-error))); }
.collection-scroll { min-height: min(38dvh, 330px); overscroll-behavior: contain; overflow-wrap: anywhere; }
.group-note { overflow-wrap: anywhere; min-width: 0; }
.destination { display: flex; align-items: center; justify-content: space-between; margin-bottom: 14px; gap: 12px;
  padding: 12px 14px; border-radius: 12px; background: var(--apl-grouped, rgba(var(--v-theme-on-surface), .06)); }
.destination > div { min-width: 0; }
.destination strong { font-size: var(--apl-caption, .83rem); font-weight: 550; color: var(--apl-secondary, inherit); }
.message { display: flex; flex-direction: column; align-items: center; justify-content: center; min-height: 26dvh;
  gap: 10px; text-align: center; padding: 18px 12px; font-size: var(--apl-body, .94rem); }
.message strong { color: var(--apl-text, inherit); font-size: 1.0625rem; }
.file-count { font-variant-numeric: tabular-nums; }

.location { overflow-wrap: anywhere; white-space: pre-wrap; font: 13px/1.6 var(--apl-mono, monospace); user-select: text; }
.doc-link {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    margin-top: 6px;
    color: rgb(var(--v-theme-primary));
    text-decoration: none;
}

.doc-link:hover {
    text-decoration: underline;
}
</style>
