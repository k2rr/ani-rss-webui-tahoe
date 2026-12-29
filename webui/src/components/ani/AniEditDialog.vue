<script setup lang="ts">
import {computed, defineAsyncComponent, nextTick, onBeforeUnmount, onMounted, ref, watch} from 'vue'
import {useReturnFocus} from '@/composables/useReturnFocus'
import {useSheetDisplay} from '@/composables/useSheetDisplay'
import {VDialog} from 'vuetify/components/VDialog'
import {VCard} from 'vuetify/components/VCard'
import type {Ani} from '@shared/types'
import {canResolveMikan, resolveSubject, subscriptionIssue, subscriptionPayload, type FormIssue} from '@shared/subscription'
import {checkedSubscriptions} from '@shared/pathPreflight'
import {useAniStore} from '@/stores/ani'
import {useConfigStore} from '@/stores/config'
import * as api from '@shared/api'
import type {TmdbGroup} from '@shared/api'
import {useUiStore} from '@/stores/ui'
import StringListField from '@/components/common/StringListField.vue'
import SourceBrowserDialog from './SourceBrowserDialog.vue'
import type {PickedGroup} from './batch'
import PreviewDialog from './PreviewDialog.vue'
import {normRss, sourceConflict, sourceType, type SourceId} from './sourceCatalog'
import AniMoveDialog from './AniMoveDialog.vue'
import AniTaskDialog from './AniTaskDialog.vue'
import type {AniTask} from './aniTasks'

const apple = __PRESET__ === 'apple'
const SubscriptionEditor = __PRESET__ === 'apple'
  ? defineAsyncComponent(() => import('@/presets/apple/SubscriptionEditor.vue'))
  : null

const props = defineProps<{
  item: Ani
  /** 新建模式：不直接调接口，把改好的对象交给调用方去 addAni */
  isNew?: boolean
  /**
   * 只出表单，不出外层的 v-dialog。
   *
   * 「批量添加」那个多标签弹窗要把同一份表单摆在每个标签页里，一层套一层弹窗
   * 会摞成两块遮罩（上游是把 Ani.vue 和 EditAni.vue 拆成两个文件，
   * 这边多一个开关就够，不用再加一层纯转发的组件）。
   */
  embedded?: boolean
  multiple?: boolean
  submitting?: boolean
  submitError?: string
}>()
const emit = defineEmits<{close: []; submit: [Ani]; skip: []; clearError: []; nested: [state: 'step' | 'dialog' | '']}>()

const ani = useAniStore()
const ui = useUiStore()
const config = useConfigStore()
/* 备用 RSS 那一栏要知道全局开关开没开；已经加载过就直接返回，不会重复请求 */
void config.load().catch(() => { /* 请求层显示加载错误 */ })
const {mobile, fullscreen} = useSheetDisplay()

// 单条编辑只改副本。新建队列传来的是该条自己持有的草稿，切换再回来也保留未提交的修改。
const baseline: Ani = JSON.parse(JSON.stringify(props.item))
const form = ref<Ani>(props.embedded && props.isNew ? props.item : JSON.parse(JSON.stringify(baseline)))
const tab = ref('basic')
const saving = ref(false)
/** 勾上后后端会把已下载的文件一并移动到新路径，是破坏性操作，默认关 */
const move = ref(false)

/*
 * 渐进挂载：首帧先挂载弹窗壳、标题栏、标签页、首屏主字段与底部操作栏，
 * 折叠线以下的较重控件（主 RSS / 匹配与排除 Combobox / 底部开关）延至两帧后挂载，
 * 显著压低点击卡片弹框的首帧布局耗时；embedded 模式下直接同步挂载。
 * form 数据在 setup 阶段已完整深拷贝，首帧立刻点保存数据完全不受影响。
 */
const extraReady = ref(apple || Boolean(props.embedded))
const visitedTabs = ref<Record<string, boolean>>({basic: true})
watch(tab, v => {
  visitedTabs.value[v] = true
  if (!extraReady.value) extraReady.value = true
})

let deferRaf1 = 0
let deferRaf2 = 0
let deferTimer: ReturnType<typeof setTimeout> | null = null

onMounted(() => {
  if (extraReady.value) return
  deferRaf1 = requestAnimationFrame(() => {
    deferRaf1 = 0
    deferRaf2 = requestAnimationFrame(() => {
      deferRaf2 = 0
      /* 在弹窗 300ms 渐显过渡中段补齐下半部分表单，兼顾点击首帧极速响应与肉眼无感呈现 */
      deferTimer = setTimeout(() => {
        deferTimer = null
        extraReady.value = true
      }, 100)
    })
  })
})

let mounted = true
onBeforeUnmount(() => {
  mounted = false
  if (deferRaf1) cancelAnimationFrame(deferRaf1)
  if (deferRaf2) cancelAnimationFrame(deferRaf2)
  if (deferTimer !== null) clearTimeout(deferTimer)
})

/* 「其他」下拉菜单按需挂载，避免弹窗打开首帧预先实例化 VMenu / VOverlay */
const moreMenuBtn = ref<{$el: HTMLElement} | null>(null)
const moreMenuLoaded = ref(false)
const moreMenuOpen = ref(false)
function toggleMoreMenu() {
  if (!moreMenuLoaded.value) {
    moreMenuLoaded.value = true
    void nextTick(() => {
      moreMenuOpen.value = true
    })
    return
  }
  moreMenuOpen.value = !moreMenuOpen.value
}

const dialog = ref(true)
let closed = false
function emitCloseOnce() {
  if (closed) return
  closed = true
  emit('close')
}
function close() {
  dialog.value = false
  if (!apple || props.embedded) emitCloseOnce()
}
function onDialogUpdate(v: boolean) {
  dialog.value = v
}
function onAfterLeave() {
  if (!props.embedded) emitCloseOnce()
}

const editor = ref<{focusIssue: (issue: FormIssue) => void; focusField: (key: string) => void}>()
const busy = ref('')
const failure = ref('')
const movePlan = ref<{draft: Ani; snapshot: string}>()
const task = ref<AniTask>()
const locked = computed(() => saving.value || props.submitting || !!movePlan.value || !!task.value)
const live = () => mounted && !closed && dialog.value
const unchanged = (snapshot: string) => live() && snapshot === JSON.stringify(form.value)
watch(form, () => {
  failure.value = ''
  if (props.submitError) emit('clearError')
}, {deep: true})

