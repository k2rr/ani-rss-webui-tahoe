<script setup lang="ts">
import GlassLayer from './glass/GlassLayer.vue'
import LibraryLoadFailure from './LibraryLoadFailure.vue'
import Segments from './Segments.vue'
import {computed, onActivated, onDeactivated, ref} from 'vue'
import {useRouter} from 'vue-router'
import {fromNow} from '@shared/format'
import {transferKey, transferPercent} from '@/stores/torrents'
import {broadcastWeek} from './libraryCalendar'
import {reloadAction, rssAction} from './libraryActions'
import CoverImage from './CoverImage.vue'
import LibraryMenu from './LibraryMenu.vue'
import {useDashboard} from '@/composables/useDashboard'
import {useAniScreen} from '@/composables/useAniScreen'
import AniDialogs from '@/components/ani/AniDialogs.vue'
import AccountMenu from './AccountMenu.vue'
import SymbolIcon from './Symbol.vue'
import Spotlight from './Spotlight.vue'
import PosterShelf from './PosterShelf.vue'

const d = useDashboard()
const s = useAniScreen({loadOnMount: false})
const router = useRouter()
const {ani, torrents, firstLoad, recent, stalled} = d
const refreshOptions = () => [reloadAction(ani), rssAction(ani)]
const currentDate = ref(new Date())
const dateLabel = computed(() => new Intl.DateTimeFormat('zh-CN', {
  month: 'long', day: 'numeric', weekday: 'long',
}).format(currentDate.value).replace('星期', ' 星期'))
const selectedDay = ref(0)
const week = computed(() => broadcastWeek(ani.raw.weekList ?? [], currentDate.value.getDay()))
const today = computed(() => week.value[0].items)
const schedule = computed(() => week.value[selectedDay.value].items)
const watching = computed(() => ani.all.filter(a => a.enable))
const features = computed(() => {
  if (today.value.length) return {label: '今日放送', items: today.value}
  if (watching.value.length) return {label: '正在追番', items: watching.value}
  if (recent.value.length) return {label: '最近更新', items: recent.value.slice(0, 10)}
  return {label: '我的订阅', items: ani.all.slice(0, 10)}
})
const shelf = computed(() => {
  const recentOnly = recent.value.filter(a => a.id !== features.value.items[0]?.id)
  if (recentOnly.length) return {title: '最近更新', items: recentOnly.slice(0, 18)}
  return {title: '我的订阅', items: ani.all.filter(a => a.id !== features.value.items[0]?.id).slice(0, 18)}
})
function showLibrary(enabled = false) {
  ani.clearFilters()
  if (enabled) ani.status = 'on'
  void router.push('/subscriptions')
}

// 标签页跨夜后重新取服务端分组，避免沿用昨天的首组。无需触发 RSS 刷新。
function checkDate() {
  if (document.hidden) return
  const now = new Date()
  if (now.toDateString() !== currentDate.value.toDateString()) {
    currentDate.value = now
    selectedDay.value = 0
    // 即使昨天的请求还未返回，也要补读。store 只接受最后发出的请求。
    void ani.reload().catch(() => {})
  }
}
let timer: number
onActivated(() => {
  checkDate()
  document.addEventListener('visibilitychange', checkDate)
  timer = window.setInterval(checkDate, 60000)
})
onDeactivated(() => {
  document.removeEventListener('visibilitychange', checkDate)
  window.clearInterval(timer)
})
</script>

