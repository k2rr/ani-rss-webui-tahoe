<script setup lang="ts">
import GlassLayer from './glass/GlassLayer.vue'
import {computed, defineAsyncComponent, nextTick, onActivated, onBeforeUnmount, onDeactivated, onMounted, ref, watch} from 'vue'
import {useRoute, useRouter} from 'vue-router'
import {useDisplay} from 'vuetify'
import {useConfigStore} from '@/stores/config'
import {BACKUP_SECTION, BASIC_SECTIONS, LOGIN_SECTIONS, type SectionDef} from '@/components/settings/schema'
import {preferenceSections} from '@/components/settings/preferenceRules'
import BangumiAccount from '@/components/settings/BangumiAccount.vue'
import AfdianSettings from '@/components/settings/AfdianSettings.vue'
import BackupSettings from '@/components/settings/BackupSettings.vue'
import PasskeySettings from '@/components/settings/PasskeySettings.vue'
import IntegrationUrls from '@/components/settings/IntegrationUrls.vue'
import NotificationSettings from '@/components/settings/NotificationSettings.vue'
import PageSettings from '@/components/settings/PageSettings.vue'
import PluginSettings from '@/components/settings/PluginSettings.vue'
import SettingSection from '@/components/settings/SettingSection.vue'
import PreferencesNav from './PreferencesNav.vue'
import AccountMenu from './AccountMenu.vue'
import AppleSymbol from './Symbol.vue'
import {preferenceIcons, preferenceSummaries} from './preferenceInfo'
import './preferences.css'

const AboutSettings = __DISTRIBUTION__ ? defineAsyncComponent(() => import('./ReleaseAbout.vue'))
  : defineAsyncComponent(() => import('@/components/settings/AboutSettings.vue'))

const props = defineProps<{
  tabs: {value: string; label: string}[]
  tab: string
  downloadSections: SectionDef[]
  testing: string
  dirty: string[]
}>()

const emit = defineEmits<(e: 'test-download' | 'test-proxy' | 'update-trackers' | 'test-ip' | 'save' | 'discard' | 'reload') => void>()

const store = useConfigStore()
const config = computed(() => store.config)
const route = useRoute()
const router = useRouter()
const {width} = useDisplay()
const pane = ref<HTMLElement>()
const keyboardNavigation = ref(false)

// 窄窗口下只显示列表或详情。用路由区分两层，书签可直达，系统返回手势也能退回列表。
const compact = computed(() => width.value <= 960)
const indexOnly = computed(() => compact.value && !props.tabs.some(t => t.value === route.params.tab))
const current = computed(() => props.tabs.find(t => t.value === props.tab))
const editable = computed(() => !indexOnly.value && !['about', 'afdian', 'plugin'].includes(props.tab))

const sections = computed(() => preferenceSections(props.downloadSections))
const nav = ref<InstanceType<typeof PreferencesNav>>()
const header = ref<HTMLElement>()
const headHeight = ref(0)
const largeTitle = ref<HTMLElement>()
const detailTitle = ref<HTMLElement>()
const inlineTitle = ref(false)
const detail = computed(() => compact.value && !indexOnly.value)
const icon = computed(() => preferenceIcons[props.tab])
const stickyText = computed(() => detail.value ? current.value?.label : '设置')

// 标题随文档滚走，仅在跨过上边缘时交接。避免逐帧量尺寸，浏览器返回及分屏也会重新定位。
watch([largeTitle, detailTitle, detail, headHeight], ([large, small, nested, height], _, cleanup) => {
  const target = nested ? small : large
  if (!target) {
    inlineTitle.value = false
    return
  }
  const inset = nested ? height : 0
  let watching = true
  const titleObserver = new IntersectionObserver(entries => {
    const entry = entries[entries.length - 1]
    if (watching && target.isConnected) inlineTitle.value = entry.boundingClientRect.bottom <= inset + .5
  }, {rootMargin: '-' + inset + 'px 0px 0px 0px', threshold: [0, .01]})
  titleObserver.observe(target)
  cleanup(() => {
    watching = false
    titleObserver.disconnect()
  })
}, {flush: 'post'})
const locked = computed(() => store.loading || store.saving)
const busy = computed(() => locked.value || !!props.testing || !store.loaded)
const canJump = computed(() => !indexOnly.value && store.loaded && sections.value[props.tab]?.length > 1)
const dirtyText = computed(() => props.tabs.filter(t => props.dirty.includes(t.value)).map(t => t.label).join('、'))
const back = ref(false)