function flagIssue(issue: FormIssue) {
  if (editor.value) editor.value.focusIssue(issue)
  else {
    extraReady.value = true
    tab.value = issue.field === 'standby' || issue.field === 'standbyOffset' ? 'standby' : 'basic'
    ui.error(issue.message)
  }
}

// 仅在确实缺少地址时查询一次。查询期间若用户改了内容、关闭或切换队列，就不再回填或继续提交。
async function ensureSubject() {
  const snapshot = JSON.stringify(form.value)
  busy.value = 'subject'
  try {
    const address = await resolveSubject(api, form.value)
    if (!unchanged(snapshot)) return false
    if (!address) throw Error('未找到条目地址')
    if (!form.value.bgmUrl?.trim()) form.value.bgmUrl = address
    return true
  } catch {
    if (unchanged(snapshot)) {
      flagIssue({field: 'bgm', message: '无法获取 Bangumi 地址，请手动填写。'})
      failure.value = '无法获取 Bangumi 地址，请在「条目与集数」手动填写。'
    }
    return false
  } finally {
    busy.value = ''
  }
}

async function prepare() {
  if (locked.value || busy.value || !live()) return
  failure.value = ''
  let issue = subscriptionIssue(form.value)
  if (issue?.field === 'bgm' && canResolveMikan(form.value)) {
    if (!await ensureSubject()) return
    issue = subscriptionIssue(form.value)
  }
  if (issue) {
    flagIssue(issue)
    return
  }
  return JSON.parse(JSON.stringify(subscriptionPayload(form.value))) as Ani
}

async function preview() {
  if (await prepare() && live()) previewing.value = true
}

async function save() {
  const value = await prepare()
  if (!value || !live() || locked.value || busy.value) return
  if (props.isNew) return emit('submit', value)
  const snapshot = JSON.stringify(form.value)
  if (move.value) {
    movePlan.value = {draft: value, snapshot}
    return
  }
  saving.value = true
  try {
    await checkedSubscriptions(api, [baseline])
    if (!unchanged(snapshot) || move.value) return
    await ani.update(value)
    if (live()) close()
  } catch (e) {
    if (live()) failure.value = (e as Error)?.message || '无法保存，请核对后重试。'
  } finally {
    saving.value = false
  }
}

function closeMove(saved: boolean) {
  movePlan.value = undefined
  if (saved) close()
}

/*
 * 换字幕组 / 换 RSS：带着这条订阅去对应的番剧站，直接定位到这部番。
 *
 * 上游主 RSS 那一栏下面就挂着 Mikan / AniBT / AnimeGarden 三颗图标按钮，
 * 我们之前一颗都没有 —— 想换个字幕组只能自己去网站上找 RSS 地址粘回来，
 * 比上游还退了一步。
 */
const SOURCES: {id: SourceId; name: string; icon: string}[] = [
  {id: 'mikan', name: 'Mikan', icon: 'mdi-alpha-m-circle-outline'},
  {id: 'anibt', name: 'AniBT', icon: 'mdi-alpha-b-circle-outline'},
  {id: 'garden', name: 'AnimeGarden', icon: 'mdi-flower-outline'},
]

const browsing = ref(false)
const browserMounted = ref(false)
const browseSource = ref<SourceId>('mikan')
/** 挑回来的 RSS 是换主源，还是追加成一条备用源 */
const browseTarget = ref<'main' | 'standby'>('main')

function browse(id: SourceId, target: 'main' | 'standby' = 'main') {
  if (busy.value || locked.value) return
  browseSource.value = id
  browseTarget.value = target
  if (!browserMounted.value) {
    browserMounted.value = true
    void nextTick(() => {
      browsing.value = true
    })
  } else {
    browsing.value = true
  }
}

function returnFromBrowser() {
  if (browsing.value || !live()) return
  const active = document.activeElement
  if (active !== document.body && !active?.closest('.v-overlay:not(.v-overlay--active)')) return
  editor.value?.focusField(browseTarget.value === 'main' ? 'change-source' : 'add-source')
}

type GroupChoice = {url: string; bgmUrl?: string; subgroup?: string; match: string[]; type?: string}

function onPicked(group: GroupChoice) {
  applySources([group])
}

function onPickedMany(list: PickedGroup[]) {
  if (new Set(list.map(g => g.animeKey)).size > 1) return ui.warn('请只选择当前番剧的字幕组。')
  applySources(list)
}

// 先核对整个选择，再一起写入。任何一条不符时保留原草稿和过滤规则。
function applySources(list: GroupChoice[]) {
  if (!list.length || !live() || locked.value || busy.value) return
  const a = form.value
  const conflict = sourceConflict(a, list)
  if (conflict) return ui.warn(conflict)
  const replace = browseTarget.value === 'main'
  const used = new Set((a.standbyRssList ?? []).map(row => normRss(row.url)))
  if (!replace) used.add(normRss(a.url))
  if (list.some(row => used.has(normRss(row.url)))) return ui.warn('该 RSS 已在订阅中，请勿重复添加。')
  const [main] = list
  const extra = replace ? list.slice(1) : list
  const updated = new Set(list.map(g => g.subgroup || ''))
  if (replace) {
    if (a.subgroup && !a.standbyRssList?.some(row => row.label === a.subgroup)) updated.add(a.subgroup)
    if (main.bgmUrl) a.bgmUrl = main.bgmUrl
    a.type = main.type || sourceType(browseSource.value)
    a.url = main.url
    a.subgroup = main.subgroup || ''
  }
  const kept = (a.match ?? []).filter(rule => ![...updated].some(name => rule.startsWith('{{' + name + '}}:')))
  a.match = [...new Set([...kept, ...list.flatMap(g => g.match)])]
  if (extra.length) a.standbyRssList = [...(a.standbyRssList ?? []), ...extra.map(g => newStandby(g.url, g.subgroup))]
  ui.success([replace && '已更换主 RSS', extra.length && '已添加 ' + extra.length + ' 条备用 RSS'].filter(Boolean).join('，'))
}

/* ── 备用 RSS ── */

/*
 * 偏移默认跟主源走，不是 0 —— 上游 plus() 就是 `offset: props.ani.offset`。
 * 备用源播的是同一部番，主源要偏移几集，备用源多半也要；默认 0 等于每加一条都得手改。
 */
const newStandby = (url = '', label = '') => ({label, url, offset: form.value.offset ?? 0})