<template>
  <div class="apl-page dashboard">
    <header class="apl-page-head">
      <div class="heading">
        <h1>总览</h1>
        <span class="date">{{ dateLabel }}</span>
      </div>
      <div class="tools lg-tools">
        <LibraryMenu v-slot="{trigger}" :actions="refreshOptions">
          <button type="button" v-bind="trigger" class="apl-icon-btn" aria-label="刷新选项" title="刷新选项"
                  :disabled="ani.loading || ani.rssBusy" :aria-busy="ani.loading || ani.rssBusy">
            <v-progress-circular v-if="ani.loading || ani.rssBusy" :size="18" width="2" indeterminate aria-hidden="true"/>
            <SymbolIcon v-else name="refresh"/>
          </button>
        </LibraryMenu>
        <button type="button" class="apl-icon-btn" aria-label="添加订阅" title="添加订阅" @click="s.adding.value = true">
          <SymbolIcon name="plus" :size="22"/>
        </button>
        <div class="mobile-account"><AccountMenu/></div>
        <GlassLayer kind="bar" :radius="999"/>
      </div>
    </header>

    <LibraryLoadFailure v-if="ani.loadFailed && ani.all.length"/>
    <div v-if="firstLoad" role="status" aria-label="正在加载订阅">
      <div class="sk hero-loading"/>
      <div class="loading-posters"><div v-for="n in 6" :key="n" class="sk"/></div>
    </div>
    <template v-else-if="ani.all.length">
      <Spotlight :items="features.items" :label="features.label" :s="s"/>
      <PosterShelf v-if="shelf.items.length" class="section" :items="shelf.items" :title="shelf.title"
                   :show-time="s.prefs.showLastDownloadTime" @open="s.on.playlist" @all="showLibrary()"/>
    </template>
    <LibraryLoadFailure v-else-if="ani.loadFailed"/>
    <section v-else class="start">
      <SymbolIcon name="library" :size="48"/>
      <h2>还没有订阅</h2>
      <p>添加番剧后，就能在这里查看放送安排和剧集。</p>
      <button type="button" class="apl-primary" @click="s.adding.value = true">
        <SymbolIcon name="plus" :size="16"/>添加订阅
      </button>
    </section>

    <div v-if="!firstLoad" class="section overview">
      <section v-if="ani.all.length">
        <header class="row-heading">
          <h2>放送日历</h2>
          <button type="button" class="text-link" @click="showLibrary(true)">
            {{ ani.enabledCount }} 部在追 <SymbolIcon name="chevron-right" :size="13"/>
          </button>
        </header>
        <Segments class="week" role="group" aria-label="放送日">
          <button v-for="(entry, i) in week" :key="i" type="button" :aria-pressed="i === selectedDay"
                  :aria-label="entry.day + '，' + entry.items.length + ' 部'" @click="selectedDay = i">
            {{ entry.day }}
          </button>
        </Segments>
        <div aria-live="polite">
          <div :key="selectedDay" class="programmes">
            <p v-if="!schedule.length" class="hint">{{ week[selectedDay]?.day }}没有放送安排</p>
            <button v-for="a in schedule" :key="a.id" type="button" class="line"
                    :title="'查看剧集 · ' + (a.title || a.jpTitle || '未命名订阅')" @click="s.on.playlist(a)">
              <span class="thumb">
                <SymbolIcon name="tv" :size="16"/>
                <CoverImage v-if="a.cover" :src="a.cover" loading="lazy"/>
              </span>
              <span class="line-copy">
                <strong>{{ a.title || a.jpTitle || '未命名订阅' }}</strong>
                <span v-if="a.subgroup">{{ a.subgroup }}</span>
              </span>
              <span class="episodes">{{ a.currentEpisodeNumber ? '第 ' + a.currentEpisodeNumber + ' 集' : '待更新' }}</span>
              <SymbolIcon name="chevron-right" :size="14"/>
            </button>
          </div>
        </div>
      </section>
      <div>
        <section>
          <header class="row-heading">
            <h2>下载中</h2>
            <router-link to="/downloads?group=all" class="text-link">
              全部下载 <SymbolIcon name="chevron-right" :size="13"/>
            </router-link>
          </header>
          <p v-if="torrents.error" class="hint" role="status">暂时无法读取下载任务</p>
          <p v-else-if="!torrents.loaded" class="hint" role="status">正在读取下载任务…</p>
          <p v-else-if="!torrents.downloading.length" class="hint">未发现正在下载的任务</p>
          <router-link v-for="task in torrents.downloading.slice(0, 5)" v-else :key="transferKey(task)"
                       class="line" :to="{path: '/downloads', query: {group: 'all'}, state: {transferSearch: task.hash || task.name || ''}}">
            <span class="line-copy">
              <strong :title="task.name">{{ task.name || '未命名任务' }}</strong>
              <progress max="100" :value="task.progress" :aria-label="task.name || '下载进度'"/>
            </span>
            <span class="percent">{{ transferPercent(task.progress) }}</span>
          </router-link>
        </section>
        <section v-if="ani.all.length" class="section">
          <h2>疑似停更</h2>
          <p v-if="!d.config.loaded" class="hint">{{ d.config.loading ? '正在读取设置…' : '暂时无法读取停更检测设置' }}</p>
          <p v-else-if="d.config.config.procrastinating === false" class="hint">未开启停更检测</p>
          <template v-else>
            <p class="estimate">按上次下载时间估算，{{ d.config.config.procrastinatingDay ?? 14 }} 天未下载时列出。</p>
            <p v-if="!stalled.length" class="hint">暂无疑似停更的订阅</p>
            <button v-for="a in stalled" :key="a.id" type="button" class="line"
                    :title="'预览匹配结果 · ' + (a.title || a.jpTitle || '未命名订阅')" @click="s.on.preview(a)">
              <span class="line-copy">
                <strong>{{ a.title || a.jpTitle || '未命名订阅' }}</strong>
                <span>上次下载 · {{ fromNow(a.lastDownloadTime) }}</span>
              </span>
              <SymbolIcon name="chevron-right" :size="14"/>
            </button>
          </template>
        </section>
      </div>
    </div>
    <footer v-if="!firstLoad && ani.all.length" class="totals">
      <button type="button" @click="showLibrary()">{{ ani.total }} 部订阅</button>
      <button type="button" @click="showLibrary(true)">{{ ani.enabledCount }} 部已启用</button>
      <template v-if="torrents.loaded && !torrents.error">
        <router-link to="/downloads?group=downloading">{{ torrents.downloading.length }} 个下载中</router-link>
        <router-link to="/downloads?group=seeding">{{ torrents.seeding.length }} 个做种中</router-link>
      </template>
    </footer>
    <AniDialogs :s="s"/>
  </div>
</template>

