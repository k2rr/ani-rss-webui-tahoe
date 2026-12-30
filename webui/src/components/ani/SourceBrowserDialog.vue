<script setup lang="ts">
import {choiceList} from '@/composables/listProps'
import {computed, defineAsyncComponent, nextTick, onScopeDispose, ref, watch} from 'vue'
import {useReturnFocus} from '@/composables/useReturnFocus'
import {clearableText} from '@/composables/clearableText'
import {useSheetDisplay} from '@/composables/useSheetDisplay'
import type {
  Ani, GroupRegexRegexItem, RssSourceCatalogSeason, RssSourceGroup,
} from '@shared/types'
import * as api from '@shared/api'
import {posterUrl, proxyImage} from '@shared/http'
import {formatSize, formatTime, fromNow} from '@shared/format'
import {useUiStore} from '@/stores/ui'
import {useAniStore} from '@/stores/ani'
import type {PickedGroup} from './batch'
import {subjectAddress, validFeedAddress} from '@shared/subscription'
import {catalogConflict, normRss, sameSubject, sourceConflict, sourceTime, sourceType, uniqueVersions} from './sourceCatalog'

/**
 * 番剧浏览器 —— 「按星期看这一季在播什么」。
 *
 * 上游 Mikan.vue / AniBT.vue / AnimeGarden.vue 是三份 400~500 行、彼此复制的文件。
 * 三个接口返回的其实是同一个形状（季度 + 按星期分的番剧 + 每部番的字幕组），
 * 只是字段名各叫各的，所以这里只写一份，靠下面这张适配表把三家归一。
 *
 * 在这之前，「添加订阅」里这三个来源要人手填 Bangumi 条目 ID —— 谁记得住条目 ID。
 */

const model = defineModel<boolean>({required: true})
const props = defineProps<{
  source: 'mikan' | 'anibt' | 'garden'
  /**
   * 带着一条订阅打开：直接定位到这部番，而不是从整季列表从头翻。
   * 「换个字幕组」是编辑订阅里的常规动作，让人重新搜一遍番名等于没做。
   */
  preset?: Ani
  target?: 'main' | 'standby'
}>()
const emit = defineEmits<{
    closed: []
    pick: [{url: string; type: string; bgmUrl?: string; subgroup?: string; match: string[]}]
    /**
     * 篮子里的全部选择。
     *
     * 以前这里是**就地入库**：勾几个组、点批量添加、进度条跑完 location.reload()。
     * 中间什么都看不见 —— 哪条解析失败、规则挑对没有，要回列表里才发现。
     * 现在只把选择交出去，由调用方排进「确认订阅信息」那个弹窗逐条过。
     */
    pickMany: [(PickedGroup & {type: string})[]]
}>()

const ui = useUiStore()
const aniStore = useAniStore()
const {mobile, fullscreen} = useSheetDisplay()
const apple = __PRESET__ === 'apple'
const GlassLayer = __PRESET__ === 'apple' ? defineAsyncComponent(() => import('@/presets/apple/glass/GlassLayer.vue')) : null
const Poster = __PRESET__ === 'apple' ? defineAsyncComponent(() => import('@/presets/apple/CoverImage.vue')) : 'img'

/* ── 归一后的模型 ── */
interface Item {
  /** 取字幕组时要回传的键：mikan 是番剧页 url，另外两家是番剧 id */
  key: string
  title: string
  cover?: string
  score?: number
  exists?: boolean
  bgmUrl?: string
  /** 番剧详情外链，没有就不给跳 */
  link?: string
}

interface Week {label: string; items: Item[]}

interface Group {
  label: string
  rss: string
  bgmUrl?: string
  /** 只比较规范化地址，实际请求使用原始地址。 */
  rssKey: string
  /** 副标题：更新日 / 最近更新 */
  sub?: string
  tags?: string[]
  /** 匹配规则候选，选中一组会拼成 {{字幕组}}:正则 */
  regexList: GroupRegexRegexItem[][]
  /** 这个组最近发过的资源。订之前看一眼命名和体积，比订完再来预览省事 */
  items: Res[]
}

/** 三家的资源项字段名不同，取出来的就这几样 */
interface Res {
  title: string
  size: string
  time: string
  magnet?: string
  torrent?: string
}

const SOURCES = {
  mikan: {code: 'mikan', name: 'Mikan', searchable: true, seasons: true},
  anibt: {code: 'anibt', name: 'AniBT', searchable: true, seasons: true},
  garden: {code: 'ag', name: 'AnimeGarden', searchable: false, seasons: false},
} as const

const meta = computed(() => SOURCES[props.source])

/*
 * 封面走 api/proxyImage：番剧源给的是站外地址，直连会碰上防盗链和 CORS，
 * 后端那一跳还能顺带走代理。
 * 演示构建例外 —— 演示是靠替换 fetch 伪造后端的，而 <img src> 不走 fetch，
 * 拦不住，只能让地址直接用。
 *
 * 先过一道 posterUrl：Mikan 发的地址自带「裁成正方形」的缩放参数，
 * 不摘掉的话它先裁一刀、我们的封面框再裁一刀，剩不下半张海报。
 */
const coverOf = (url?: string) =>
  !url ? '' : __DEMO__ ? url : apple ? posterUrl(url) : proxyImage(posterUrl(url))

/* ── 视图模式（海报墙 / 列表） ── */
type ViewMode = 'poster' | 'list'
const VIEW_MODE_KEY = 'ani-rss-source-view-mode'

function loadViewMode(): ViewMode {
  try {
    const saved = localStorage.getItem(VIEW_MODE_KEY)
    if (saved === 'poster' || saved === 'list') return saved
  } catch {
    // 隐私模式或禁用存储时静默回退默认视图
  }
  return mobile.value ? 'list' : 'poster'
}

const viewMode = ref<ViewMode>(loadViewMode())

function setViewMode(mode: ViewMode) {
  viewMode.value = mode
  try {
    localStorage.setItem(VIEW_MODE_KEY, mode)
  } catch {
    // 忽略存储写入异常
  }
}

/* ── 状态 ── */
const loading = ref(false)
const weeks = ref<Week[]>([])
const seasons = ref<RssSourceCatalogSeason[]>([])
const season = ref('')
/* clearable 清空时写回的是 null，而 @click:clear 紧接着就去 trim —— 见 clearableText */
const keyword = clearableText()
const weekTab = ref(0)
/** 加载失败的封面记录，避免出现浏览器破图图标 */
const brokenCovers = ref<Record<string, boolean>>({})
const groupKeyword = clearableText()
const reviewOpen = ref(false)
const submitted = ref('')
const listScroll = ref<{$el: HTMLElement}>()
const detailBody = ref<{$el: HTMLElement}>()

function retainTrigger(event?: Event) {
  if (apple && event?.currentTarget instanceof HTMLElement) event.currentTarget.focus({preventScroll: true})
}

/**
 * weeks / groups / seasons 现在装的是哪一家的结果。
 *
 * 三家共用同一个组件实例（父组件是 `:source="browseSource"`，切来源只是改 prop），
 * 而 Item.key 三家语义不同：Mikan 是番剧页地址，AniBT / AnimeGarden 是番剧 id。
 * 不认这个的话，看完 Mikan 再点开 AniBT，屏幕上还是上一家的列表，
 * 点一部番就会拿 Mikan 的地址去 `api/aniBTGroup?bgmId=`，
 * 后端原样转给 anibt.net —— 那边回 400。季度标签和搜索词（Mikan 认 `id: 12345`
 * 这种写法）同样各认各的，一起作废。
 */
const loadedSource = ref('')

/** 展开中的番剧 → 它的字幕组，取过就缓存，来回点不重复请求 */
const openKey = ref('')
/** 海报墙和 Apple 列表共用的字幕组详情 */
const detailItem = ref<Item | null>(null)
const groups = ref<Record<string, Group[]>>({})
const groupLoadingKey = ref('')

/** 篮子，跨番剧累计。每一条带着它自己挑好的匹配规则 */
interface Choice {item: Item; group: Group; match: string[]; version: string; versionIndex: number}
const basket = ref<Choice[]>([])
function groupChoices<T extends {item: Item}>(choices: T[]) {
  const map = new Map<string, T[]>()
  for (const choice of choices) {
    const key = choice.item.key
    const list = map.get(key) ?? []
    list.push(choice)
    map.set(key, list)
  }
  return map
}
const selectedShows = computed(() => groupChoices(basket.value))
const byShow = computed(() => [...selectedShows.value.values()])
const basketCountOf = (it: Item) => selectedShows.value.get(it.key)?.length ?? 0

/**
 * 把订阅换成一个「定位条件」。**三家收的根本不是同一样东西**，别拿一个值喂三家：
 *
 *   上游 Mikan.vue        `show(ani)`     ← 整个订阅对象，内部抠成搜索词
 *   上游 AniBT.vue        `show(bgmUrl)`  ← bgmUrl 字符串，搜索框全程留空
 *   上游 AnimeGarden.vue  `show(bgmUrl)`  ← 同上，它连搜索框都没有
 *
 * 所以：
 *  - Mikan 只有搜索框、没有 bgmUrl 入参，只能拼一个搜索词。它认 `id: 12345` 这种
 *    写法（bangumiId），抠得到就用 id，精确；抠不到退回番名，并且要先把标题里的
 *    `(2024)`、`[tmdbid=123]` 这些刮削后缀去掉 —— 带着后缀去搜是搜不到的。
 *  - AniBT / AnimeGarden 的列表接口直接收 bgmUrl，服务端自己筛，**不给搜索词**。
 *
 * 原来这里不分来源，一律返回那个搜索词，调用处又无脑 `keyword.value = text`：
 * 从编辑订阅点开 AniBT，搜索框里躺着 Mikan 的 `id: 12345`，一起发成
 * `api/aniBT {title: "id: 12345"}` —— AniBT 认的是 bgmId，按这个标题当然一部都搜不着；
 * AnimeGarden 更直接，那串字拿去本地过滤，整季列表当场被过滤成空。
 */