/** 挂在标签上的条数：不点进这一页也知道配没配、配了几条 */
const standbyCount = computed(() => form.value.standbyRssList?.length ?? 0)

/** 备用源是按顺序往下试的，所以顺序本身是配置项，得能调 */
function moveStandby(i: number, d: -1 | 1) {
  const list = form.value.standbyRssList
  if (!list) return
  const j = i + d
  if (j < 0 || j >= list.length) return
  ;[list[i], list[j]] = [list[j], list[i]]
}

/* ── TMDB ── */

/** TMDB 条目页地址：剧场版走 movie，其余走 tv —— 上游就是按 ova 分的 */
const tmdbUrl = computed(() => {
  const id = tmdbId.value
  return id ? `https://www.themoviedb.org/${form.value.ova ? 'movie' : 'tv'}/${id}` : ''
})

/** 按 TmdbId 反查：番名被改过、或同名番太多时，按标题搜是搜不准的 */
const askTmdbId = ref(false)
const tmdbIdInput = ref('')

const idError = ref('')
const validTmdbId = computed(() => /^[1-9]\d*$/.test(tmdbIdInput.value.trim()))
watch([askTmdbId, tmdbIdInput], () => { idError.value = '' })

async function applyTmdbId() {
  if (!validTmdbId.value || !askTmdbId.value) return
  await pickTmdbName(tmdbIdInput.value.trim())
}

const previewing = ref(false)
const MORE = [
  {key: 'refresh', title: '刷新这一条', subtitle: '使用已保存的订阅设置', icon: 'mdi-refresh'},
  {key: 'scrape', title: '刮削', subtitle: '按当前表单更新媒体信息', icon: 'mdi-image-text'},
  {key: 'scrapeF', title: '强制刮削', subtitle: '可能覆盖已有图片和 NFO 文件', icon: 'mdi-image-sync-outline'},
] as const

async function runMore(key: typeof MORE[number]['key']) {
  if (busy.value || locked.value) return
  if (key !== 'refresh') {
    const draft = await prepare()
    if (draft && live()) task.value = {kind: 'scrape', force: key === 'scrapeF', items: [draft], batch: false, draft: true}
    return
  }
  busy.value = key
  try {
    await ani.refreshOne(baseline)
  } catch {
    if (live()) failure.value = '刷新失败，请稍后重试。'
  } finally {
    busy.value = ''
  }
}

async function pickTmdbName(id?: string) {
  if (busy.value || locked.value) return
  if (!id && !form.value.title?.trim()) return flagIssue({field: 'title', message: '请填写订阅标题'})
  const snapshot = JSON.stringify(form.value)
  const current = () => unchanged(snapshot) && (!id || (askTmdbId.value && tmdbIdInput.value.trim() === id))
  busy.value = 'tmdb'
  try {
    const input = {title: form.value.title?.trim(), ova: !!form.value.ova, tmdbId: id}
    const r = await api.getThemoviedbName(input)
    if (!current()) return
    if (!r?.themoviedbName) throw Error('未查到匹配的 TMDB 条目。')
    const previous = tmdbId.value
    const group = tmdbGroupId.value
    form.value.themoviedbName = r.themoviedbName
    if (r.tmdb) {
      form.value.tmdb = r.tmdb
      if (previous && previous === tmdbId.value && group) tmdbGroupId.value = group
    }
    askTmdbId.value = false
    ui.success('已获取 ' + r.themoviedbName)
  } catch (e) {
    if (!current()) return
    const message = (e as Error)?.message || '未能获取 TMDB 条目。'
    if (id) idError.value = message
    else failure.value = message
  } finally {
    busy.value = ''
  }
}

async function pickBgmTitle() {
  if (busy.value || locked.value || !await ensureSubject()) return
  busy.value = 'bgm'
  const snapshot = JSON.stringify(form.value)
  try {
    const t = await api.getBgmTitle(subscriptionPayload(form.value))
    if (!unchanged(snapshot)) return
    if (t) {
      form.value.title = t
      ui.success('已获取标题')
    } else ui.warn('没有查到标题')
  } catch {
    if (unchanged(snapshot)) failure.value = '未能获取 Bangumi 标题，请检查条目地址。'
  } finally {
    busy.value = ''
  }
}

/*
 * TMDB 剧集组。
 *
 * 原来这儿是个让人手打组 id 的输入框 —— 那串 id 只有 themoviedb.org 的页面地址里有，
 * 谁会去翻。上游是弹一张列表让人挑，每条带「按什么分的、几组、几集」，
 * 挑错组会导致整季集数对不上，这三个数就是用来分辨的。
 *
 * 前置条件是 ani.tmdb.id —— 接口第一行就 Assert.notBlank(tmdb.getId())，
 * 所以没取过 TMDB 时先提示去点「获取」，别让人对着一个空列表猜。
 */
const groups = ref<TmdbGroup[]>([])
const groupOpen = ref(false)
const keepGroup = ref(false)
const keepId = ref(false)
const nested = computed(() => {
  if (browsing.value || previewing.value) return 'step'
  return askTmdbId.value || groupOpen.value || movePlan.value || task.value ? 'dialog' : ''
})
if (apple) {
  if (props.embedded) watch(nested, value => emit('nested', value))
  // 首次打开才挂载，等退场结束再移除弹层。快速重开时不清掉新一轮内容。
  watch(groupOpen, open => { if (open) keepGroup.value = true })
  watch(askTmdbId, open => { if (open) keepId.value = true })
  useReturnFocus(() => askTmdbId.value)
  useReturnFocus(() => groupOpen.value)
  useReturnFocus(() => previewing.value)
  useReturnFocus(() => !!movePlan.value)
  useReturnFocus(() => !!task.value)
}

const tmdbId = computed(() => {
  const t = form.value.tmdb
  return t && typeof t === 'object' ? String((t as {id?: string}).id ?? '') : ''
})

const tmdbGroupId = computed({
  get: () => {
    const t = form.value.tmdb
    return t && typeof t === 'object' ? String((t as {tmdbGroupId?: string}).tmdbGroupId ?? '') : ''
  },
  set: (v: string) => {
    form.value.tmdb = {...(form.value.tmdb as object || {}), tmdbGroupId: v}
  },
})

const groupError = ref('')
let groupRequest = 0
watch(groupOpen, open => {
  if (open) return
  groupRequest++
  if (busy.value === 'group') busy.value = ''
}, {flush: 'sync'})

