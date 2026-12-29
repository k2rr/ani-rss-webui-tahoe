<script setup lang="ts">
import {useGlass} from './glass/state'
import GlassLayer from './glass/GlassLayer.vue'
import {computed, nextTick, onMounted, provide, onUnmounted, ref, watch} from 'vue'
import {useRouter} from 'vue-router'
import {useDisplay} from 'vuetify'
import {useShell} from '@/composables/useShell'
import {calendarMonth, followingMonths, type FollowingMonth} from './libraryCalendar'
import {useNavigationMotion} from './navigationMotion'
import LibrarySearch from './LibrarySearch.vue'
import AppMark from './AppMark.vue'
import FittedText from './FittedText.vue'
import RssRing from './RssRing.vue'
import CoverImage from './CoverImage.vue'
import Reveal from './Reveal.vue'
import AccountMenu from './AccountMenu.vue'
import SymbolIcon from './Symbol.vue'

const demo = __DEMO__
const s = useShell()
const {enabled: glass, solid, spotlight} = useGlass()
const backdropCover = computed(() => {
  if (!glass.value || solid.value || phone.value || compact.value) return
  if (s.route.name === 'subscriptions') return s.ani.filtered[0]?.cover
  if (s.route.name === 'dashboard') return spotlight.value
})
const rssProgress = computed(() => {
  const {total, completed} = s.ani.rss
  return total ? completed / total : 0
})
const rssSummary = computed(() => {
  const {running, total, completed, currentTitle} = s.ani.rss
  if (!running) return ''
  return ['正在刷新订阅', total ? completed + ' / ' + total : '', currentTitle].filter(Boolean).join(' · ')
})
const shell = ref<HTMLElement>()
useNavigationMotion(shell)
const router = useRouter()
const {width} = useDisplay()
const phone = computed(() => width.value <= 760)
const tablet = computed(() => width.value > 760 && width.value < 1000)
const expandedOnTablet = ref(false)
const resizing = ref(false)
const compact = computed(() => tablet.value ? !expandedOnTablet.value : s.prefs.sidebarCollapsed)
const railSearch = computed(() => !phone.value && !compact.value)
provide('apl-rail-search', railSearch)

function collapse() {
  resizing.value = !matchMedia('(prefers-reduced-motion: reduce)').matches
  if (tablet.value) expandedOnTablet.value = !expandedOnTablet.value
  else s.prefs.sidebarCollapsed = !s.prefs.sidebarCollapsed
}
const shortcut = navigator.platform.includes('Mac') ? '⌘K' : 'Ctrl K'
const icons: Record<string, string> = {
  '/dashboard': 'home', '/subscriptions': 'library', '/downloads': 'downloads',
  '/logs': 'logs', '/settings': 'settings',
}
const destinations = computed(() => s.nav.value.filter(n => n.to !== '/settings'))
const settings = computed(() => s.nav.value.find(n => n.to === '/settings'))
const month = ref(calendarMonth(new Date()))
const following = computed<FollowingMonth[]>(previous => followingMonths(s.ani.all, month.value, previous))
const activeMonth = computed(() => s.showSearch.value && s.ani.status === 'on' ? s.ani.season : '')
let calendarTimer: number
function updateCalendar() {
  window.clearTimeout(calendarTimer)
  if (document.hidden) return
  const now = new Date()
  month.value = calendarMonth(now)
  const next = new Date(now.getFullYear(), now.getMonth() + 1, 1)
  // 距下月超过浏览器定时器可接受的范围时，先在一周后重新计算。
  calendarTimer = window.setTimeout(updateCalendar, Math.min(7 * 86400000, next.getTime() - now.getTime()))
}

async function lookup() {
  if (!s.showSearch.value) await router.push('/subscriptions')
  await nextTick()
  if (s.showSearch.value) window.scrollTo({top: 0})
}