function locate(ani: Ani | undefined, source: 'mikan' | 'anibt' | 'garden'): {text: string; bgmUrl: string} {
  if (!ani) return {text: '', bgmUrl: ''}
  const bgmUrl = subjectAddress(ani.bgmUrl)
  // 搜索词是 Mikan 专用的：另外两家靠 bgmUrl 定位，塞了词反而把结果筛没
  if (source !== 'mikan') return {text: '', bgmUrl}

  if (ani.url) {
    try {
      const id = new URL(ani.url).searchParams.get('bangumiId')
      if (id && /^\d+$/.test(id)) return {text: `id: ${id}`, bgmUrl}
    } catch {
      // 地址不合法就当没有，退回按名字搜
    }
  }

  const title = (ani.mikanTitle || ani.title || '')
      .replace(/ ?\((19|20)\d{2}\)/g, '')
      .replace(/ ?\[tmdbid=\d+]/g, '')
      .trim()
  return {text: title.length > 2 ? title : '', bgmUrl}
}

/** 本次打开的定位条件，fetchList 要用 */
const pin = ref<{text: string; bgmUrl: string}>({text: '', bgmUrl: ''})

/* ── 已订阅 ── */

/**
 * 已经订过的字幕组 → 那条订阅的标题。
 *
 * **主 RSS 和备用 RSS 都算。** 同一部番挑好几个组时，第二个及以后的组是进
 * `standbyRssList` 的（见 AniBatchDialog 的合成逻辑），只比 `url` 的话这些组永远是
 * 「没订过」：界面上写着「添加」，后端入库时却判「订阅标题重复」，人还得回列表里
 * 一条条翻是哪一部。这一列存在的全部意义就是省掉那次翻找。
 */
const subscribedRss = computed(() => {
  const map = new Map<string, string>()
  for (const a of aniStore.all) {
    const name = a.title || a.mikanTitle || '已订阅'
    if (a.url) map.set(normRss(a.url), name)
    for (const s of a.standbyRssList ?? []) {
      if (s.url) map.set(normRss(s.url), name)
    }
  }
  return map
})

/** 这个组已订阅就返回订阅标题（给悬停提示用），没订返回空串 */
const subscribedBy = (g: Group) => subscribedRss.value.get(g.rssKey) || ''

/* ── 统一数据源结果映射 ── */

function catalogSubject(row: {bgmUrl?: string; bgmId?: string}) {
  return subjectAddress(row.bgmUrl) || (row.bgmId && /^\d+$/.test(row.bgmId)
    ? `https://bgm.tv/subject/${row.bgmId}` : undefined)
}

function mapGroups(list: RssSourceGroup[]): Group[] {
  const feeds = new Set<string>()
  return list.map(g => {
    const raw = (g.items ?? []).slice(0, 8)
    const last = sourceTime(g.lastUpdatedAt) || Math.max(0, ...raw.map(x => sourceTime(x.publishedAt)))
    return {
      label: g.name || '未知字幕组',
      rss: g.rss?.trim() || '',
      rssKey: normRss(g.rss),
      bgmUrl: catalogSubject(g),
      sub: [g.updateDay, last ? `最近更新 ${fromNow(last)}` : '']
          .filter(Boolean).join(' · '),
      tags: g.groupRegex?.tags,
      regexList: uniqueVersions(g.groupRegex?.regexList ?? []),
      items: raw.map(x => {
        const ts = sourceTime(x.publishedAt)
        return {
          title: x.title || '',
          size: x.formatSize || (x.size ? formatSize(x.size) : ''),
          time: ts ? formatTime(ts) : '',
          magnet: x.magnet,
          torrent: validFeedAddress(x.torrent) ? x.torrent : undefined,
        }
      }),
    }
  }).filter(g => {
    if (!validFeedAddress(g.rss) || feeds.has(g.rssKey)) return false
    feeds.add(g.rssKey)
    return true
  })
}

// 快速搜索或切换来源时，仅让最新请求更新当前画面。
let listVersion = 0
let groupVersion = 0
const listFailed = ref('')
const groupFailure = ref('')
const groupFailureText = ref('')

function cancelLoading() {
  listVersion++
  groupVersion++
  loading.value = false
  groupLoadingKey.value = ''
}
onScopeDispose(cancelLoading)

async function fetchList() {
  if (!model.value) return
  const version = ++listVersion
  const source = props.source
  const active = () => version === listVersion && model.value && source === props.source
  loading.value = true
  listFailed.value = ''
  openKey.value = ''
  closeDetail()
  weekTab.value = 0
  submitted.value = meta.value.searchable ? keyword.value.trim() : ''
  weeks.value = []
  brokenCovers.value = {}
  try {
    const k = keyword.value.trim()
    const r = await api.rssSourceList({
      source: meta.value.code,
      text: meta.value.searchable && k ? k : undefined,
      season: meta.value.seasons && !k && season.value ? season.value : undefined,
      bgmUrl: props.source !== 'mikan' && pin.value.bgmUrl ? pin.value.bgmUrl : undefined,
    }, apple)
    if (!active()) return
    if (r.source && r.source !== meta.value.code) throw new Error('返回的番剧来源不一致，请重新载入。')
    // 搜索结果里不带季度列表，别让它把已有的选择器清空
    if (r.seasons?.length) {
      seasons.value = r.seasons
      if (!season.value || !r.seasons.some(s => s.value === season.value)) {
        season.value = r.currentSeason || r.seasons.find(s => s.selected)?.value || ''
      }
    }
    weeks.value = (r.weeks || []).map(w => ({
      label: apple && w.weekLabel === 'Search' ? '搜索结果' : w.weekLabel || '其它',
      items: (w.items || []).map(i => ({
        key: String(i.id || '').trim(),
        title: i.title?.trim() || '未命名番剧',
        cover: i.cover,
        score: Number(i.score) || undefined,
        exists: i.exists,
        bgmUrl: catalogSubject(i),
        link: validFeedAddress(i.url) ? i.url : undefined,
      })).filter(it => it.key && !Object.hasOwn(Object.prototype, it.key)),
    })).filter(w => w.items.length)
    if (!apple && !weeks.value.length) ui.warn('没有查到番剧')
    /*
     * 演示站：列表模式下默认替人展开第一个「订阅过」的番，方便直接看到组级「已订阅」角标；
     * 海报墙模式下不自动弹子弹窗，保留整墙浏览体验且避免叠加多余弹窗层。
     */
    if (__DEMO__ && !apple && viewMode.value === 'list' && weeks.value.length) {
      const withSub = weeks.value.flatMap(w => w.items).find(i => i.exists)
      const first = withSub || weeks.value[0].items[0]
      if (first) void toggleItem(first)
    }
  } catch (err) {
    if (active()) listFailed.value = (err as Error).message || '请检查网络连接后重试'
  } finally {
    if (active()) loading.value = false
  }
}

async function ensureGroups(it: Item) {
  const version = ++groupVersion
  const source = props.source
  const active = () => version === groupVersion && model.value && source === props.source
  groupFailure.value = ''
  groupLoadingKey.value = ''
  if (groups.value[it.key]?.length) return
  groupLoadingKey.value = it.key
  try {
    const raw = await api.rssSourceGroups(meta.value.code, it.key, apple)
    if (!active()) return
    const result = mapGroups(raw)
    for (const group of result) {
      const conflict = catalogConflict(source, it, {url: group.rss, bgmUrl: group.bgmUrl})
      if (conflict) throw new Error(conflict)
      const existing = basket.value.find(b => b.group.rssKey === group.rssKey)
      if (existing && existing.item.key !== it.key) throw new Error('同一条 RSS 对应多部番剧，请核对来源后重试。')
    }
    groups.value[it.key] = result
    if (!apple && !result.length) ui.warn('这部番还没有可用的字幕组 RSS')
  } catch (err) {
    if (active()) {
      groupFailure.value = it.key
      groupFailureText.value = (err as Error).message || '请检查网络连接后重试'
    }
  } finally {
    if (active()) groupLoadingKey.value = ''
  }
}

async function toggleItem(it: Item) {
  if (openKey.value === it.key) {
    openKey.value = ''
    groupVersion++
    groupLoadingKey.value = ''
    return
  }
  openKey.value = it.key
  await ensureGroups(it)
}

async function openDetail(it: Item, event?: Event) {
  if (loading.value || !model.value || !shownItems.value.includes(it)) return
  retainTrigger(event)
  groupKeyword.value = ''
  detailItem.value = it
  openRss.value = ''
  await ensureGroups(it)
}

function closeDetail() {
  matchFor.value = null
  reviewOpen.value = false
  groupVersion++
  groupLoadingKey.value = ''
  detailItem.value = null
  openRss.value = ''
}

/** 展开中的字幕组（看它最近发了什么），一次只开一个 */
const openRss = ref('')

async function copyMagnet(magnet?: string) {
  if (!magnet) return
  try {
    await navigator.clipboard.writeText(magnet)
    ui.success('磁力链接已复制')
  } catch {
    // http 页面下 clipboard API 不可用（安全上下文限制），退回到老办法
    const el = document.createElement('textarea')
    el.value = magnet
    el.style.position = 'fixed'
    el.style.opacity = '0'
    const target = document.activeElement
    const parent = target?.closest('.v-overlay__content') || document.body
    parent.appendChild(el)
    try {
      el.select()
      if (!document.execCommand('copy')) throw new Error()
      ui.success('磁力链接已复制')
    } catch {
      ui.error('浏览器无法复制磁力链接，请检查剪贴板权限。')
    } finally {
      el.remove()
      if (target instanceof HTMLElement) target.focus({preventScroll: true})
    }
  }
}