async function openGroups() {
  if (busy.value || locked.value) return
  if (!tmdbId.value) return ui.warn('请先获取 TMDB 条目，再选择剧集组。')
  const request = ++groupRequest
  const snapshot = JSON.stringify(form.value)
  groups.value = []
  groupError.value = ''
  groupOpen.value = true
  busy.value = 'group'
  try {
    const result = await api.getThemoviedbGroup(form.value)
    if (request !== groupRequest || !live()) return
    if (!unchanged(snapshot) || !Array.isArray(result)) throw Error('剧集组信息已变化，请重新读取。')
    groups.value = result.filter(g => !!g.id)
  } catch (e) {
    if (request === groupRequest && live()) groupError.value = (e as Error)?.message || '未能获取剧集组。'
  } finally {
    if (request === groupRequest) busy.value = ''
  }
}

function pickGroup(g: TmdbGroup) {
  tmdbGroupId.value = g.id ?? ''
  groupOpen.value = false
  ui.success(`已选择剧集组：${g.name ?? g.id}`)
}

/**
 * 算出「不启用自定义路径时会下到哪」，并把结果填进模板框。
 *
 * 上游就是这么做的：算之前先把 customDownloadPath 置 false，拿到的才是全局模板
 * 算出来的真实路径 —— 不置的话后端会拿你正在编辑的这个模板去算，等于原样返回。
 * 填进去而不是弹个提示：这一步的用处是「拿默认路径当起点改」，只给人看等于白算。
 */
async function fillDownloadPath() {
  const value = await prepare()
  if (!value || !live()) return
  busy.value = 'path'
  const snapshot = JSON.stringify(form.value)
  try {
    const r = await api.downloadPath({...value, customDownloadPath: false})
    if (!unchanged(snapshot)) return
    if (!r.downloadPath?.trim() || r.downloadPath.includes('${')) throw Error('默认位置未解析')
    form.value.customDownloadPathTemplate = r.downloadPath
    ui.success('已填入当前的默认下载位置')
  } catch (e) {
    if (unchanged(snapshot)) failure.value = (e as Error)?.message || '未能获取默认下载位置。'
  } finally {
    busy.value = ''
  }
}
</script>