async function search() {
  if (!s.showSearch.value) await router.push('/subscriptions')
  await nextTick()
  // 等待路由恢复滚动位置，然后把焦点和当前关键词一起带回搜索框。
  requestAnimationFrame(() => {
    const field = document.getElementById('apl-library-search') as HTMLInputElement | null
    field?.scrollIntoView({block: 'nearest'})
    field?.focus()
    field?.select()
  })
}

function onKey(e: KeyboardEvent) {
  if (e.defaultPrevented || e.isComposing || e.altKey || e.shiftKey) return
  if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== 'k') return
  if (document.querySelector('.v-overlay--active:not(.v-tooltip)')) return
  e.preventDefault()
  void search()
}

function scrollTop() {
  window.scrollTo({top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'})
}

async function openMonth(key: string) {
  if (!s.showSearch.value) await router.push('/subscriptions')
  if (!s.showSearch.value) return
  s.ani.clearFilters()
  s.ani.status = 'on'
  s.ani.season = key
  await nextTick()
  // 路由可能恢复上次浏览长列表的滚动位置。月份跳转应从筛选结果的首项开始。
  requestAnimationFrame(() => {
    if (activeMonth.value === key) window.scrollTo({top: 0, behavior: 'instant'})
  })
}

function ensureLibrary() {
  if (!phone.value && !s.ani.loading && !s.ani.all.length && !s.showSearch.value && s.route.name !== 'dashboard') {
    void s.ani.reload().catch(() => {})
  }
}
watch(phone, ensureLibrary)
onMounted(() => {
  s.ani.observeRss()
  window.addEventListener('keydown', onKey)
  document.addEventListener('visibilitychange', updateCalendar)
  updateCalendar()
  ensureLibrary()
})
onUnmounted(() => {
  s.ani.stopRss()
  window.removeEventListener('keydown', onKey)
  document.removeEventListener('visibilitychange', updateCalendar)
  window.clearTimeout(calendarTimer)
})
</script>

<template>
  <div ref="shell" class="apl-shell" :class="{compact: compact && !phone, resizing}"
       :style="{'--apl-content-width': (s.prefs.maxContentWidth || 1440) + 'px'}">
    <aside v-if="!phone" class="rail" aria-label="侧栏">
      <div v-if="glass && !solid" class="rail-scenery" aria-hidden="true">
        <Transition name="rail-tint">
          <CoverImage v-if="backdropCover" :key="backdropCover" :src="backdropCover" alt="" draggable="false"/>
        </Transition>
      </div>
      <GlassLayer kind="rail" :radius="26"/>
      <header class="brand">
        <router-link v-if="!compact" class="wordmark" to="/dashboard" aria-label="ANI-RSS 总览">
          <AppMark :size="31"/>ANI-RSS
        </router-link>
        <button type="button" class="collapse" :title="compact ? '展开侧栏' : '收起侧栏'"
                :aria-expanded="!compact" aria-controls="primary-navigation"
                @click="collapse">
          <SymbolIcon name="sidebar" :size="20"/>
        </button>
      </header>

      <LibrarySearch v-if="railSearch" :shortcut="shortcut" @lookup="lookup"/>
      <button v-else type="button" class="search" aria-label="搜索订阅" :title="'搜索订阅  ' + shortcut"
              aria-keyshortcuts="Meta+k Control+k" @click="search">
        <SymbolIcon name="search" :size="20"/>
      </button>

      <nav class="rail-nav" id="primary-navigation" aria-label="主导航">
        <div class="rail-scroll">
          <div class="destinations">
            <router-link v-for="n in destinations" :key="n.to" :to="n.to" :title="compact ? n.label : undefined"
                         :aria-label="compact ? (n.to === '/subscriptions' && rssSummary ? n.label + ' ' + rssSummary : n.label) : undefined"
                         :aria-current="s.isActive(n.to) ? 'page' : undefined"
                         class="nav-row" :class="{current: s.isActive(n.to)}">
              <span v-if="s.isActive(n.to)" class="nav-selection" aria-hidden="true"/>
              <RssRing v-if="compact && n.to === '/subscriptions' && rssSummary"
                       :summary="rssSummary" :progress="rssProgress" :indeterminate="!s.ani.rss.total"/>
              <SymbolIcon v-else :name="icons[n.to]" :filled="s.isActive(n.to)" :size="21"/>
              <template v-if="!compact">
                {{ n.label }}
                <span v-if="n.badge()" class="badge">{{ n.badge() }}</span>
              </template>
            </router-link>
          </div>
          <section v-if="!compact && s.ani.all.length" class="following" aria-labelledby="following-title">
            <button type="button" class="rail-label following-toggle" id="following-title"
                    :aria-expanded="!s.prefs.followingCollapsed" aria-controls="following-months"
                    :title="s.prefs.followingCollapsed ? '展开正在追番' : '收起正在追番'"
                    @click="s.prefs.followingCollapsed = !s.prefs.followingCollapsed">
              正在追番 <SymbolIcon name="chevron-right" :size="13"/>
            </button>
            <div id="following-months">
              <Reveal :show="!s.prefs.followingCollapsed">
                <p v-if="!following.length" class="following-empty">近一年暂无已启用的订阅</p>
                <button v-for="group in following" :key="group.key" type="button" class="quick-row"
                        :aria-label="group.label + ' ' + group.count + ' 部已启用'"
                        :aria-current="activeMonth === group.key ? 'true' : undefined"
                        @click="openMonth(group.key)">
                  <span class="thumbnail" aria-hidden="true">
                    <SymbolIcon name="calendar" :size="15"/>
                    <CoverImage v-if="group.cover" :src="group.cover" alt="" loading="lazy" decoding="async"/>
                  </span>
                  <span class="month-name">{{ group.label }}</span>
                  <span class="badge">{{ group.count }}</span>
                </button>
              </Reveal>
            </div>
          </section>
        </div>
        <Transition name="rss-note">
          <section v-if="rssSummary && !compact" class="rss-note" :title="rssSummary" aria-label="订阅刷新进度">
            <div>
              <span>正在刷新订阅</span>
              <span v-if="s.ani.rss.total">{{ s.ani.rss.completed }} / {{ s.ani.rss.total }}</span>
            </div>
            <div class="rss-track" role="progressbar" :aria-label="rssSummary"
                 :aria-valuenow="s.ani.rss.total ? s.ani.rss.completed : undefined"
                 :aria-valuemax="s.ani.rss.total || undefined">
              <i :class="{pending: !s.ani.rss.total}" :style="{transform: 'scaleX(' + rssProgress + ')'}"/>
            </div>
            <FittedText v-if="s.ani.rss.currentTitle" :text="s.ani.rss.currentTitle" kind="label" class="rss-title"/>
          </section>
        </Transition>
        <div v-if="demo" class="demo-note" title="演示数据，改动不会保存">
          {{ compact ? '演示' : '演示模式 · 改动不会保存' }}
        </div>
        <div class="rail-account">
          <router-link v-if="settings" :to="settings.to" class="nav-row"
                       :class="{current: s.isActive(settings.to)}"
                       :title="compact ? settings.label : undefined"
                       :aria-label="compact ? settings.label : undefined"
                       :aria-current="s.isActive(settings.to) ? 'page' : undefined">
            <span v-if="s.isActive(settings.to)" class="nav-selection" aria-hidden="true"/>
            <SymbolIcon name="settings" :filled="s.isActive(settings.to)" :size="21"/>
            <template v-if="!compact">{{ settings.label }}</template>
          </router-link>
          <AccountMenu :location="compact ? 'top start' : 'top end'"/>
        </div>
      </nav>
    </aside>

    <div v-if="demo && phone" class="demo-note mobile-note">演示模式 · 改动不会保存</div>
    <v-main class="content" @transitionend.self="resizing = false" @transitioncancel.self="resizing = false">
      <router-view v-slot="{Component}">
        <keep-alive :max="5">
          <component :is="Component"/>
        </keep-alive>
      </router-view>
    </v-main>

    <nav v-if="phone" class="tab-bar" aria-label="主导航">
      <router-link v-for="n in s.nav.value" :key="n.to" :to="n.to"
                   class="tab" :class="{current: s.isActive(n.to)}"
                   :aria-current="s.isActive(n.to) ? 'page' : undefined"
                   @click="s.route.path === n.to && scrollTop()">
        <span v-if="s.isActive(n.to)" class="nav-selection" aria-hidden="true"/>
        <template v-if="n.to === '/subscriptions' && rssSummary">
          <RssRing :summary="rssSummary" :progress="rssProgress" :indeterminate="!s.ani.rss.total"/>
          <span class="tab-count">{{ s.ani.rss.total ? s.ani.rss.completed + '/' + s.ani.rss.total : '刷新中' }}</span>
        </template>
        <template v-else>
          <SymbolIcon :name="icons[n.to]" :filled="s.isActive(n.to)" :size="23"/>
          <span>{{ n.label }}</span>
        </template>
      </router-link>
      <GlassLayer kind="dock" :radius="999"/>
    </nav>
  </div>
</template>

<style scoped>
.apl-shell {
  --rail-bg: rgb(244 245 248 / 84%);
  --rail-shadow: 0 0 0 .5px #14143213, 0 3px 11px #14143209, inset 0 1px 1px #fffe;
  --rail-ink: #0873e4;
  --selection: rgb(0 102 220 / 11%);
  --tab-glass: rgb(255 255 255 / 91%);
  flex: 1;
  min-width: 0;
}
html[data-ani-mode="dark"] .apl-shell {
  --rail-bg: rgb(40 40 44 / 84%);
  --rail-shadow: 0 0 0 .5px #ffffff1c, 0 3px 12px #0002, inset 0 1px 1px #ffffff0d;
  --rail-ink: #63b4ff;
  --selection: rgb(46 142 255 / 21%);
  --tab-glass: rgb(36 36 39 / 93%);
}
.demo-note {
  font-size: var(--apl-footnote);
  color: var(--apl-secondary);
  font-weight: 450;
  text-align: center;
  padding-block: 6px;
}
.mobile-note {
  padding-top: max(6px, env(safe-area-inset-top, 0px));
  background-color: var(--apl-grouped);
}
.apl-shell.compact { --apl-sidebar-width: 82px; }
.content {
  min-height: 100dvh;
  min-width: 0;
  margin-inline-start: var(--apl-sidebar-width);
  transition: none;
}
/* 手机断点要直接归零。v-main 自带的全属性过渡会让侧栏消失后标题仍挤在屏幕右侧。 */
@media (max-width: 760px) {
  .apl-shell .content { margin-inline-start: 0; }
}
@media (min-width: 761px) {
  .resizing .content { transition: margin-inline-start 260ms var(--apl-ease); }
  .resizing .rail { transition: width 260ms var(--apl-ease); }
}
.rail {
  display: flex;
  flex-direction: column;
  position: fixed;
  z-index: 15;
  isolation: isolate;
  inset: max(12px, env(safe-area-inset-top)) auto max(12px, env(safe-area-inset-bottom)) 12px;
  width: calc(var(--apl-sidebar-width) - 12px);
  border-radius: 24px;
  overflow: hidden;
  padding: 12px;
  background: var(--rail-bg);
  box-shadow: var(--rail-shadow);
  backdrop-filter: blur(10px) saturate(145%);
  -webkit-backdrop-filter: blur(10px) saturate(145%);
  user-select: none;
}
.brand, .wordmark, .nav-row, .rail-label, .quick-row, .search {
  display: flex;
  align-items: center;
  white-space: nowrap;
}
.brand {
  min-height: 48px;
  justify-content: space-between;
  padding-inline-start: 9px;
  margin-bottom: 15px;
}
.wordmark {
  gap: 9px;
  color: inherit;
  font-size: 1.12rem;
  font-weight: 690;
  letter-spacing: -.028em;
  text-decoration: none;
}
.collapse {
  display: grid;
  place-items: center;
  color: var(--apl-secondary);
  width: 36px;
  height: 36px;
  border-radius: 50%;
}
.search {
  padding: 0 11px;
  width: 100%;
  gap: 7px;
  border-radius: 12px;
  min-height: 35px;
  font-size: var(--apl-label);
  color: var(--apl-secondary);
  background-color: var(--apl-fill);
}
.rail-nav {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-height: 0;
}
.rail-scroll {
  min-height: 0;
  flex: 1;
  overflow-x: hidden;
  overflow-y: auto;
  scrollbar-width: none;
  padding: 5px;
  margin: -5px;
}
.rail-scroll::-webkit-scrollbar { display: none; }
.destinations { flex: none; margin-top: 16px; }
.rail-label {
  gap: 3px;
  font-size: var(--apl-footnote);
  font-weight: 600;
  color: var(--apl-secondary);
  padding: 0 13px;
  margin-bottom: 6px;
  line-height: 1.6;
}
.nav-row, .quick-row {
  gap: 11px;
  width: 100%;
  min-height: 40px;
  padding-inline: 12px;
  margin-block: 2px;
  border-radius: 12px;
  color: var(--apl-text);
  text-align: left;
  text-decoration: none;
  font-size: var(--apl-body);
  font-weight: 500;
  transition: background 140ms;
}
.nav-row svg { color: var(--rail-ink); }
.nav-row, .tab { position: relative; isolation: isolate; }
.nav-selection {
  z-index: -1;
  position: absolute;
  inset: 0;
  border-radius: inherit;
  background: var(--selection);
  pointer-events: none;
}
.nav-row.current, .tab.current {
  color: var(--apl-accent);
  font-weight: 600;
}
.badge {
  margin-left: auto;
  color: var(--apl-secondary);
  font-size: var(--apl-caption);
  font-weight: 450;
  font-variant-numeric: tabular-nums;
}
.following { margin-top: 18px; }
/* 常规窗口只滚动月份，始终保留主导航和折叠开关。低矮窗口允许侧栏整段滚动。 */
@media (min-height: 650px) {
  .rail-scroll { display: flex; flex-direction: column; }
  .rail-scroll .following { display: flex; flex-direction: column; min-height: 86px; }
  .following-toggle { flex: none; }
  #following-months {
    min-height: 0;
    overflow: auto;
    margin-inline: -4px;
    padding-inline: 4px;
    scroll-padding-block: 4px;
    scrollbar-width: thin;
    scrollbar-color: var(--apl-separator) transparent;
  }
}
.rail:has(.following-toggle[aria-expanded="true"] + div .quick-row[aria-current]) .nav-selection {
  opacity: 0;
}
.following-toggle {
  width: 100%;
  min-height: 34px;
  margin: 0;
  gap: 5px;
  border-radius: 10px;
}
.following-toggle[aria-expanded="true"] svg { transform: rotate(90deg); }
@media (prefers-reduced-motion: no-preference) {
  .following-toggle svg { transition: transform 210ms var(--apl-settle); }
}
.following-empty {
  padding: 4px 12px 10px;
  color: var(--apl-secondary);
  font-size: var(--apl-caption);
}
.quick-row {
  min-height: 44px;
  padding-block: 5px;
  gap: 10px;
  font-size: var(--apl-label);
  font-weight: 480;
  font-variant-numeric: tabular-nums;
}
.month-name { white-space: normal; line-height: 1.35; overflow-wrap: anywhere; }
.quick-row[aria-current] {
  background: var(--selection);
  font-weight: 600;
  color: var(--apl-link, var(--apl-accent));
}
.quick-row[aria-current] .badge { color: inherit; }
@media (pointer: coarse) {
  .following-toggle { min-height: 44px; }
}
.thumbnail {
  position: relative;
  display: grid;
  place-items: center;
  width: 25px;
  height: 31px;
  flex: none;
  border-radius: 6px;
  overflow: hidden;
  background: var(--apl-fill);
  color: var(--apl-secondary);
}
.thumbnail img { position: absolute; width: 100%; height: 100%; object-fit: cover; }
.rail-account {
  display: flex;
  flex: none;
  align-items: center;
  gap: 8px;
  margin-top: 12px;
}
.rail-account .nav-row {
  flex: 1;
  min-width: 0;
  min-height: 44px;
  margin: 0;
}
.compact .rail-account { flex-direction: column; gap: 4px; }
.compact .rail-account .nav-row { flex: none; }
.rss-note {
  flex: none;
  padding: 10px 10px 0;
  font-size: var(--apl-caption);
  font-weight: 500;
}
.rss-note > div:first-child { display: flex; justify-content: space-between; gap: 5px; font-variant-numeric: tabular-nums; }
.rss-title { display: block; color: var(--apl-secondary); font-size: var(--apl-footnote); font-weight: 400; }
.rss-track {
  overflow: hidden;
  margin: 7px 0;
  height: 4px;
  background: var(--apl-fill);
  border-radius: 4px;
}
.rss-track i { display: block; height: 100%; border-radius: inherit; background: var(--apl-accent); transform-origin: left; }
.rss-track i.pending { opacity: .4; transform: scaleX(1) !important; }
.tab-count { font-variant-numeric: tabular-nums; white-space: nowrap; }
@media (prefers-reduced-motion: no-preference) {
  .rss-note-enter-active, .rss-note-leave-active { transition: opacity 170ms, transform 200ms var(--apl-ease); }
  .rss-note-enter-from, .rss-note-leave-to { opacity: 0; transform: translateY(4px); }
  .rss-track i { transition: transform 300ms var(--apl-ease); }
}
.compact :is(.nav-row, .search, .brand) { padding: 0; justify-content: center; }
.compact .nav-row { height: 45px; }
.compact .search { background: transparent; }
.compact .destinations { margin-top: 12px; }
@media (hover: hover) {
  .quick-row:not([aria-current]):hover, .nav-row:not(.current):hover, .collapse:hover, .compact .search:hover { background: var(--apl-fill); }
  .rail-label:is(button):hover, .search:hover { color: var(--apl-text); }
}
:global(html[data-ani-preset="apple"] body:has(.v-dialog.v-overlay--active) .tab-bar) {
  visibility: hidden;
  pointer-events: none;
}
:global(html[data-ani-preset="apple"] body:has(.v-dialog.v-overlay--active) .apl-shell) {
  interactivity: inert;
  pointer-events: none;
}
.tab-bar {
  position: fixed;
  display: flex;
  z-index: 15;
  isolation: isolate;
  bottom: calc(11px + env(safe-area-inset-bottom));
  inset-inline: 14px;
  margin-inline: auto;
  max-width: 450px;
  padding: 4px;
  border-radius: 35px;
  background: var(--tab-glass);
  backdrop-filter: blur(24px) saturate(175%);
  -webkit-backdrop-filter: blur(24px) saturate(175%);
  box-shadow: var(--rail-shadow), 0 5px 26px rgb(0 0 0 / 12%);
}
.tab {
  display: flex;
  flex: 1;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  min-height: 54px;
  border-radius: 28px;
  gap: 3px;
  color: var(--apl-text);
  text-decoration: none;
  font-size: var(--apl-footnote);
  line-height: 1.2;
  font-weight: 550;
  transition: color .15s, background .15s, transform .15s var(--apl-ease);
}
.tab:active { transform: scale(.94); }
@media (max-height: 550px) {
  .rail { padding-block: 8px; }
  .rail .destinations, .following { margin-top: 6px; }
  .brand { min-height: 40px; margin-bottom: 4px; }
  .compact .nav-row { height: 40px; }
  .rail .rail-account { margin-top: 6px; gap: 2px; }
  .tab { flex-direction: row; min-height: 43px; font-size: var(--apl-footnote); }
}
@media (prefers-reduced-transparency: reduce) {
  .rail, .tab-bar { backdrop-filter: none; -webkit-backdrop-filter: none; background: var(--apl-grouped); }
}
</style>