/* ── 匹配规则选择 ── */
/**
 * 正在选匹配规则的那一组。
 *
 * `batch` 区分两种来意：勾复选框（batch=true，选完进篮子继续挑别的）和
 * 点「添加」（batch=false，选完就直接把这一条交出去）。
 * 上游 3.2.48 给批量那条路补上的正是这一步 —— 以前勾了复选框就直接进篮子，
 * 挑的规则**没有任何地方能选**，于是批量加进去的订阅一律「全部版本」，
 * 一集下好几遍；而单条添加是有这一步的，两条路的手感不一样。
 */
const matchFor = ref<{item: Item; group: Group; batch: boolean} | null>(null)
const matchPick = ref(0)
const verified = ref(false)

// 关闭时保留上一帧内容直到离场动画结束，避免先闪出空白卡片。
const shownDetail = computed<Item | null>(prev => detailItem.value ?? (apple ? prev ?? null : null))
const shownMatch = computed<typeof matchFor.value>(prev => matchFor.value ?? (apple ? prev ?? null : null))
if (apple) {
  useReturnFocus(() => model.value)
  useReturnFocus(() => !!detailItem.value)
  useReturnFocus(() => reviewOpen.value)
  useReturnFocus(() => !!matchFor.value)
}

const allGroups = computed(() => shownDetail.value ? groups.value[shownDetail.value.key] ?? [] : [])
const visibleGroups = computed(() => {
  const query = groupKeyword.value.trim().toLowerCase()
  if (!query) return allGroups.value
  return allGroups.value.filter(g => [g.label, ...(g.tags ?? []), ...g.regexList.flat().map(r => r.label)]
    .some(text => text?.toLowerCase().includes(query)))
})

/** 候选末尾补一个空数组当「全部」，和上游一致 */
const matchOptions = computed(() => [...(shownMatch.value?.group.regexList ?? []), []])
const choiceOf = (g: Group) => basket.value.find(b => b.group.rssKey === g.rssKey)
const inBasket = (g: Group) => !!choiceOf(g)
const pickedFeed = (item: Item, group: Group) => ({
  type: sourceType(props.source), url: group.rss, bgmUrl: group.bgmUrl || item.bgmUrl, subgroup: group.label,
})

function conflict(choices: {item: Item; group: Group}[]) {
  const preset = props.preset
  const shows = groupChoices(choices)
  if (preset && shows.size > 1) return '编辑订阅时只能选择同一部番剧的字幕组。请先检查已选项目。'
  for (const rows of shows.values()) {
    const list = rows.map(c => pickedFeed(c.item, c.group))
    const reason = sourceConflict(preset || {}, list)
    if (reason) return reason
    if (!preset) continue
    const used = new Set((preset.standbyRssList || []).map(row => normRss(row.url)))
    if (props.target === 'standby') used.add(normRss(preset.url))
    if (list.some(r => used.has(normRss(r.url)))) {
      return '这条 RSS 已在当前订阅中，请选择其他字幕组。'
    }
  }
  return ''
}

const matchConflict = computed(() => {
  const cur = shownMatch.value
  if (!cur) return ''
  const others = cur.batch ? basket.value.filter(b => b.group.rssKey !== cur.group.rssKey) : []
  return conflict([...others, cur])
})
const needsCheck = computed(() => {
  const cur = shownMatch.value
  return apple && !matchConflict.value && !!cur && !!props.preset &&
    !sameSubject(props.preset, pickedFeed(cur.item, cur.group))
})

function openMatch(item: Item, group: Group, batch = false) {
  if (matchFor.value || !model.value) return
  if (apple && !reviewOpen.value && detailItem.value?.key !== item.key) return
  matchFor.value = {item, group, batch}
  verified.value = false
  const selected = batch && choiceOf(group)
  matchPick.value = selected ? selected.versionIndex : group.regexList.length
}

function confirmMatch() {
  const cur = matchFor.value
  const opt = matchOptions.value[matchPick.value]
  if (!cur || !opt || !model.value) return
  if (matchConflict.value) return ui.warn(matchConflict.value)
  if (needsCheck.value && !verified.value) return
  const match = opt.map(r => `{{${cur.group.label}}}:${r.regex}`)
  matchFor.value = null

  if (cur.batch) {
    const entry = {item: cur.item, group: cur.group, match, versionIndex: matchPick.value,
      version: opt.map(o => o.label || o.regex).join(' · ') || '全部版本'}
    const at = basket.value.findIndex(b => b.group.rssKey === cur.group.rssKey)
    if (at < 0) basket.value.push(entry)
    else basket.value.splice(at, 1, entry)
    return
  }

  emit('pick', {...pickedFeed(cur.item, cur.group), match})
  closeDetail()
  model.value = false
}

function toggleBasket(item: Item, group: Group) {
  const i = basket.value.findIndex(b => b.group.rssKey === group.rssKey)
  if (i < 0) return openMatch(item, group, true)
  basket.value.splice(i, 1)
}

// 版本确定前不勾选。取消版本弹窗后，原复选框仍应能再次用空格选中。
function checkGroup(event: Event, item: Item, group: Group) {
  retainTrigger(event)
  const input = event.currentTarget as HTMLInputElement
  input.checked = inBasket(group)
  toggleBasket(item, group)
}

function restoreAfterReview() {
  if (!model.value || reviewOpen.value || basket.value.length || document.activeElement !== document.body) return
  const container = (detailItem.value ? detailBody : listScroll).value?.$el
  container?.closest<HTMLElement>('.v-overlay__content')?.focus({preventScroll: true})
}

function showReview(event: Event) {
  retainTrigger(event)
  reviewOpen.value = true
}

function removeChoice(event: Event, choice: Choice) {
  const trigger = event.currentTarget as HTMLElement
  const dialog = trigger.closest('.apl-source-review')
  const index = Array.from(dialog?.querySelectorAll('.remove-choice') ?? []).indexOf(trigger)
  toggleBasket(choice.item, choice.group)
  void nextTick(() => {
    const buttons = dialog?.querySelectorAll<HTMLElement>('.remove-choice')
    const next = buttons?.[index] || buttons?.[index - 1] || dialog?.querySelector<HTMLElement>('.review-back')
    next?.focus()
  })
}

/** 编辑器只接收一部番剧。新建按目录项的 ID 归并，不使用可能冲突的组级回退键。 */
function handOffBasket(event: Event) {
  if (!model.value || !basket.value.length || matchFor.value) return
  if (apple && !reviewOpen.value && hiddenChoices.value) return showReview(event)
  const reason = conflict(basket.value)
  if (reason) return ui.warn(reason)
  const picked = basket.value.map(b => ({
    animeKey: b.item.key,
    animeTitle: b.item.title,
    ...pickedFeed(b.item, b.group),
    match: b.match,
  }))
  basket.value = []
  closeDetail()
  emit('pickMany', picked)
  model.value = false
}

/*
 * 打开时拉一次。
 * 带了 preset（从编辑订阅点进来的）就每次都重拉 —— 定位条件变了，缓存的整季列表没用；
 * 没带 preset 就沿用上次的结果，来回开关不白等。
 */
/** 换来源：上一家的东西一件都不留（为什么见 loadedSource 的注释） */
function dropList() {
  cancelLoading()
  listFailed.value = ''
  groupFailure.value = ''
  weeks.value = []
  groups.value = {}
  seasons.value = []
  season.value = ''
  keyword.value = ''
  openKey.value = ''
  closeDetail()
  groupKeyword.value = ''
  submitted.value = ''
  brokenCovers.value = {}
  weekTab.value = 0
  loadedSource.value = ''
}

watch([model, () => props.source, () => props.preset?.id, () => props.preset?.bgmUrl, () => props.preset?.url],
  ([open, source]) => {
    if (!open) {
      cancelLoading()
      closeDetail()
      return
    }
    basket.value = []
    // 从总览、登录页直接进入时，订阅记录可能尚未载入。失败时仍可浏览番剧。
    if (!aniStore.raw.weekList && !aniStore.loading) void aniStore.reload().catch(() => undefined)
    // 请求发出前就记住来源。首个请求挂起时关窗换源也要清除旧筛选。
    if (props.preset || loadedSource.value !== source || pin.value.bgmUrl || pin.value.text) dropList()
    loadedSource.value = source
    pin.value = locate(props.preset, source)
    if (props.preset) keyword.value = pin.value.text
    if (!weeks.value.length || listFailed.value) void fetchList()
  }, {immediate: true})

// 只响应用户选择。接口回填季度不能递归刷新，初始季度为空时选择第一项也必须能切换。
function chooseSeason(value: string) {
  season.value = value
  keyword.value = ''
  search()
}

const pendingSearch = computed(() => apple && meta.value.searchable && keyword.value.trim() !== submitted.value)
const localQuery = computed(() => !meta.value.searchable ? keyword.value.trim().toLowerCase() : '')
const shownWeeks = computed(() => {
  if (pendingSearch.value) return []
  if (!apple || !localQuery.value || pin.value.bgmUrl) return weeks.value
  return weeks.value.map(w => ({
    label: w.label, items: w.items.filter(i => i.title.toLowerCase().includes(localQuery.value)),
  })).filter(w => w.items.length)
})
const shownItems = computed(() => {
  const items = shownWeeks.value[weekTab.value]?.items ?? []
  if (apple || !localQuery.value) return items
  return items.filter(i => i.title.toLowerCase().includes(localQuery.value))
})
const hiddenChoices = computed(() => {
  const detail = detailItem.value
  return basket.value.filter(b => detail
    ? detail.key !== b.item.key || !visibleGroups.value.some(g => g.rssKey === b.group.rssKey)
    : !shownItems.value.some(i => i.key === b.item.key)
  ).length
})