const headings: Record<string, string> = {
  下载工具: '连接信息', 保存位置: '下载路径', 页面设置: '外观与显示',
  重命名设置: '重命名', 刮削设置: '刮削', 'RSS 设置': 'RSS',
  代理设置: '代理', 自动备份: '备份',
}
const actions: Record<string, {label: string; busy: string; run: () => void}> = {
  下载工具: {label: '测试连接', busy: 'download', run: () => emit('test-download')},
  代理设置: {label: '测试代理', busy: 'proxy', run: () => emit('test-proxy')},
  访问控制: {label: '按已保存规则测试当前 IP', busy: 'ip', run: () => emit('test-ip')},
  Trackers: {label: '立即更新', busy: 'trackers', run: () => emit('update-trackers')},
}

function titleFor(section: SectionDef) {
  const title = headings[section.title] || section.title
  return title === current.value?.label ? '' : title
}

let active = true
let sequence = 0
let indexScroll = 0
let observer: ResizeObserver | undefined
let headerFrame = 0
let pending: {tab: string; target?: string; id: number} | undefined
let highlight: Animation | undefined
const reduced = matchMedia('(prefers-reduced-motion: reduce)')
function stopHighlight() {
  highlight?.cancel()
  highlight = undefined
}

// 用户在设置页入场中就打开下拉菜单时，先让输入框抵达终点，再按它的真实位置展开。
function settlePicker(event: FocusEvent) {
  if (!compact.value || !(event.target instanceof Element) || !event.target.closest('.v-select, .v-combobox')) return
  for (const motion of pane.value?.getAnimations() ?? []) {
    if (motion instanceof CSSAnimation && motion.animationName === 'apl-forward') motion.finish()
  }
}

onMounted(() => {
  reduced.addEventListener('change', stopHighlight)
  observer = new ResizeObserver(() => {
    // 下方的滚动区高度也依赖这个值。把写入放到下一帧，避免同一轮布局再次通知。
    cancelAnimationFrame(headerFrame)
    headerFrame = requestAnimationFrame(() => { headHeight.value = header.value?.offsetHeight || 0 })
  })
  if (header.value) observer.observe(header.value)
})
onActivated(() => { active = true })
onDeactivated(() => {
  active = false
  pending = undefined
  sequence++
  stopHighlight()
})
onBeforeUnmount(() => {
  active = false
  pending = undefined
  observer?.disconnect()
  cancelAnimationFrame(headerFrame)
  reduced.removeEventListener('change', stopHighlight)
  stopHighlight()
})

function backToIndex() {
  if (window.history.state?.back === '/settings') router.back()
  else void router.replace('/settings')
}

watch(indexOnly, (index, wasIndex) => {
  if (!active || route.name !== 'settings') return
  back.value = index && !wasIndex
  if (index) {
    pending = undefined
    const id = ++sequence
    requestAnimationFrame(() => {
      if (!active || id !== sequence) return
      window.scrollTo(0, indexScroll)
      nav.value?.restore()
    })
  }
})

// 先等路由、配置和插件参数，再定位。后一次导航始终取消上一次的待办定位。
async function showTarget(tab: string, target?: string) {
  const id = ++sequence
  const push = indexOnly.value
  if (push) indexScroll = window.scrollY
  pending = undefined
  stopHighlight()
  if (route.params.tab !== tab) {
    const next = {name: 'settings', params: {tab}}
    if (push) await router.push(next)
    else await router.replace(next)
  }
  if (id !== sequence || route.name !== 'settings') return
  pending = {tab, target, id}
  await nextTick()
  locate()
}

function locate() {
  const request = pending
  if (!request || !active || request.tab !== props.tab || indexOnly.value) return
  if (request.target && (!store.loaded || store.loading || store.saving)) return
  requestAnimationFrame(() => {
    if (request !== pending || request.id !== sequence || request.tab !== props.tab || !pane.value?.isConnected) return
    const row = request.target && pane.value.querySelector<HTMLElement>('[data-pref-target="' + CSS.escape(request.target) + '"]')
    if (!row && request.target && props.downloadSections[0].unavailable?.pending) return
    pending = undefined
    if (!row) {
      window.scrollTo(0, 0)
      pane.value.focus({preventScroll: true})
      return
    }
    const control = row.matches('section') ? row.querySelector<HTMLElement>('h2')
      : row.querySelector<HTMLElement>('input:not(:disabled, [type=hidden]),textarea:not(:disabled),button:not(:disabled)')
    const target = control || row
    if (!control || target.tagName === 'H2') target.tabIndex = -1
    target.focus({preventScroll: true})
    row.scrollIntoView({block: 'start'})
    if (!reduced.matches && row.animate) {
      highlight = row.animate([{backgroundColor: 'var(--apl-fill)'}, {backgroundColor: 'transparent'}], {duration: 780})
    }
  })
}
watch([() => store.loaded, locked, () => props.downloadSections], locate, {flush: 'post'})
defineExpose({showTarget})
</script>