<template>
  <!--
    embedded 时换成一层普通 div：批量添加那个弹窗自己已经是弹窗了，
    再套一层 v-dialog 就是两块遮罩、两层 Esc 处理，点里面那层的背景会把两层一起关掉。

    VDialog 是**显式 import** 进来的，不能写 `:is="'v-dialog'"`：
    这套工程走的是 vite-plugin-vuetify 的 autoImport（模板里静态写到的标签才被换成 import），
    createVuetify 那边一个组件都没全局注册，所以字符串解析不到 —— 结果是
    渲染出一个空的 <v-dialog> 自定义元素，弹窗永远不开，而且控制台一声不响。
  -->
  <component
      :is="embedded ? 'div' : VDialog"
      v-bind="embedded ? {} : {modelValue: dialog, persistent: saving, fullscreen, maxWidth: fullscreen && apple ? undefined : apple ? 656 : 820, scrollable: true, scrollStrategy: apple ? 'block' : 'none', contentClass: 'ani-edit-overlay', onAfterLeave}"
      :class="embedded ? 'ani-form-embedded' : {'apl-step': apple, 'apl-step-away': apple && nested === 'step'}"
      :inert="apple && !embedded && (!!nested || !dialog) || undefined"
      :aria-label="embedded ? undefined : isNew ? '确认订阅信息' : '编辑订阅'"
      @update:model-value="onDialogUpdate"
  >
    <!-- 嵌进批量弹窗时不再套一层 v-card：那是卡里套卡，两层底色两道边（同样要显式 import） -->
    <component :is="embedded ? 'div' : VCard" :class="embedded ? undefined : 'ani-edit-card'">
      <v-card-title v-if="!embedded" class="d-flex align-center">
        <span class="text-truncate">{{ isNew ? '确认订阅信息' : '编辑订阅' }}</span>
        <v-spacer/>
        <v-btn :disabled="saving" aria-label="关闭订阅表单" icon="mdi-close" size="small" variant="text" @click="close"/>
      </v-card-title>

      <v-card-text v-if="SubscriptionEditor" class="apl-editor-scroll" :inert="locked || undefined">
        <SubscriptionEditor ref="editor" v-model="form" v-model:group-id="tmdbGroupId" v-model:move="move"
                            :is-new="isNew" :busy="busy" :sources="SOURCES"
                            :standby-off="config.loaded && !config.config.standbyRss" :tmdb-url="tmdbUrl"
                            @browse="browse" @move-standby="moveStandby"
                            @add-standby="form.standbyRssList = [...(form.standbyRssList || []), newStandby()]"
                            @bgm-title="pickBgmTitle" @tmdb-name="pickTmdbName" @groups="openGroups"
                            @tmdb-id="tmdbIdInput = tmdbId; askTmdbId = true" @default-path="fillDownloadPath"/>
      </v-card-text>

      <template v-else>
      <v-tabs v-model="tab" density="comfortable">
        <v-tab value="basic">基本</v-tab>
        <!--
          备用 RSS 单开一页 —— 上游就是单独一个弹窗，不是塞在主 RSS 底下。
          挤在「基本」页里的时候，主源那一栏和备用源那一整片中间没有任何分界，
          翻到一半分不清正在配的是哪一个；而它自己又是「一行四个控件 + 三颗图标」
          的重控件，一条就顶掉半屏，把下面的日期、季、集数偏移全推到看不见的地方。
          条数挂在标签上，不点进来也知道配没配、配了几条。
        -->
        <v-tab value="standby">
          备用 RSS
          <v-chip v-if="standbyCount" class="ml-2" size="x-small" variant="tonal">{{ standbyCount }}</v-chip>
        </v-tab>
        <v-tab value="custom">自定义</v-tab>
        <v-tab value="other">其它</v-tab>
      </v-tabs>

      <v-divider/>

      <!--
        min-height 是给宽屏的：三页内容长短不一，不兜个下限的话切标签时弹窗会跳一下。
        全屏时不能要 —— 屏幕矮的手机上 440 撑得整张卡溢出，标题和标签条跟着滚走。
      -->
      <v-card-text class="ani-edit-body" :inert="locked || undefined" :style="mobile ? undefined : `min-height: ${embedded ? 320 : 440}px`">
        <v-tabs-window v-model="tab">
          <!-- ══ 基本 ══ -->
          <v-tabs-window-item value="basic" :transition="false" :reverse-transition="false">
            <v-row>
              <v-col cols="12">
                <v-text-field v-model="form.title" class="ani-title-field" label="标题">
                  <template #append>
                    <v-btn :loading="busy === 'bgm'" size="small" variant="tonal" @click="pickBgmTitle">
                      用 Bgm 名
                    </v-btn>
                    <!-- 刮削按 TMDB 名走，标题和它不一致时目录名会对不上，
                         上游给了这颗一键对齐的按钮 -->
                    <v-btn :disabled="!form.themoviedbName || form.title === form.themoviedbName"
                           class="ml-2" size="small" variant="tonal"
                           @click="form.title = form.themoviedbName">
                      用 TMDB 名
                    </v-btn>
                  </template>
                </v-text-field>
              </v-col>

              <v-col cols="12" md="8">
                <v-text-field v-model="form.themoviedbName" label="TMDB">
                  <template v-if="tmdbUrl" #append-inner>
                    <!-- 条目页可点：核对刮到的是不是同一部（同名不同年的番很常见） -->
                    <a :href="tmdbUrl" aria-label="在 TMDB 打开" class="tmdb-link" rel="noopener" target="_blank" @click.stop>
                      <v-icon icon="mdi-open-in-new" size="16"/>
                    </a>
                  </template>
                  <template #append>
                    <v-btn icon="mdi-magnify" size="small" title="按 TmdbId 反查" variant="tonal"
                           @click="tmdbIdInput = tmdbId; askTmdbId = true"/>
                    <v-btn :loading="busy === 'tmdb'" class="ml-2" size="small" title="按标题重新获取"
                           variant="tonal" @click="pickTmdbName()">
                      获取
                    </v-btn>
                  </template>
                </v-text-field>
              </v-col>
              <v-col cols="12" md="4">
                <v-text-field v-model="tmdbGroupId" label="剧集组" placeholder="默认播出顺序"
                              persistent-hint hint="集数对不上时换一个">
                  <template #append>
                    <v-btn :loading="busy === 'group'" size="small" variant="tonal" @click="openGroups">
                      选择
                    </v-btn>
                  </template>
                </v-text-field>
              </v-col>

              <template v-if="extraReady">
                <v-col cols="12" md="8">
                  <!--
                    BgmUrl 旁边那颗「打开」是上游 3.2.39（0939108「增加 BgmUrl 按钮」）加的。
                    这一栏最容易填错 —— 条目 id 差一位就是另一部番，评分和刮削全跟着错，
                    而光看一串 https://bgm.tv/subject/12345 是认不出来的，得打开看一眼。
                  -->
                  <v-text-field v-model="form.bgmUrl" label="BgmUrl" placeholder="https://bgm.tv/subject/12345">
                    <template v-if="form.bgmUrl" #append>
                      <v-btn :href="form.bgmUrl" icon="mdi-open-in-new" rel="noopener" size="small"
                             target="_blank" title="在 Bangumi 打开" variant="tonal"/>
                    </template>
                  </v-text-field>
                </v-col>
                <v-col cols="12" md="4">
                  <!-- 字幕组名是可以改的：RSS 解析猜错时这一栏没法改，卡片上就一直挂着
                       「未知字幕组」，重命名模板里的 ${subgroup} 也跟着错 -->
                  <v-text-field v-model="form.subgroup" label="字幕组" placeholder="未知字幕组"/>
                </v-col>
                <v-col cols="12">
                  <v-textarea v-model="form.url" label="主 RSS" rows="2"/>
                  <!--
                    换字幕组的入口。上游主 RSS 底下就挂着这三颗，
                    少了它们，想换个组只能自己上网站找 RSS 粘回来 —— 比上游还退一步。
                    点开是带着这条订阅定位过去的，不用重新搜番名。
                  -->
                  <div class="d-flex flex-wrap align-center ga-2 mt-2">
                    <span class="text-caption text-medium-emphasis mr-1">换字幕组：</span>
                    <v-btn v-for="src in SOURCES" :key="src.id" :prepend-icon="src.icon"
                           size="small" variant="tonal" @click="browse(src.id)">
                      {{ src.name }}
                    </v-btn>
                  </div>
                </v-col>

                <v-col cols="6" md="3">
                  <v-text-field v-model="form.releaseDate" label="日期" placeholder="yyyy-MM-dd"/>
                </v-col>
                <!-- 剧场版没有「季」和「集数偏移」，上游这两栏在 ova 下是禁用的 -->
                <v-col cols="6" md="3">
                  <v-text-field v-model.number="form.season" :disabled="form.ova" label="季" type="number"/>
                </v-col>
                <v-col cols="6" md="3">
                  <v-text-field v-model.number="form.offset" :disabled="form.ova" label="集数偏移" type="number"/>
                </v-col>
                <v-col cols="6" md="3">
                  <v-text-field v-model.number="form.totalEpisodeNumber" label="总集数" type="number"/>
                </v-col>

                <v-col cols="12" md="6">
                  <StringListField v-model="form.match"
                                   :doc="{text: '正则语法', href: 'https://www.runoob.com/regexp/regexp-syntax.html'}"
                                   label="匹配"/>
                </v-col>
                <v-col cols="12" md="6">
                  <StringListField v-model="form.exclude"
                                   :doc="{text: '正则语法', href: 'https://www.runoob.com/regexp/regexp-syntax.html'}"
                                   import-key="exclude" label="排除"/>
                </v-col>

                <v-col cols="12">
                  <div class="d-flex flex-wrap ga-6 mt-1">
                    <v-switch v-model="form.globalExclude" color="primary" hide-details label="全局排除"/>
                    <v-switch v-model="form.ova" color="primary" hide-details label="剧场版"/>
                    <v-switch v-model="form.enable" color="primary" hide-details label="启用"/>
                  </div>
                </v-col>
              </template>
            </v-row>
          </v-tabs-window-item>

          <!-- ══ 备用 RSS ══ -->
          <v-tabs-window-item value="standby" :transition="false" :reverse-transition="false">
            <template v-if="visitedTabs.standby">
            <!-- 主源抽了或字幕组咕了才会走到备用源，全局开关关着的话这一栏配了也不生效 -->
            <v-alert v-if="config.loaded && !config.config.standbyRss" class="mb-3" density="compact"
                     icon="mdi-alert-outline" type="warning" variant="tonal">
              <span class="text-caption">备用 RSS 总开关没开，这里配了也不会用上 —— 去「设置 → RSS」打开。</span>
            </v-alert>

            <!-- 和主 RSS 一样的三颗：挑一个组直接追加成备用源，顺带把它的匹配规则也带过来。
                 上游备用订阅弹窗里就有这三颗，缺了就只能自己去站上找地址粘回来。 -->
            <div class="d-flex flex-wrap align-center ga-2 mb-3">
              <v-btn prepend-icon="mdi-plus" size="small" variant="tonal"
                     @click="form.standbyRssList = [...(form.standbyRssList || []), newStandby()]">
                手填一条
              </v-btn>
              <span class="text-caption text-medium-emphasis mx-1">或从番剧站挑：</span>
              <v-btn v-for="src in SOURCES" :key="src.id" :prepend-icon="src.icon"
                     size="small" variant="tonal" @click="browse(src.id, 'standby')">
                {{ src.name }}
              </v-btn>
            </div>

            <div v-if="!form.standbyRssList?.length" class="text-caption text-disabled">未配置</div>
            <div v-for="(s, i) in form.standbyRssList || []" :key="i" class="ani-standby-row d-flex align-center ga-3 mb-3">
              <v-text-field v-model="s.label" density="compact" hide-details placeholder="未知字幕组"
                            label="名称" style="max-width: 180px"/>
              <v-text-field v-model="s.url" density="compact" hide-details label="地址"/>
              <v-text-field v-model.number="s.offset" density="compact" hide-details label="偏移"
                            style="max-width: 90px" type="number"/>
              <!-- 顺序 = 优先级，上游给了上下移；没有的话想调顺序只能删了重加 -->
              <v-btn :disabled="i === 0" density="comfortable" icon="mdi-arrow-up" size="small"
                     title="上移" variant="text" @click="moveStandby(i, -1)"/>
              <v-btn :disabled="i === (form.standbyRssList?.length ?? 0) - 1" density="comfortable"
                     icon="mdi-arrow-down" size="small" title="下移" variant="text" @click="moveStandby(i, 1)"/>
              <v-btn color="error" density="comfortable" icon="mdi-close" size="small" title="删除"
                     variant="text" @click="form.standbyRssList!.splice(i, 1)"/>
            </div>
            </template>
          </v-tabs-window-item>

          <!-- ══ 自定义 ══ -->
          <v-tabs-window-item value="custom" :transition="false" :reverse-transition="false">
            <v-expansion-panels v-if="visitedTabs.custom" multiple variant="accordion">
              <v-expansion-panel title="自定义集数规则">
                <template #text>
                  <v-switch v-model="form.customEpisode" color="primary" hide-details label="启用" class="mb-2"/>
                  <v-text-field v-model="form.customEpisodeStr" :disabled="!form.customEpisode" label="正则"/>
                  <v-text-field v-model.number="form.customEpisodeGroupIndex" :disabled="!form.customEpisode"
                                class="mt-3" label="捕获组序号" type="number"/>
                </template>
              </v-expansion-panel>

              <v-expansion-panel title="自定义路径">
                <template #text>
                  <v-switch v-model="form.customDownloadPath" color="primary" hide-details label="启用" class="mb-2"/>
                  <v-text-field v-model="form.customDownloadPathTemplate" :disabled="!form.customDownloadPath"
                                label="路径模版"/>
                  <div class="d-flex align-center flex-wrap ga-2 mt-3">
                    <v-btn :disabled="!form.customDownloadPath" :loading="busy === 'path'" size="small"
                           variant="tonal" @click="fillDownloadPath">
                      填入默认位置
                    </v-btn>
                    <span class="text-caption text-medium-emphasis">最终位置以「预览」为准</span>
                  </div>
                </template>
              </v-expansion-panel>

              <v-expansion-panel title="自定义上传">
                <template #text>
                  <v-switch v-model="form.customUploadEnable" color="primary" hide-details label="启用" class="mb-2"/>
                  <v-text-field v-model="form.customUploadPathTarget" :disabled="!form.customUploadEnable"
                                label="上传目标路径"/>
                </template>
              </v-expansion-panel>

              <v-expansion-panel title="自定义完结迁移">
                <template #text>
                  <v-switch v-model="form.customCompleted" color="primary" hide-details label="启用" class="mb-2"/>
                  <v-text-field v-model="form.customCompletedPathTemplate" :disabled="!form.customCompleted"
                                label="完结后迁移路径模版"/>
                </template>
              </v-expansion-panel>

              <v-expansion-panel title="重命名模版">
                <template #text>
                  <v-switch v-model="form.customRenameTemplateEnable" color="primary" hide-details label="启用"
                            class="mb-2"/>
                  <v-text-field v-model="form.customRenameTemplate" :disabled="!form.customRenameTemplateEnable"
                                label="模版" placeholder="${title} S${seasonFormat}E${episodeFormat}"/>
                  <a class="text-caption doc-link touch-link" href="https://docs.wushuo.top/config/basic/rename#rename-template"
                     rel="noopener" target="_blank">
                    可用占位符看文档
                    <v-icon icon="mdi-open-in-new" size="12"/>
                  </a>
                </template>
              </v-expansion-panel>

              <v-expansion-panel title="自定义标签">
                <template #text>
                  <v-switch v-model="form.customTagsEnable" color="primary" hide-details label="启用" class="mb-2"/>
                  <StringListField v-model="form.customTags" :disabled="!form.customTagsEnable" label="标签"/>
                </template>
              </v-expansion-panel>

              <v-expansion-panel title="优先保留">
                <template #text>
                  <v-switch v-model="form.customPriorityKeywordsEnable" color="primary" hide-details label="启用"
                            class="mb-2"/>
                  <StringListField v-model="form.customPriorityKeywords"
                                   :disabled="!form.customPriorityKeywordsEnable"
                                   hint="种子里有多个文件时优先保留的，越靠前优先级越高"
                                   import-key="priorityKeywords" label="关键词"/>
                </template>
              </v-expansion-panel>
            </v-expansion-panels>
          </v-tabs-window-item>

          <!-- ══ 其它 ══ -->
          <v-tabs-window-item value="other" :transition="false" :reverse-transition="false">
            <v-list v-if="visitedTabs.other" class="py-0" density="comfortable">
              <v-list-item title="遗漏检测" subtitle="发现疑似缺集时提醒">
                <template #append>
                  <v-switch v-model="form.omit" aria-label="遗漏检测" color="primary" hide-details/>
                </template>
              </v-list-item>
              <v-list-item title="自动上传" subtitle="下载完成后上传到网盘">
                <template #append>
                  <v-switch v-model="form.upload" aria-label="自动上传" color="primary" hide-details/>
                </template>
              </v-list-item>
              <v-list-item title="只下载最新集">
                <template #append>
                  <v-switch v-model="form.downloadNew" aria-label="只下载最新集" color="primary" hide-details/>
                </template>
              </v-list-item>
              <v-list-item title="摸鱼检测" subtitle="字幕组长期不更新时提醒">
                <template #append>
                  <v-switch v-model="form.procrastinating" aria-label="摸鱼检测" color="primary" hide-details/>
                </template>
              </v-list-item>
              <v-list-item title="通知">
                <template #append>
                  <v-switch v-model="form.message" aria-label="通知" color="primary" hide-details/>
                </template>
              </v-list-item>
              <v-list-item title="完结迁移" subtitle="完结后移动到归档目录">
                <template #append>
                  <v-switch v-model="form.completed" aria-label="完结迁移" color="primary" hide-details/>
                </template>
              </v-list-item>
            </v-list>
          </v-tabs-window-item>
        </v-tabs-window>
      </v-card-text>
      </template>

      <v-divider/>

      <div v-if="submitError || failure" class="form-issue" role="alert">{{ submitError || failure }}</div>
      <div v-else-if="busy === 'subject'" class="form-progress" role="status">正在获取 Bangumi 地址…</div>
      <v-card-actions class="flex-wrap" :class="{'apl-editor-actions': apple}">
        <v-btn v-if="apple && embedded && multiple" :disabled="submitting" variant="text" @click="emit('skip')">跳过</v-btn>
        <!-- 「其他」里全是刷新、刮削、重命名 —— 都要有入库的对象才作用得上，新建时没有（按需挂载菜单） -->
        <span v-if="!isNew" class="d-inline-flex">
          <v-btn ref="moreMenuBtn" :disabled="locked || !!busy" append-icon="mdi-menu-up" aria-haspopup="menu" :aria-expanded="moreMenuOpen"
                 variant="text" @click="toggleMoreMenu">其他</v-btn>
          <v-menu v-if="moreMenuLoaded" v-model="moreMenuOpen" :activator="moreMenuBtn?.$el"
                  :open-on-click="false" location="top start">
            <v-list density="comfortable" min-width="240">
              <v-list-item v-for="m in MORE" :key="m.key" :prepend-icon="m.icon" :subtitle="m.subtitle"
                           :class="{'text-error': m.key === 'scrapeF'}" :disabled="m.key === 'refresh' && ani.rssBusy"
                           :title="m.key === 'refresh' && ani.rssBusy ? '正在刷新…' : m.title" @click="runMore(m.key)"/>
            </v-list>
          </v-menu>
        </span>

        <!--
          「预览」新建时也要有 —— 上游 Ani.vue 底下这颗就没分新建和编辑。
          它一度和「其他」一起被藏了，理由写的是「新建的还没入库」：那句话对「其他」成立，
          对预览不成立。api/previewAni 是把整条订阅**放在请求体里**发过去的，
          后端拿着它现算下载位置和命中项，数据库里有没有这一行根本不相干。
          而恰恰是新建这一步最需要它：字幕组和匹配规则刚挑完，
          「这条规则到底能命中几集、文件会落到哪个目录」得先看一眼再入库 ——
          存完再回来看，就得多走一趟删了重加。
        -->
        <v-btn prepend-icon="mdi-eye-outline" variant="text" @click="preview" :disabled="!!busy || saving || submitting">预览</v-btn>

        <!-- 移动文件是不可逆的，放在保存旁边并默认关闭，避免顺手点了 -->
        <v-checkbox v-if="!isNew && !apple" v-model="move" density="compact" hide-details label="同时移动已下载的文件"/>
        <v-spacer/>
        <!-- 嵌在批量弹窗里时不摆「取消」：那一条的去留由编辑框上方那颗「跳过这一条」决定，
             这里再来一颗取消，两颗按钮一颗跳一条、一颗关整个弹窗，分不清 -->
        <v-btn v-if="!embedded && !apple" :disabled="saving" variant="text" @click="close">取消</v-btn>
        <v-btn data-submit :loading="saving || submitting" :disabled="locked || !!busy || (apple && !form.title?.trim())"
               color="primary" variant="flat" @click="save">{{ isNew ? '添加' : '保存' }}</v-btn>
      </v-card-actions>
    </component>
  </component>

  <AniMoveDialog v-if="movePlan" :original="baseline" :draft="movePlan.draft"
                 :unchanged="() => !!movePlan && move && unchanged(movePlan.snapshot)" @close="closeMove"/>
  <AniTaskDialog v-if="task" :task="task" @close="task = undefined"/>

  <!-- 带着这条订阅去番剧站换字幕组：定位到这部番，不用重新搜（首次点击才挂载） -->
  <SourceBrowserDialog v-if="browserMounted" v-model="browsing" :preset="form" :source="browseSource" :target="browseTarget"
                       @pick="onPicked" @pick-many="onPickedMany" @closed="returnFromBrowser"/>

  <!-- 预览：改完匹配规则先看命中了什么再保存，比存完再回来看少一趟 -->
  <PreviewDialog v-if="previewing" :item="form" :is-new="isNew" defer-save @close="previewing = false"/>

  <!-- 按 TmdbId 反查：番名被改过、或同名番太多时，按标题搜是搜不准的 -->
  <v-dialog v-if="keepId || askTmdbId" v-model="askTmdbId" @after-leave="keepId = askTmdbId"
             aria-label="按 TMDB ID 查找" max-width="380" scrollable>
    <v-card>
      <v-card-title class="pt-4">按 TMDB ID 查找</v-card-title>
      <v-card-text>
        <v-text-field v-model="tmdbIdInput" autofocus hide-details="auto" label="TMDB ID" placeholder="例如 1429"
                      inputmode="numeric" autocomplete="off" :readonly="busy === 'tmdb'"
                      :error-messages="idError || (tmdbIdInput.trim() && !validTmdbId ? '请填写正整数。' : '')"
                      @keydown.enter.prevent="!$event.isComposing && applyTmdbId()"/>
        <div class="text-caption text-medium-emphasis mt-3">
          打开 TMDB 的{{ form.ova ? '电影' : '剧集' }}页面，填写地址中 {{ form.ova ? '/movie/' : '/tv/' }} 后的数字。
        </div>
      </v-card-text>
      <v-divider/>
      <v-card-actions class="pa-3">
        <v-spacer/>
        <v-btn variant="text" @click="askTmdbId = false">取消</v-btn>
        <v-btn color="primary" variant="flat" :disabled="!validTmdbId" :loading="busy === 'tmdb'" @click="applyTmdbId">获取</v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>

  <!-- 剧集组列表：每条带「按什么分的 / 几组 / 几集」，挑错组整季集数就会错位 -->
  <v-dialog v-if="keepGroup || groupOpen" v-model="groupOpen" @after-leave="keepGroup = groupOpen"
             aria-label="选择剧集组" max-width="480" scrollable>
    <v-card>
      <v-card-title class="pt-4">选择剧集组</v-card-title>
      <v-card-subtitle class="pb-4">TMDB #{{ tmdbId }}</v-card-subtitle>
      <v-divider/>
      <v-card-text style="max-height: 60vh">
        <div v-if="busy === 'group'" class="d-flex justify-center py-8">
          <v-progress-circular indeterminate aria-label="正在获取剧集组"/>
        </div>
        <div v-else-if="groupError" role="alert" class="group-note">
          <p>{{ groupError }}</p>
          <v-btn variant="tonal" @click="openGroups">重试</v-btn>
        </div>
        <div v-else-if="!groups.length" role="status" class="group-note">没有可选的剧集组，可使用默认播出顺序。</div>
        <div v-else class="group-list">
          <div v-for="g in groups" :key="g.id" :class="{picked: g.id === tmdbGroupId}" class="grp">
            <button type="button" class="grp-choice" :aria-label="'选择剧集组 ' + (g.name || g.id)"
                    :aria-pressed="g.id === tmdbGroupId" @click="pickGroup(g)"/>
            <div class="d-flex align-center ga-2">
              <a :href="`https://www.themoviedb.org/tv/${tmdbId}/episode_group/${g.id}`" class="grp-name"
                 :aria-label="'在 TMDB 查看 ' + (g.name || g.id)" rel="noopener" target="_blank">{{ g.name || g.id }} <v-icon icon="mdi-open-in-new" size="14"/></a>
              <v-spacer/>
              <v-chip v-if="g.id === tmdbGroupId" color="primary" size="x-small" variant="flat">已选择</v-chip>
            </div>
            <div class="group-detail">
              <span v-if="g.typeName">{{ g.typeName }}</span>
              <span v-if="g.groupCount != null">{{ g.groupCount }} 组</span>
              <span v-if="g.episodeCount != null">{{ g.episodeCount }} 集</span>
            </div>
          </div>
        </div>
      </v-card-text>
      <v-divider/>
      <v-card-actions class="pa-3">
        <v-btn variant="text" :disabled="!tmdbGroupId" @click="tmdbGroupId = ''; groupOpen = false">用默认顺序</v-btn>
        <v-spacer/>
        <v-btn variant="text" @click="groupOpen = false">取消</v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>