watch([weekTab, viewMode, submitted, loading, localQuery], () => {
  if (apple && listScroll.value?.$el) listScroll.value.$el.scrollTop = 0
})
watch(localQuery, value => {
  if (!apple) return
  weekTab.value = 0
  if (value && pin.value.bgmUrl) search()
})
watch(groupKeyword, () => { openRss.value = '' })

function search() {
  const wasPinned = !!pin.value.bgmUrl
  pin.value = {text: '', bgmUrl: ''}
  if (meta.value.searchable || wasPinned) void fetchList()
}
function clearSearch() {
  keyword.value = ''
  search()
}
</script>

<template>
  <v-dialog
      v-model="model"
      :fullscreen="fullscreen"
      :class="{'apl-step': apple, 'apl-step-away': apple && !!detailItem}"
      :inert="apple && (!!detailItem || reviewOpen || !model) || undefined"
      @after-leave="!model && emit('closed')"
      :transition="apple ? 'apl-push' : undefined"
      :max-width="fullscreen ? undefined : apple ? 1020 : 1440"
      :width="mobile || apple ? undefined : '94vw'"
      :aria-label="apple ? meta.name + ' 番剧列表' : undefined"
      scrollable>
    <v-card class="browser" :class="{'apl-source': apple}">
      <GlassLayer v-if="GlassLayer && !fullscreen" kind="sheet" :radius="26"/>
      <v-card-title class="d-flex align-center ga-3" :class="{'py-4': !apple}">
        <v-icon v-if="!apple" icon="mdi-calendar-week" size="22"/>
        <span>{{ meta.name }} 番剧列表</span>
        <v-spacer/>
        <v-btn v-if="apple" class="apl-source-back" color="primary" prepend-icon="mdi-chevron-left" variant="text"
               @click="model = false">返回</v-btn>
        <v-btn v-else aria-label="关闭" icon="mdi-close" size="small" variant="text" @click="model = false"/>
      </v-card-title>

      <!-- 工具条：搜索 + 季度 + 搜索按钮 + 视图切换 -->
      <div class="toolbar">
        <v-text-field
            v-model="keyword" :placeholder="meta.searchable ? '搜索番剧名' : apple ? '筛选本季番剧' : '在本季结果里过滤'"
            :aria-label="apple ? (meta.searchable ? '搜索番剧名' : '筛选本季番剧') : undefined"
            :density="apple ? 'compact' : 'comfortable'"
            class="tool-search" clearable flat hide-details
            prepend-inner-icon="mdi-magnify" variant="solo-filled" enterkeyhint="search"
            @click:clear="clearSearch" @keydown.enter="!$event.isComposing && search()">
          <template v-if="apple && (meta.searchable || pin.bgmUrl)" #append-inner>
            <button type="button" class="apl-source-submit" :disabled="loading && !pendingSearch"
                    @keydown.enter.stop @mousedown.prevent.stop @click.stop="search">
              {{ pin.bgmUrl && !keyword ? '查看本季' : '搜索' }}
            </button>
          </template>
        </v-text-field>
        <v-select
            v-if="meta.seasons && seasons.length" :model-value="season" :items="seasons"
            @update:model-value="chooseSeason"
            item-title="label" item-value="value"
            :list-props="choiceList('季度')"
            :single-line="apple" :density="apple ? 'compact' : 'comfortable'"
            class="tool-season" flat hide-details label="季度" variant="solo-filled"/>
        <v-btn v-if="!apple && meta.searchable" :loading="loading" class="tool-btn" color="primary"
               prepend-icon="mdi-magnify" variant="tonal" @click="search">
          搜索
        </v-btn>
        <div aria-label="视图模式" class="view-switch" role="group">
          <span
              :class="{'is-list': viewMode === 'list'}"
              aria-hidden="true"
              class="view-switch-thumb"
          />
          <button
              :aria-pressed="viewMode === 'poster'"
              :class="{'is-active': viewMode === 'poster'}"
              aria-label="海报墙模式"
              :title="apple ? '海报墙' : undefined"
              class="view-switch-btn"
              type="button"
              @click="setViewMode('poster')"
          >
            <v-icon icon="mdi-view-grid-outline" size="18"/>
            <span>海报墙</span>
          </button>
          <button
              :aria-pressed="viewMode === 'list'"
              :class="{'is-active': viewMode === 'list'}"
              aria-label="列表模式"
              :title="apple ? '列表' : undefined"
              class="view-switch-btn"
              type="button"
              @click="setViewMode('list')"
          >
            <v-icon icon="mdi-view-list-outline" size="18"/>
            <span>列表</span>
          </button>
        </div>
      </div>

      <!-- 星期条：这就是「一键按星期看」。今天排在最前，后端已经排好序 -->
      <p v-if="apple && shownWeeks.length === 1" class="apl-source-day" role="status">
        {{ shownWeeks[0].label }} · {{ shownItems.length }} 部
      </p>
      <v-tabs v-else-if="shownWeeks.length" v-model="weekTab" class="weekbar" density="comfortable" show-arrows
              :aria-label="apple ? '按播出日筛选' : undefined">
        <v-tab v-for="(w, i) in shownWeeks" :key="w.label" :value="i">
          {{ w.label }}
          <span v-if="apple" class="apl-source-count">{{ w.items.length }}</span>
          <v-chip v-else class="ml-2" size="x-small" variant="tonal">{{ w.items.length }}</v-chip>
        </v-tab>
      </v-tabs>
      <v-divider/>

      <v-card-text ref="listScroll" class="body">
        <div v-if="pendingSearch" class="detail-empty" role="status">
          <p>{{ keyword.trim() ? '按回车或点「搜索」查找番剧。' : '已清空关键词。' }}</p>
          <v-btn v-if="!keyword.trim()" color="primary" variant="text" @click="search">查看季度列表</v-btn>
        </div>
        <!-- 骨架屏：按当前视图形态占位，切视图或加载时不跳动 -->
        <div v-else-if="loading && viewMode === 'poster'" class="poster-grid" role="status" aria-label="正在载入番剧列表">
          <div v-for="i in 12" :key="i" class="poster-skeleton">
            <div class="sk poster-skeleton-img"/>
            <div class="poster-skeleton-info">
              <div class="sk poster-skeleton-line"/>
              <div class="sk poster-skeleton-line poster-skeleton-line--short"/>
            </div>
          </div>
        </div>

        <div v-else-if="loading" class="grid" role="status" aria-label="正在载入番剧列表">
          <v-skeleton-loader v-for="i in 8" :key="i" class="rounded-lg" type="list-item-avatar-two-line"/>
        </div>

        <div v-else-if="apple && listFailed" class="detail-empty" role="status">
          <p>暂时无法载入 {{ meta.name }} 番剧列表</p>
          <small>{{ listFailed }}</small>
          <v-btn color="primary" variant="text" @click="fetchList">重新载入</v-btn>
        </div>
        <div v-else-if="apple && !shownItems.length" class="detail-empty" role="status">
          <v-icon :icon="keyword.trim() ? 'mdi-magnify' : 'mdi-calendar-week'" size="30"/>
          <p>{{ keyword.trim() || pin.bgmUrl ? '没有找到匹配的番剧' : '这个季度暂无番剧' }}</p>
          <v-btn v-if="keyword.trim() || pin.bgmUrl" color="primary" variant="text" @click="clearSearch">查看季度列表</v-btn>
          <v-btn v-else color="primary" variant="text" @click="fetchList">重新载入</v-btn>
        </div>
        <v-empty-state v-else-if="!weeks.length" icon="mdi-calendar-remove"
                       text="换个关键词或季度再试" title="这里还没有番剧"/>

        <Transition v-else mode="out-in" name="view-fade">
          <!-- ── 海报墙模式（PC 大海报墙，点开走宽敞的字幕组详情子弹窗） ── -->
          <div v-if="viewMode === 'poster'" :key="apple ? 'poster' + weekTab : 'poster'" class="poster-grid">
          <div
              v-for="it in shownItems"
              :key="it.key"
              :class="['poster-card', 'tile', {open: detailItem?.key === it.key, 'has-basket': basketCountOf(it) > 0}]">
            <button class="poster-btn tile-head" type="button" :aria-haspopup="apple ? 'dialog' : undefined"
                    @click="openDetail(it, $event)">
              <div class="poster-media">
                <component :is="Poster" :proxy="apple || undefined"
                    v-if="it.cover && !brokenCovers[it.key]"
                    :alt="apple ? '' : it.title"
                    :src="coverOf(it.cover)"
                    class="poster-img"
                    decoding="async"
                    loading="lazy"
                    @error="brokenCovers[it.key] = true"/>
                <div v-else class="poster-ph">
                  <v-icon icon="mdi-television-classic" size="36"/>
                </div>

                <span v-if="apple && it.exists" class="apl-subscribed poster-subscribed">
                  <v-icon icon="mdi-check" size="15"/>已订阅
                </span>
                <div v-if="(!apple && it.exists) || basketCountOf(it) > 0" class="poster-badges-left">
                  <span v-if="!apple && it.exists" class="poster-pill poster-pill--sub">已订阅</span>
                  <span v-if="basketCountOf(it) > 0" class="poster-pill poster-pill--picked">
                    已选 {{ basketCountOf(it) }}
                  </span>
                </div>

                <span v-if="it.score" class="poster-pill poster-pill--score">
                  <v-icon v-if="apple" icon="mdi-star" size="12"/><template v-else>★</template> {{ it.score.toFixed(1) }}
                </span>
              </div>

              <div class="poster-info">
                <div :title="it.title" class="poster-title">{{ it.title }}</div>
                <div v-if="!apple" class="poster-cue-row">
                  <span v-if="basketCountOf(it) > 0" class="poster-cue poster-cue--picked">
                    已选 {{ basketCountOf(it) }} 个字幕组
                  </span>
                  <span v-else class="poster-cue">选择字幕组 →</span>
                </div>
              </div>
            </button>
          </div>
        </div>

          <!-- ── 列表模式（单列快速内联展开） ── -->
          <div v-else :key="apple ? 'list' + weekTab : 'list'" class="grid">
          <div v-for="it in shownItems" :key="it.key"
               :class="{open: apple ? detailItem?.key === it.key : openKey === it.key}" class="tile">
            <button class="tile-head" type="button" :aria-haspopup="apple ? 'dialog' : undefined"
                    @click="apple ? openDetail(it, $event) : toggleItem(it)">
              <div class="cover">
                <component :is="Poster" :proxy="apple || undefined"
                    v-if="it.cover && !brokenCovers[it.key]"
                    :alt="apple ? '' : it.title"
                    :src="coverOf(it.cover)"
                    class="cover-img"
                    decoding="async"
                    loading="lazy"
                    @error="brokenCovers[it.key] = true"/>
                <div v-else class="cover-ph">
                  <v-icon icon="mdi-television-classic" size="24"/>
                </div>
                <span v-if="!apple && it.exists" class="flag">已订阅</span>
              </div>
              <div class="tile-meta">
                <div class="tile-title" :title="it.title">{{ it.title }}</div>
                <!-- 展不展开右边那颗箭头已经说清楚了，不用再写一遍「看字幕组」 -->
                <div v-if="it.score || (apple && it.exists) || basketCountOf(it) > 0" class="tile-sub">
                  <span v-if="it.score" class="score">
                    <v-icon v-if="apple" icon="mdi-star" size="13"/><template v-else>★</template> {{ it.score.toFixed(1) }}
                  </span>
                  <span v-if="apple && it.exists" class="apl-subscribed"><v-icon icon="mdi-check" size="16"/>已订阅</span>
                  <span v-if="basketCountOf(it) > 0" class="tile-picked-badge">已选 {{ basketCountOf(it) }}</span>
                </div>
              </div>
              <v-icon :class="{flip: openKey === it.key}" class="chev"
                      :icon="apple ? 'mdi-chevron-right' : 'mdi-chevron-down'" size="20"/>
            </button>

            <v-expand-transition>
              <div v-if="!apple && openKey === it.key" class="groups">
                <div v-if="groupLoadingKey === it.key" class="groups-load">
                  <v-progress-circular aria-label="正在载入字幕组" indeterminate size="22" width="2"/>
                </div>
                <template v-else>
                  <div v-for="g in groups[it.key] || []" :key="g.rss">
                    <div class="group">
                      <v-checkbox-btn :model-value="inBasket(g)" density="compact"
                                      @update:model-value="toggleBasket(it, g)"/>
                      <div class="group-meta">
                        <!-- 已订阅就挂在组名右边：挑组的时候要的就是「这一部、这个组，我订过没有」 -->
                        <div class="group-title">
                          <span class="group-name">{{ g.label }}</span>
                          <v-chip
                              v-if="subscribedBy(g)" class="group-flag" color="success" size="x-small"
                              :title="`已订阅：${subscribedBy(g)}`" variant="tonal">
                            已订阅
                          </v-chip>
                        </div>
                        <div v-if="g.sub" class="group-sub">{{ g.sub }}</div>
                        <div v-if="g.tags?.length" class="group-tags">
                          <v-chip v-for="t in g.tags" :key="t" size="x-small" variant="tonal">{{ t }}</v-chip>
                        </div>
                      </div>
                      <v-btn color="primary" prepend-icon="mdi-plus" size="small" variant="tonal"
                             :title="subscribedBy(g) ? `这个组已经在订阅「${subscribedBy(g)}」里，再添加会撞名` : '添加这条订阅'"
                             @click="openMatch(it, g)">
                        添加
                      </v-btn>
                      <!-- 展开看这个组最近发了什么：命名、体积、发布时间，
                           订之前扫一眼就知道这个组合不合适 -->
                      <v-btn v-if="g.items.length" :icon="openRss === g.rss ? 'mdi-chevron-up' : 'mdi-chevron-down'"
                             :title="openRss === g.rss ? '收起最近资源' : '看最近资源'" size="small" variant="text"
                             @click="openRss = openRss === g.rss ? '' : g.rss"/>
                    </div>

                    <v-expand-transition>
                      <div v-if="openRss === g.rss" class="res">
                        <div v-for="(r, ri) in g.items" :key="ri" class="res-row">
                          <div class="res-meta">
                            <div class="res-title">{{ r.title }}</div>
                            <div class="res-sub">{{ [r.size, r.time].filter(Boolean).join(' · ') }}</div>
                          </div>
                          <v-btn v-if="r.magnet" icon="mdi-magnet" size="x-small" title="复制磁力链接"
                                 variant="text" @click="copyMagnet(r.magnet)"/>
                          <v-btn v-if="r.torrent" :href="r.torrent" icon="mdi-download-outline" rel="noopener"
                                 size="x-small" target="_blank" title="下载种子" variant="text"/>
                        </div>
                      </div>
                    </v-expand-transition>
                  </div>
                  <a v-if="it.link" :href="it.link" class="group-link touch-link" rel="noopener" target="_blank">
                    在 {{ meta.name }} 打开
                    <v-icon icon="mdi-open-in-new" size="13"/>
                  </a>
                </template>
              </div>
            </v-expand-transition>
          </div>
        </div>
        </Transition>
      </v-card-text>

      <!-- 选了才出现：没选东西时摆一条灰工具条只会让人以为坏了 -->
      <v-slide-y-reverse-transition>
        <div v-if="basket.length" class="basket">
          <button v-if="apple" type="button" class="apl-choice-summary" aria-haspopup="dialog" @click="showReview">
            <span aria-live="polite">
              已选 {{ basket.length }} 组
              <small v-if="hiddenChoices">{{ hiddenChoices }} 组未显示</small>
            </span>
            <v-icon icon="mdi-chevron-up" size="15"/>
          </button>
          <span v-else class="text-body-2">已选 {{ basket.length }} <span>个字幕组</span></span>
          <v-spacer/>
          <v-btn :size="apple ? 'default' : 'small'" variant="text" @click="basket = []">清空</v-btn>
          <v-btn color="primary" :prepend-icon="apple ? undefined : 'mdi-playlist-plus'"
                 :size="apple ? 'default' : 'small'" variant="flat"
                 @click="handOffBasket">
            {{ apple && hiddenChoices ? '核对已选' : '下一步' }}<template v-if="!apple">（{{ basket.length }}）</template>
          </v-btn>
        </div>
      </v-slide-y-reverse-transition>
    </v-card>
  </v-dialog>

  <!-- Apple 下列表也复用这层，给长组名、版本信息和资源清单留出整行。 -->
  <v-dialog
      :fullscreen="fullscreen"
      :class="{'apl-step': apple}"
      :inert="apple && (!!matchFor || reviewOpen || !detailItem) || undefined"
      :aria-hidden="apple && (!!matchFor || reviewOpen) || undefined"
      :transition="apple ? 'apl-push' : undefined"
      :max-width="fullscreen ? undefined : apple ? 680 : 820"
      :model-value="!!detailItem"
      :aria-label="apple ? '选择字幕组' : undefined"
      scroll-strategy="none"
      scrollable
      @update:model-value="v => { if (!v) closeDetail() }">
    <v-card v-if="shownDetail" class="detail-card" :class="{'apl-source-detail': apple}">
      <GlassLayer v-if="GlassLayer && !fullscreen" kind="sheet" :radius="26"/>
      <v-card-title v-if="apple">
        <v-btn color="primary" prepend-icon="mdi-chevron-left" variant="text" @click="closeDetail">返回</v-btn>
        选择字幕组
      </v-card-title>
      <div class="detail-scroll" :tabindex="apple ? 0 : undefined"
           :role="apple ? 'region' : undefined" :aria-label="apple ? '字幕组与最近资源' : undefined">
        <div class="detail-head">
          <div class="detail-cover">
            <component :is="Poster" :proxy="apple || undefined"
                v-if="shownDetail.cover && !brokenCovers[shownDetail.key]"
                :alt="apple ? '' : shownDetail.title"
                :src="coverOf(shownDetail.cover)"
                class="detail-cover-img"
                decoding="async"
                @error="brokenCovers[shownDetail.key] = true"/>
            <div v-else class="cover-ph">
              <v-icon icon="mdi-television-classic" size="26"/>
            </div>
          </div>

          <div class="detail-meta">
            <div class="detail-title">{{ shownDetail.title }}</div>
            <div class="detail-badges">
              <span v-if="shownDetail.score" class="detail-score">
                <v-icon v-if="apple" icon="mdi-star" size="13"/><template v-else>★</template> {{ shownDetail.score.toFixed(1) }}
              </span>
              <span v-if="apple && shownDetail.exists" class="apl-subscribed"><v-icon icon="mdi-check" size="16"/>已订阅</span>
              <v-chip v-else-if="shownDetail.exists" color="success" size="x-small" variant="tonal">已订阅</v-chip>
              <span v-if="apple && basketCountOf(shownDetail)" class="detail-picked">已选 {{ basketCountOf(shownDetail) }} 组</span>
              <v-chip v-else-if="basketCountOf(shownDetail) > 0" color="primary" size="x-small" variant="flat">
                已选 {{ basketCountOf(shownDetail) }}
              </v-chip>
              <a v-if="shownDetail.link" :href="shownDetail.link" class="detail-link touch-link"
                 rel="noopener noreferrer" target="_blank">
                在 {{ meta.name }} 打开
                <v-icon icon="mdi-open-in-new" size="13"/>
              </a>
            </div>
          </div>

          <v-btn v-if="!apple" aria-label="关闭" class="detail-close" icon="mdi-close" size="small" variant="text"
                 @click="closeDetail"/>
        </div>

        <v-divider v-if="!apple"/>

        <v-card-text ref="detailBody" class="detail-body">
          <template v-if="apple && allGroups.length">
            <div v-if="allGroups.length > 1" class="apl-group-filter">
              <v-text-field v-model="groupKeyword" placeholder="筛选字幕组或版本" aria-label="筛选字幕组或版本"
                            density="compact" clearable flat hide-details prepend-inner-icon="mdi-magnify" variant="solo-filled"/>
              <span role="status">{{ visibleGroups.length }} 组</span>
            </div>
            <p class="apl-source-note">
              {{ target === 'standby' ? '为当前订阅选择一个或多个备用源。'
                : preset ? '请选择同一部番剧。第一个字幕组作为主源，其余作为备用源。'
                : '可勾选多个字幕组。同一部番剧的第一个组作为主源，其余作为备用源。' }}
            </p>
            <p v-if="aniStore.loadFailed" role="status" class="apl-source-note">订阅记录载入失败，部分已订阅标记可能缺失。</p>
          </template>
          <div v-if="groupLoadingKey === shownDetail.key" class="groups-load" role="status">
            <v-progress-circular :aria-hidden="apple" aria-label="正在载入字幕组" indeterminate size="24" width="2"/>
            <span v-if="apple">正在载入字幕组…</span>
          </div>
          <div v-else-if="apple && groupFailure === shownDetail.key" class="detail-empty" role="status">
            <p>暂时无法载入字幕组</p>
            <small>{{ groupFailureText }}</small>
            <v-btn color="primary" variant="text" @click="ensureGroups(shownDetail)">重新载入</v-btn>
          </div>
          <div v-else-if="!allGroups.length" class="detail-empty" role="status">
            <p>这部番还没有可用的字幕组 RSS</p>
            <v-btn v-if="apple" color="primary" variant="text" @click="ensureGroups(shownDetail)">重新载入</v-btn>
          </div>
          <div v-else-if="!visibleGroups.length" class="detail-empty" role="status">
            <p>没有符合条件的字幕组</p>
            <v-btn color="primary" variant="text" @click="groupKeyword = ''">清除筛选</v-btn>
          </div>
          <div v-else class="detail-groups" :class="{'apl-fade-in': apple}">
            <div v-for="g in visibleGroups" :key="g.rss" :class="{'is-picked': apple && inBasket(g)}">
              <div class="group">
                <label v-if="apple" class="apl-group-check">
                  <input type="checkbox" :checked="inBasket(g)" :aria-label="'多选 ' + g.label"
                         @change="checkGroup($event, shownDetail, g)"/>
                  <span><v-icon v-if="inBasket(g)" icon="mdi-check" size="17"/></span>
                </label>
                <v-checkbox-btn v-else :model-value="inBasket(g)" density="compact" @update:model-value="toggleBasket(shownDetail, g)"/>
                <div class="group-meta">
                  <div class="group-title">
                    <span class="group-name">{{ g.label }}</span>
                    <span v-if="apple && subscribedBy(g)" class="apl-subscribed" :title="'已订阅《' + subscribedBy(g) + '》'">
                      <v-icon icon="mdi-check" size="16"/>已订阅
                    </span>
                    <v-chip
                        v-else-if="subscribedBy(g)" class="group-flag" color="success" size="x-small"
                        :title="`已订阅：${subscribedBy(g)}`" variant="tonal">
                      已订阅
                    </v-chip>
                  </div>
                  <button v-if="apple && inBasket(g)" class="apl-choice-version" type="button" aria-haspopup="dialog"
                          @click="retainTrigger($event); openMatch(shownDetail, g, true)">
                    {{ choiceOf(g)?.version }} <v-icon icon="mdi-chevron-right" size="14"/>
                  </button>
                  <div v-else-if="apple && g.tags?.length" class="group-sub">{{ g.tags.join(' · ') }}</div>
                  <div v-if="g.sub" class="group-sub">{{ g.sub }}</div>
                  <div v-if="!apple && g.tags?.length" class="group-tags">
                    <v-chip v-for="t in g.tags" :key="t" size="x-small" variant="tonal">{{ t }}</v-chip>
                  </div>
                </div>
                <v-btn v-if="!apple || !basket.length" color="primary" :prepend-icon="apple ? undefined : 'mdi-plus'"
                       :size="apple ? 'default' : 'small'" :variant="apple ? 'text' : 'tonal'"
                       :aria-label="apple ? (preset ? '选择 ' : '添加 ') + g.label : undefined"
                       :title="subscribedBy(g) ? `已在《${subscribedBy(g)}》中订阅该组` : '选择字幕组和版本'"
                       @click="retainTrigger($event); openMatch(shownDetail, g)">
                  {{ apple && preset ? '选择' : '添加' }}
                </v-btn>
                <button v-if="apple && g.items.length" class="apl-source-recent" type="button"
                        :aria-label="g.label + ' 最近资源'" :aria-expanded="openRss === g.rss"
                        @click="openRss = openRss === g.rss ? '' : g.rss">
                  最近资源 <v-icon icon="mdi-chevron-down" size="15"/>
                </button>
                <v-btn v-else-if="g.items.length" :icon="openRss === g.rss ? 'mdi-chevron-up' : 'mdi-chevron-down'"
                       :title="openRss === g.rss ? '收起最近资源' : '看最近资源'" size="small" variant="text"
                       @click="openRss = openRss === g.rss ? '' : g.rss"/>
              </div>

              <v-expand-transition>
                <div v-if="openRss === g.rss" class="res">
                  <div v-for="(r, ri) in g.items" :key="ri" class="res-row">
                    <div class="res-meta">
                      <div class="res-title">{{ r.title }}</div>
                      <div class="res-sub">{{ [r.size, r.time].filter(Boolean).join(' · ') }}</div>
                    </div>
                    <v-btn v-if="r.magnet" :icon="apple ? 'mdi-content-copy' : 'mdi-magnet'" :size="apple ? 'default' : 'x-small'"
                           :aria-label="'复制磁力链接 ' + r.title" title="复制磁力链接"
                           variant="text" @click="copyMagnet(r.magnet)"/>
                    <v-btn v-if="r.torrent" :href="r.torrent" icon="mdi-download-outline" rel="noopener noreferrer"
                           :size="apple ? 'default' : 'x-small'" target="_blank" title="下载种子"
                           :aria-label="'下载种子 ' + r.title" variant="text"/>
                  </div>
                </div>
              </v-expand-transition>
            </div>
          </div>
        </v-card-text>
      </div>

      <v-slide-y-reverse-transition>
        <div v-if="basket.length" class="basket">
          <button v-if="apple" type="button" class="apl-choice-summary" aria-haspopup="dialog" @click="showReview">
            <span aria-live="polite">
              已选 {{ basket.length }} 组
              <small v-if="hiddenChoices">{{ hiddenChoices }} 组未显示</small>
            </span>
            <v-icon icon="mdi-chevron-up" size="15"/>
          </button>
          <span v-else class="text-body-2">已选 {{ basket.length }} <span>个字幕组</span></span>
          <v-spacer/>
          <v-btn :size="apple ? 'default' : 'small'" variant="text" @click="closeDetail">继续浏览</v-btn>
          <v-btn color="primary" :prepend-icon="apple ? undefined : 'mdi-playlist-plus'"
                 :size="apple ? 'default' : 'small'" variant="flat"
                 @click="handOffBasket">
            {{ apple && hiddenChoices ? '核对已选' : '下一步' }}<template v-if="!apple">（{{ basket.length }}）</template>
          </v-btn>
        </div>
      </v-slide-y-reverse-transition>
    </v-card>
  </v-dialog>

  <!-- 跨星期、跨季度及筛选后仍可按番剧核对实际提交顺序。 -->
  <v-dialog v-if="apple" v-model="reviewOpen" aria-label="已选字幕组" max-width="560" scrollable
            :inert="!!matchFor || !reviewOpen || undefined" scroll-strategy="none" @after-leave="restoreAfterReview">
    <v-card class="apl-source-match apl-source-review">
      <GlassLayer v-if="GlassLayer" kind="sheet" :radius="26"/>
      <v-card-title>已选字幕组</v-card-title>
      <v-divider/>
      <v-card-text>
        <p v-if="basket.length" role="status" class="apl-source-note">{{ byShow.length }} 部番剧 · {{ basket.length }} 个字幕组</p>
        <p v-else class="detail-empty" role="status">还没有选择字幕组</p>
        <section v-for="rows in byShow" :key="rows[0].item.key" class="review-show">
          <h3>{{ rows[0].item.title }}</h3>
          <div v-for="(row, i) in rows" :key="row.group.rssKey" class="review-choice">
            <button type="button" class="review-version" aria-haspopup="dialog"
                    @click="retainTrigger($event); openMatch(row.item, row.group, true)">
              <strong>{{ row.group.label }}</strong>
              <span>{{ target === 'standby' ? '备用源' : i ? '备用 ' + i : '主源' }} · {{ row.version }}</span>
              <v-icon icon="mdi-chevron-right" size="15"/>
            </button>
            <button type="button" class="remove-choice" :aria-label="'移除 ' + row.group.label" title="移除"
                    @click="removeChoice($event, row)">
              <v-icon icon="mdi-close-circle" size="20"/>
            </button>
          </div>
        </section>
      </v-card-text>
      <v-divider/>
      <v-card-actions>
        <v-btn class="review-back" variant="text" @click="reviewOpen = false">返回</v-btn>
        <v-spacer/>
        <v-btn v-if="basket.length" color="primary" variant="flat" @click="handOffBasket">下一步</v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>

  <!-- 匹配规则：一个字幕组常常同时发简繁 / 多分辨率，不挑就会一集下好几遍 -->
  <v-dialog :model-value="!!matchFor" :inert="apple && !matchFor || undefined" max-width="520" scroll-strategy="none" :scrollable="apple"
            :aria-label="apple ? '选择下载版本' : undefined" @update:model-value="matchFor = null">
    <v-card v-if="shownMatch" :class="{'apl-source-match': apple}">
      <GlassLayer v-if="GlassLayer" kind="sheet" :radius="26"/>
      <v-card-title :class="{'pt-4': !apple}">{{ apple ? '选择下载版本' : '选择要下载的版本' }}</v-card-title>
      <v-card-subtitle v-if="!apple" class="pb-4">{{ shownMatch.group.label }} · {{ shownMatch.item.title }}</v-card-subtitle>
      <v-divider/>
      <v-card-text :class="{'py-3': !apple}">
        <p v-if="apple" class="apl-source-note">{{ shownMatch.group.label }} · {{ shownMatch.item.title }}</p>
        <p v-if="apple && matchConflict" class="apl-source-conflict" role="alert">{{ matchConflict }}</p>
        <p v-else-if="apple && !preset && subscribedBy(shownMatch.group)" class="apl-source-note">
          <template v-if="subscribedBy(shownMatch.group) === shownMatch.item.title">已订阅这个字幕组，请确认是否需要再次添加。</template>
          <template v-else>已在《{{ subscribedBy(shownMatch.group) }}》中订阅该组。继续添加前请核对是否重复。</template>
        </p>
        <v-radio-group v-if="!apple || !matchConflict" v-model="matchPick" hide-details :aria-label="apple ? '下载版本' : undefined">
          <v-radio v-for="(opt, i) in matchOptions" :key="i" :value="i"
                   :true-icon="apple ? 'mdi-check' : undefined">
            <template #label>
              <span v-if="apple">{{ opt.length ? opt.map(o => o.label || o.regex).join(' · ') : '全部版本' }}</span>
              <div v-else class="d-flex flex-wrap ga-2 py-1">
                <v-chip v-for="o in opt" :key="o.regex" size="small" variant="tonal">{{ o.label }}</v-chip>
                <v-chip v-if="!opt.length" color="success" size="small" variant="tonal">全部</v-chip>
              </div>
            </template>
          </v-radio>
        </v-radio-group>
        <p v-if="apple && !matchConflict" class="apl-source-note">
          {{ matchOptions.length > 1 ? '选择「全部版本」可能会下载同一集的多个版本。' : '此组没有提供版本选项，可在订阅信息中设置匹配规则。' }}
        </p>
        <v-checkbox v-if="needsCheck" v-model="verified" hide-details
                    :label="'无法自动核对编号。我已确认所选番剧与《' + (preset?.title || '当前订阅') + '》一致。'"/>
      </v-card-text>
      <v-divider/>
      <v-card-actions :class="{'pa-3': !apple}">
        <v-spacer/>
        <v-btn variant="text" @click="matchFor = null">取消</v-btn>
        <v-btn v-if="!apple || !matchConflict" color="primary" variant="flat" :disabled="needsCheck && !verified"
               @click="confirmMatch">确定</v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>