<template>
  <div class="apl-page apl-prefs" :class="{'is-detail': detail, 'is-index': indexOnly, 'has-inline-title': inlineTitle, 'is-key-navigation': keyboardNavigation}"
       @keydown.capture="keyboardNavigation = true" @pointerdown.capture="keyboardNavigation = false"
       :style="headHeight ? {'--pref-top': (headHeight + 12) + 'px', '--pref-bar': headHeight + 'px'} : undefined">
    <header ref="header" class="apl-pref-head">
      <div v-if="detail || canJump" class="apl-pref-navigation pref-controls">
        <GlassLayer kind="bar" :radius="24"/>
        <button v-if="detail" class="apl-pref-back" type="button" aria-label="返回设置" @click="backToIndex">
          <AppleSymbol name="chevron-left" size="21"/><span v-if="!canJump" class="pref-word">设置</span>
        </button>
        <v-menu v-if="canJump" location="bottom start" content-class="lg-popover" max-height="min(70dvh, 460px)">
          <template #activator="{props: menuProps}">
            <button v-bind="menuProps" class="apl-pref-jump" type="button" :title="current?.label + '，跳转到分组'"
                    :aria-label="current?.label + '，跳转到分组'">
              <AppleSymbol name="list" :size="19"/>
              <template v-if="!compact">分组<AppleSymbol name="chevron-down" :size="13"/></template>
            </button>
          </template>
          <v-list class="apl-pref-jump-menu" aria-label="设置分组">
            <v-list-item v-for="s in sections[tab]" :key="s.title" :title="titleFor(s) || s.title" @click="showTarget(tab, s.title)"/>
          </v-list>
          <GlassLayer kind="menu" :radius="18"/>
        </v-menu>
      </div>
      <span class="apl-pref-inline" aria-hidden="true">{{ stickyText }}</span>
      <div v-if="indexOnly && width <= 760" class="apl-pref-avatar"><AccountMenu/></div>
      <div v-if="editable" class="apl-pref-save">
        <span v-if="dirty.length && !compact" class="apl-pref-changes" role="status" :title="dirtyText">
          {{ dirty.length === 1 ? dirtyText + '未保存' : dirty.length + ' 个分类未保存' }}
        </span>
        <div class="pref-controls">
          <GlassLayer kind="bar" :radius="24"/>
          <button type="button" :disabled="busy" class="apl-pref-cancel"
                  :aria-label="dirty.length ? (compact ? '还原所有未保存的改动' : '放弃改动，重新读取所有分类')
                                            : (compact ? '重读服务器设置' : '重新读取服务器设置')" @click="emit('discard')">
            <v-progress-circular v-if="store.loading && !store.saving" indeterminate size="18" width="2" aria-label="读取设置中"/>
            <AppleSymbol v-else-if="compact && !dirty.length" name="refresh" :size="19"/>
            <template v-else>
              <span class="pref-word">{{ dirty.length ? (compact ? '还原' : '放弃改动') : '重新读取' }}</span>
              <AppleSymbol v-if="compact" class="pref-glyph" name="refresh" :size="19"/>
            </template>
          </button>
          <button type="button" :class="compact ? 'apl-pref-done' : 'apl-primary'"
                  aria-label="保存全部服务器设置" :disabled="busy || !dirty.length" @click="emit('save')">
            <v-progress-circular v-if="store.saving" indeterminate size="18" width="2" aria-label="保存中"/>
            <template v-else>
              <span class="pref-word">{{ compact ? '保存' : '保存全部' }}</span>
              <AppleSymbol v-if="compact" class="pref-glyph" name="check" :size="20"/>
            </template>
          </button>
        </div>
      </div>
    </header>
    <h1 v-if="!detail" ref="largeTitle" class="apl-pref-large">设置</h1>

    <div class="apl-pref-layout">
      <PreferencesNav ref="nav" v-show="!compact || indexOnly" :class="{'apl-back': back}" :dirty="dirty" :tabs="tabs" :tab="tab" :sections="sections"
                      :headings="headings" :compact="compact" @navigate="showTarget"/>

      <div v-if="!indexOnly" :key="tab" ref="pane" class="apl-pref-pane" tabindex="-1" :inert="locked && !!store.savedConfig" :aria-busy="locked"
           @focusin.capture="settlePicker"
           :class="compact ? 'apl-forward' : 'apl-fade-in'" role="region" :aria-label="current?.label">
        <div v-if="icon" class="apl-pref-intro">
          <span class="apl-pref-icon" :style="{'--tile-color': icon.color}">
            <AppleSymbol :name="icon.icon" :filled="icon.filled" :size="compact ? 36 : 29"/>
          </span>
          <div>
            <component :is="compact ? 'h1' : 'h2'" ref="detailTitle">{{ current?.label }}</component>
            <p>{{ preferenceSummaries[tab] }}</p>
          </div>
        </div>
        <PluginSettings v-if="tab === 'plugin'"/>
        <AboutSettings v-else-if="tab === 'about'"/>
        <div v-else-if="!store.loaded && !(store.saving && store.savedConfig)" class="apl-pref-loading">
          <div v-if="store.loading" role="status">
            <v-progress-circular aria-hidden="true" indeterminate size="24" width="2"/>
            {{ store.saving ? '正在重新读取已保存的设置…' : '正在读取设置…' }}
          </div>
          <div v-else role="status">
            <p>未能读取设置。请检查服务连接后重试。</p>
            <v-btn variant="text" color="primary" @click="emit('reload')">重新读取设置</v-btn>
          </div>
        </div>
        <AfdianSettings v-else-if="tab === 'afdian'" :config="config"/>
        <NotificationSettings v-else-if="tab === 'notification'" :config="config"
                              class="apl-pref-group apl-pref-notifications"/>
        <template v-else>
          <section v-for="s in sections[tab]" :key="s.title" :data-pref-target="s.title">
            <h2 v-if="titleFor(s)">{{ titleFor(s) }}</h2>
            <PageSettings v-if="s === BASIC_SECTIONS[0]" :config="config" class="apl-pref-group apl-pref-local"/>
            <template v-else-if="s === LOGIN_SECTIONS[0]">
              <div v-if="config.login" class="apl-pref-group">
                <div class="apl-pref-field is-inline" data-pref-target="username">
                  <label for="pref-name">用户名</label>
                  <v-text-field id="pref-name" v-model="config.login.username" autocomplete="off" :error="!config.login.username?.trim()"
                                density="compact" hide-details/>
                </div>
                <div class="apl-pref-field is-inline" data-pref-target="password">
                  <label for="pref-password">新密码</label>
                  <v-text-field id="pref-password" v-model="config.login.password" autocomplete="new-password"
                                type="password" placeholder="留空保留原密码" density="compact" hide-details/>
                </div>
              </div>
              <p v-else class="apl-pref-note" role="status">未读取到账号信息，请重新读取服务器设置。</p>
            </template>
            <SettingSection v-else :config="config" :section="s" class="apl-pref-group" hide-note>
              <div v-if="actions[s.title]" class="apl-pref-action">
                <v-btn :disabled="!!s.unavailable || busy || (s.title === 'Trackers' && config.downloadToolType === 'Transmission')" :loading="testing === actions[s.title].busy" color="primary" variant="text"
                       @click="actions[s.title].run()">{{ actions[s.title].label }}</v-btn>
              </div>
              <IntegrationUrls v-if="s.title === '其他'" :config="config" class="apl-pref-extra"/>
              <BackupSettings v-if="s === BACKUP_SECTION" class="apl-pref-extra"/>
            </SettingSection>
            <BangumiAccount v-if="s.fields.some(f => f.key === 'bgmTokenType')"/>
            <p v-if="s.note && s !== BASIC_SECTIONS[0] && (s !== LOGIN_SECTIONS[0] || config.login)" class="apl-pref-note">
              {{ s.note }}
            </p>
            <PasskeySettings v-if="s === LOGIN_SECTIONS[0]"/>
          </section>
        </template>
      </div>
    </div>
  </div>
</template>