<style scoped>
/*
 * 嵌在队列弹窗里时，这一层是那圈裁剪容器里最外面的一层。
 * min-width: 0 是给窄屏的：不加的话里面那个四列栅格会按内容算最小宽度，
 * 把队列弹窗整个撑宽 —— 而弹窗是 overflow 裁掉的，撑出去的部分点不到也滚不到。
 */
.ani-form-embedded {
    min-width: 0;
}

.ani-edit-card {
    contain: layout style;
}

.ani-edit-body,
:global(.ani-edit-overlay) {
    overscroll-behavior: contain;
}

/* TMDB 名右边那颗外链图标：贴在输入框内侧，不占 append 的位置 */
.tmdb-link {
    display: inline-flex;
    align-items: center;
    margin-left: 8px;
    flex-shrink: 0;
    color: rgb(var(--v-theme-primary));
}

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

.form-issue, .form-progress {
    flex: none;
    padding: 10px var(--apl-sheet-gutter, 20px);
    max-height: min(7rem, 24dvh);
    overflow: auto;
    overflow-wrap: anywhere;
    font-size: var(--apl-caption, .875rem);
    line-height: 1.5;
}
.form-issue { color: var(--apl-danger, rgb(var(--v-theme-error))); }
.form-progress { color: var(--apl-secondary, currentColor); }
.group-note { text-align: center; padding: 24px 0; }
.group-note p { margin-bottom: 12px; overflow-wrap: anywhere; }
.group-detail {
    display: flex;
    flex-wrap: wrap;
    gap: 2px 14px;
    margin-top: 4px;
    font-size: var(--apl-caption, .8125rem);
    font-variant-numeric: tabular-nums;
    color: var(--apl-secondary, rgba(var(--v-theme-on-surface), .7));
}
.group-list { display: grid; grid-template-columns: minmax(0,1fr); gap: 4px; }
.grp-choice {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    border-radius: inherit;
    z-index: 1;
}
.grp-choice:focus-visible { outline: 2px solid rgb(var(--v-theme-primary)); outline-offset: 2px; }
.grp {
    position: relative;
    min-height: 44px;
    padding: 12px 14px;
    border: 1px solid transparent;
    border-radius: 12px;
    cursor: pointer;
    transition: border-color .18s, background-color .18s;
}

@media (hover: hover) {
.grp:hover {
    border-color: rgba(var(--v-theme-primary), .5);
    background: rgba(var(--v-theme-primary), .05);
}

}
.grp.picked {
    border-color: rgb(var(--v-theme-primary));
    background: rgba(var(--v-theme-primary), .08);
}

.grp-name {
    position: relative;
    z-index: 2;
    overflow-wrap: anywhere;
    font-size: var(--apl-body, .9375rem);
    font-weight: 550;
    color: rgb(var(--v-theme-primary));
    text-decoration: none;
}

.grp-name:hover {
    text-decoration: underline;
}
@media (prefers-reduced-motion: reduce) {
    .grp { transition: none; }
}
</style>