<style scoped>
.browser {
    display: flex;
    flex-direction: column;
}

/* 工具条：搜索 + 季度 + 按钮 + 视图切换；窄屏自动换行避免横向溢出 */
.toolbar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 12px;
    padding: 0 20px 16px;
}

.tool-search {
    flex: 1 1 240px;
    min-width: 0;
}

.tool-season {
    flex: 0 1 170px;
    min-width: 140px;
}

/* 和 comfortable 的输入框同高，并排放着才像一排 */
.tool-btn {
    height: 48px;
    border-radius: var(--acg-r-md, 10px);
}

.view-switch {
    position: relative;
    flex: 0 0 auto;
    display: inline-grid;
    grid-template-columns: 1fr 1fr;
    align-items: stretch;
    height: 48px;
    padding: 3px;
    border-radius: var(--acg-r-md, 10px);
    border: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
    background: rgba(var(--v-theme-on-surface), .04);
    isolation: isolate;
}

.view-switch-thumb {
    position: absolute;
    top: 3px;
    bottom: 3px;
    left: 3px;
    z-index: 0;
    width: calc(50% - 3px);
    border-radius: calc(var(--acg-r-md, 10px) - 2px);
    background: linear-gradient(
        180deg,
        rgba(var(--v-theme-primary), .22) 0%,
        rgba(var(--v-theme-primary), .13) 100%
    );
    border: 1px solid rgba(var(--v-theme-primary), .42);
    box-shadow:
        inset 0 1px 0 rgba(255, 255, 255, .2),
        0 2px 8px rgba(var(--v-theme-primary), .18);
    pointer-events: none;
    transform: translate3d(0, 0, 0);
    transition: transform 260ms cubic-bezier(0.22, 1, 0.36, 1);
    will-change: transform;
}