<style scoped>
.dashboard { container-type: inline-size; }
.heading, .tools, .row-heading, .line, .text-link, .totals { display: flex; align-items: center; }
.heading { gap: 15px; align-items: baseline; }
.date { font-size: var(--apl-label); font-weight: 500; color: var(--apl-secondary); }
.tools { gap: 10px; }
.tools .mobile-account { display: none; }
.section { margin-top: clamp(26px, 2.7cqw, 38px); }
h2 { font-size: var(--apl-section); line-height: 1.28; font-weight: 660; }
.row-heading { justify-content: space-between; margin-bottom: 13px; }
.text-link {
  gap: 4px;
  min-height: 34px;
  font-size: var(--apl-label);
  color: var(--apl-accent);
  text-decoration: none;
}
.overview { display: grid; grid-template-columns: 1fr 1fr; gap: clamp(28px, 5cqw, 72px); }
.overview > * { min-width: 0; }
.week { width: 100%; }
.week button { padding-inline: 2px; min-width: 0; }
.week + div { margin-top: 10px; }
.estimate { margin-top: 6px; color: var(--apl-secondary); font-size: var(--apl-caption); }
.hint { margin-top: 12px; color: var(--apl-secondary); }
.line {
  width: 100%;
  gap: 13px;
  padding: 12px 0;
  font-size: var(--apl-caption);
  color: var(--apl-secondary);
  font-variant-numeric: tabular-nums;
  text-decoration: none;
  text-align: left;
}
.line + .line { border-top: 1px solid var(--apl-separator); }
.line-copy { display: grid; flex: 1; min-width: 0; gap: 3px; }
.line-copy strong {
  font-size: var(--apl-body);
  line-height: 1.45;
  font-weight: 550;
  color: var(--apl-text);
  text-overflow: ellipsis;
  white-space: nowrap;
  overflow: hidden;
}
.line-copy > span { overflow-wrap: anywhere; }
.line-copy progress {
  appearance: none;
  width: 100%;
  height: 4px;
  margin-top: 6px;
  overflow: hidden;
  border: none;
  border-radius: 3px;
  background-color: var(--apl-fill);
  accent-color: var(--apl-accent);
}
progress::-webkit-progress-bar { background-color: transparent; }
progress::-webkit-progress-value { background-color: var(--apl-accent); border-radius: 3px; }
.percent { min-width: 4.5ch; text-align: right; }
.episodes { white-space: nowrap; }
.thumb {
  display: grid;
  position: relative;
  flex: none;
  place-items: center;
  width: 38px;
  height: 49px;
  overflow: hidden;
  border-radius: 7px;
  background: var(--apl-fill);
}
.thumb img { position: absolute; width: 100%; height: 100%; object-fit: cover; }
.totals {
  gap: 4px 18px;
  flex-wrap: wrap;
  justify-content: center;
  margin-top: 42px;
  color: var(--apl-secondary);
  font-size: var(--apl-caption);
  font-variant-numeric: tabular-nums;
}
.totals > * { color: inherit; text-decoration: none; line-height: 36px; }
.start { display: grid; justify-items: center; gap: 10px; text-align: center; margin: 12vh 0; }
.start > svg, .start p { color: var(--apl-secondary); }
.start p { text-wrap: pretty; }
.start button { margin-top: 10px; }
.hero-loading { min-height: clamp(296px, 28cqw, 386px); border-radius: 24px; }
.loading-posters { display: grid; gap: 18px; grid-template-columns: repeat(6, 1fr); margin-top: 76px; }
.loading-posters .sk { aspect-ratio: 7/10; }
.line strong, .line > :deep(svg), .text-link :deep(svg), .totals > * {
  transition: color 155ms ease, transform 185ms var(--apl-ease);
}
.text-link, .totals > *, .line { transition: opacity 145ms ease; }
.text-link:active, .totals > :active, .line:active { opacity: .67; }
@media (prefers-reduced-motion: no-preference) {
  .programmes { animation: day-in 180ms var(--apl-settle); }
  @keyframes day-in { from { opacity: .3; transform: translateY(3px); } }
}
@media (hover: hover) and (pointer: fine) {
  .text-link:hover, .totals > *:hover { text-decoration: underline; }
  .line:hover strong, .totals > *:hover { color: var(--apl-accent); }
  .text-link:hover :deep(svg), .line:hover > :deep(svg) { transform: translateX(2px); }
}
@container (max-width: 830px) {
  .overview { grid-template-columns: 100%; }
}
@container (max-width: 575px) {
  .hero-loading { min-height: clamp(390px, 113cqw, 490px); }
  .loading-posters { grid-template-columns: repeat(3, 1fr); }
  .loading-posters .sk:nth-child(n+4) { display: none; }
}
@media (max-width: 760px), (pointer: coarse) {
  .week button { min-height: 38px; }
  .tools .apl-icon-btn { width: 44px; height: 44px; }
  .text-link, .totals > * { min-height: 44px; }
}
@media (max-width: 760px) {
  .heading { flex-direction: column-reverse; gap: 3px; }
  .date { font-size: var(--apl-caption); }
  .tools { gap: 7px; }
  .tools .mobile-account { display: inline-flex; }
}
</style>