.view-switch-thumb.is-list {
    transform: translate3d(100%, 0, 0);
}

.view-switch-btn {
    position: relative;
    z-index: 1;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    min-width: 36px;
    min-height: 36px;
    padding: 0 14px;
    border: 0;
    border-radius: calc(var(--acg-r-md, 10px) - 2px);
    background: transparent;
    color: rgba(var(--v-theme-on-surface), .74);
    font-size: 13px;
    font-weight: 600;
    white-space: nowrap;
    cursor: pointer;
    user-select: none;
    transition:
        color 200ms cubic-bezier(0.22, 1, 0.36, 1),
        transform 180ms cubic-bezier(0.34, 1.56, 0.64, 1);
}

.view-switch-btn:hover:not(.is-active) {
    color: rgb(var(--v-theme-on-surface));
}

.view-switch-btn:active {
    transform: scale(0.96);
}

.view-switch-btn.is-active {
    color: rgb(var(--v-theme-primary));
}

.view-switch-btn:focus-visible {
    outline: 2px solid rgb(var(--v-theme-primary));
    outline-offset: -2px;
}

.view-fade-enter-active,
.view-fade-leave-active {
    transition:
        opacity 160ms cubic-bezier(0.22, 1, 0.36, 1),
        transform 180ms cubic-bezier(0.22, 1, 0.36, 1);
}

.view-fade-enter-from {
    opacity: 0;
    transform: translate3d(0, 6px, 0);
}

.view-fade-leave-to {
    opacity: 0;
    transform: translate3d(0, -4px, 0);
}

.weekbar {
    padding: 0 12px;
}

.body {
    padding: 20px;
}

/* ══════════ 海报墙模式（PC 宽屏大海报，60fps 合成器动效） ══════════ */
.poster-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(176px, 1fr));
    gap: 16px;
    align-items: start;
}

.poster-card {
    border: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
    border-radius: var(--acg-r-lg, 14px);
    background: rgba(var(--v-theme-on-surface), .025);
    overflow: hidden;
    content-visibility: auto;
    contain-intrinsic-size: auto 310px;
    transition:
        transform var(--m-dur, 200ms) var(--m-ease, ease),
        border-color var(--m-dur, 200ms) var(--m-ease, ease);
}

.poster-card.has-basket,
.poster-card.open {
    border-color: rgba(var(--v-theme-primary), .65);
}

.poster-btn {
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: 0;
    width: 100%;
    padding: 0;
    border: 0;
    background: none;
    color: inherit;
    text-align: left;
    cursor: pointer;
}

.poster-media {
    position: relative;
    width: 100%;
    aspect-ratio: 2 / 3;
    overflow: hidden;
    background: rgba(var(--v-theme-on-surface), .07);
}

.poster-img {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: cover;
    transition: transform var(--m-dur, 220ms) var(--m-ease, ease);
}

.poster-ph {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 100%;
    height: 100%;
    color: rgba(var(--v-theme-on-surface), .35);
}

/* 角标：纯半透明深底/实色胶囊，严禁 backdrop-filter，保证 60+ 番剧滚动 60fps */
.poster-badges-left {
    position: absolute;
    top: 8px;
    left: 8px;
    z-index: 1;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 5px;
    pointer-events: none;
}

.poster-pill {
    display: inline-flex;
    align-items: center;
    padding: 2px 7px;
    border-radius: var(--acg-r-sm, 6px);
    font-size: 11px;
    font-weight: 600;
    line-height: 1.45;
    letter-spacing: .01em;
    pointer-events: none;
}

.poster-pill--sub {
    background: rgba(16, 138, 68, .92);
    color: #fff;
}

.poster-pill--picked {
    background: rgb(var(--v-theme-primary));
    color: rgb(var(--v-theme-on-primary));
}

.poster-pill--score {
    position: absolute;
    top: 8px;
    right: 8px;
    z-index: 1;
    background: rgba(11, 16, 28, .82);
    color: #fbbf24;
}

.poster-info {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 10px 11px 11px;
}

.poster-title {
    font-size: 13.5px;
    font-weight: 600;
    line-height: 1.35;
    min-height: calc(13.5px * 1.35 * 2);
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    overflow: hidden;
}

.poster-cue-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: 11.5px;
}

.poster-cue {
    color: rgba(var(--v-theme-on-surface), .58);
    transition: color var(--m-dur, 180ms) var(--m-ease, ease);
}

.poster-cue--picked {
    color: rgb(var(--v-theme-primary));
    font-weight: 600;
}

@media (hover: hover) {
    .poster-card:hover {
        transform: translateY(-3px);
        border-color: rgba(var(--v-theme-primary), .55);
    }

    .poster-card:hover .poster-img {
        transform: scale(1.04);
    }

    .poster-card:hover .poster-cue {
        color: rgb(var(--v-theme-primary));
    }
}

.poster-skeleton {
    border-radius: var(--acg-r-lg, 14px);
    overflow: hidden;
    border: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
    background: rgba(var(--v-theme-on-surface), .02);
}

.poster-skeleton-img {
    width: 100%;
    aspect-ratio: 2 / 3;
    border-radius: 0;
}

.poster-skeleton-info {
    display: flex;
    flex-direction: column;
    gap: 7px;
    padding: 10px 11px 12px;
}

.poster-skeleton-line {
    height: 13px;
    border-radius: var(--acg-r-sm, 6px);
}

.poster-skeleton-line--short {
    width: 62%;
}

/* ══════════ 字幕组详情子弹窗（海报墙点击打开） ══════════ */
.detail-card {
    display: flex;
    flex-direction: column;
}

.detail-card:not(.apl-source-detail) .detail-scroll { display: contents; }
.apl-source-detail .detail-scroll {
    display: flex;
    flex-direction: column;
    min-height: 0;
    flex: 1 1 auto;
}
.detail-card:not(.apl-source-detail) .detail-body { overflow-y: auto; }

.detail-head {
    display: flex;
    align-items: flex-start;
    gap: 16px;
    padding: 18px 20px;
}

.detail-cover {
    flex: 0 0 auto;
    width: 72px;
    height: 100px;
    border-radius: var(--acg-r-md, 10px);
    overflow: hidden;
    background: rgba(var(--v-theme-on-surface), .07);
}

.detail-cover-img {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: cover;
}

.detail-meta {
    flex: 1 1 auto;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 10px;
}

.detail-title {
    font-size: 16.5px;
    font-weight: 700;
    line-height: 1.35;
    overflow-wrap: anywhere;
}

.detail-badges {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
}

.detail-score {
    display: inline-flex;
    align-items: center;
    padding: 2px 8px;
    border-radius: var(--acg-r-sm, 6px);
    background: rgba(var(--v-theme-warning), .14);
    color: rgb(var(--v-theme-warning));
    font-size: 12px;
    font-weight: 700;
}

.detail-link {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    font-size: 12.5px;
    color: rgb(var(--v-theme-primary));
    text-decoration: none;
}

.detail-link:hover {
    text-decoration: underline;
}

.detail-close {
    flex: 0 0 auto;
}

.detail-body {
    padding: 14px 20px 20px;
    min-height: 180px;
}

.detail-groups > div + div {
    margin-top: 6px;
}

.detail-empty > small {
    display: block;
    margin-block: 6px 10px;
    overflow-wrap: anywhere;
    font-size: var(--apl-caption);
}
.detail-empty {
    padding: 36px 0;
    text-align: center;
    font-size: 13.5px;
    color: rgba(var(--v-theme-on-surface), .58);
}

/* ══════════ 列表模式（单列快速内联展开） ══════════ */
/*
 * 一行一部番，不排多列：展开后「最近资源」的种子名横向空间充足，折行可看全。
 */
.grid {
    display: grid;
    grid-template-columns: 1fr;
    gap: 10px;
    align-items: start;
}

.grid > .tile {
    border: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
    border-radius: var(--acg-r-lg, 14px);
    background: rgba(var(--v-theme-on-surface), .02);
    overflow: hidden;
    transition: border-color var(--m-dur, 200ms) var(--m-ease, ease), background-color var(--m-dur, 200ms) var(--m-ease, ease);
}

.grid > .tile:hover {
    border-color: rgba(var(--v-theme-primary), .5);
    background: rgba(var(--v-theme-on-surface), .05);
}

/* 展开的那张：边框再深一点，表示「当前在看这个」 */
.grid > .tile.open {
    border-color: rgba(var(--v-theme-primary), .6);
}

.grid > .tile > .tile-head {
    display: flex;
    align-items: center;
    gap: 14px;
    width: 100%;
    padding: 10px 12px;
    text-align: left;
    background: none;
    border: 0;
    color: inherit;
    cursor: pointer;
}

.cover {
    position: relative;
    flex: 0 0 auto;
    width: 64px;
    height: 90px;
    border-radius: var(--acg-r-md, 10px);
    overflow: hidden;
    background: rgba(var(--v-theme-on-surface), .06);
}

.cover-img {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: cover;
}

.cover-ph {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 100%;
    height: 100%;
    color: rgba(var(--v-theme-on-surface), .38);
}

.flag {
    position: absolute;
    inset: auto 0 0 0;
    border-radius: 0 0 var(--acg-r-md, 10px) var(--acg-r-md, 10px);
    padding: 2px 0;
    font-size: 10.5px;
    font-weight: 600;
    text-align: center;
    color: #fff;
    background: rgba(16, 138, 68, .9);
}

.tile-meta {
    flex: 1 1 auto;
    min-width: 0;
}

.tile-title {
    font-size: 14px;
    font-weight: 600;
    line-height: 1.38;
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    overflow: hidden;
}

.tile-sub {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    margin-top: 6px;
    font-size: 12px;
    color: rgba(var(--v-theme-on-surface), .62);
}

.tile-picked-badge {
    display: inline-flex;
    align-items: center;
    padding: 1px 7px;
    border-radius: var(--acg-r-sm, 6px);
    background: rgba(var(--v-theme-primary), .14);
    color: rgb(var(--v-theme-primary));
    font-size: 11px;
    font-weight: 600;
}

.score {
    color: rgb(var(--v-theme-warning));
    font-weight: 600;
}

.chev {
    flex: 0 0 auto;
    color: rgba(var(--v-theme-on-surface), .5);
    transition: transform .2s;
}

.chev.flip {
    transform: rotate(180deg);
}

.groups {
    padding: 6px 12px 12px;
    border-top: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
}

.groups-load {
    display: flex;
    justify-content: center;
    padding: 22px 0;
}

/* 每个字幕组一行，行与行之间 6px —— 挨着放会分不清哪个复选框管哪一行 */
.group {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 8px 6px 8px 0;
    border-radius: var(--acg-r-md, 10px);
}

.groups > template + div,
.groups > div + div {
    margin-top: 6px;
}

.group:hover {
    background: rgba(var(--v-theme-on-surface), .04);
}

/* 复选框不许抢宽度（.v-selection-control 默认 flex: 1 0） */
.group > .v-checkbox-btn {
    flex: 0 0 auto;
}

.group-meta {
    flex: 1 1 auto;
    min-width: 0;
}

.group-title {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
}

.group-name {
    flex: 0 1 auto;
    min-width: 0;
    font-size: 13.5px;
    font-weight: 600;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.group-flag {
    flex: 0 0 auto;
}

.group-sub {
    margin-top: 2px;
    font-size: 11.5px;
    color: rgba(var(--v-theme-on-surface), .62);
}

.group-tags {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
    margin-top: 6px;
}

/* 资源列表：缩进一格挂在字幕组下面，视觉上从属关系一眼看得出来 */
.res {
    margin: 4px 0 8px 34px;
    padding-left: 12px;
    border-left: 2px solid rgba(var(--v-theme-primary), .3);
}

.res-row {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 5px 0;
}

.res-row + .res-row {
    border-top: 1px solid rgba(var(--v-border-color), calc(var(--v-border-opacity) * .6));
}

.res-meta {
    flex: 1 1 auto;
    min-width: 0;
}

.res-title {
    font-size: 12px;
    line-height: 1.4;
    overflow-wrap: anywhere;
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    overflow: hidden;
}

.res-sub {
    margin-top: 1px;
    font-size: 10.5px;
    color: rgba(var(--v-theme-on-surface), .6);
}

.group-link {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    margin: 10px 0 2px 6px;
    font-size: 12px;
    color: rgb(var(--v-theme-primary));
    text-decoration: none;
}

.group-link:hover {
    text-decoration: underline;
}

.basket {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px;
    padding: 10px 16px;
    border-top: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
    background: rgba(var(--v-theme-primary), .08);
}

@media (max-width: 599.98px) {
    .toolbar {
        padding: 0 14px 12px;
        gap: 10px;
    }

    .tool-season {
        flex: 1 1 130px;
    }

    .view-switch {
        height: 46px;
    }

    .body {
        padding: 12px 14px 16px;
    }

    .poster-grid {
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 10px;
    }

    .poster-info {
        padding: 8px 9px 9px;
    }

    .poster-title {
        font-size: 13px;
    }

    .cover {
        width: 54px;
        height: 74px;
    }

    .detail-head {
        padding: 14px 14px 12px;
        gap: 12px;
    }

    .detail-body {
        padding: 10px 14px 16px;
    }

    .res {
        margin-left: 16px;
    }
}

@media (prefers-reduced-motion: reduce) {
    .view-switch-thumb,
    .view-switch-btn,
    .view-fade-enter-active,
    .view-fade-leave-active,
    .poster-card,
    .poster-img,
    .poster-cue,
    .grid > .tile,
    .chev {
        transition: none;
    }

    .poster-card:hover,
    .poster-card:hover .poster-img {
        transform: none;
    }
}
</style>
