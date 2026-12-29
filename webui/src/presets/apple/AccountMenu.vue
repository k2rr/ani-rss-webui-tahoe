<script setup lang="ts">
import {computed, ref, watch} from 'vue'
import {useDisplay} from 'vuetify'
import {restart} from '@shared/api'
import {ApiError} from '@shared/http'
import {useAuthStore} from '@/stores/auth'
import {useConfigStore} from '@/stores/config'
import {useShell} from '@/composables/useShell'
import {dropServiceWorker} from '@/composables/dropServiceWorker'
import {needRestart, pluginsRestarted} from '@/composables/pluginChanges'
import {resetWebuiRoute, runAndWaitForRestart} from '@/composables/serviceRestart'
import PluginDialog from '@/components/settings/PluginDialog.vue'
import SymbolIcon from './Symbol.vue'
import GlassLayer from './glass/GlassLayer.vue'
import {useGlass} from './glass/state'
import {useMenuFlow} from './glass/menuFlow'

withDefaults(defineProps<{location?: 'top start' | 'top end' | 'bottom end'}>(), {location: 'bottom end'})
const {prefs, logout} = useShell()
const auth = useAuthStore()
const config = useConfigStore()
const modes = {system: '跟随系统', light: '浅色', dark: '深色'}
const icons = {system: 'system', light: 'sun', dark: 'moon'}
const open = ref(false)
const menu = ref<{activatorEl?: HTMLElement}>()
const {enabled, animated, solid} = useGlass()
const flow = useMenuFlow(animated, () => menu.value?.activatorEl)
const {width} = useDisplay()
const panel = ref<HTMLElement>()
const dialog = ref(false)
const busy = ref(false)
const waiting = ref(false)
const error = ref('')
const unsaved = computed(() => dialog.value && !!config.savedConfig &&
    JSON.stringify(config.config) !== JSON.stringify(config.savedConfig))

// 菜单的勾号表示已应用的外观。指针和键盘共用焦点，只有一个临时高亮。
let entry: 'panel' | 'first' | 'last' = 'panel'
function fromClick(e: MouseEvent) {
  entry = e.detail === 0 ? 'first' : 'panel'
}
function openFromKey(e: KeyboardEvent) {
  if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return
  e.preventDefault()
  e.stopImmediatePropagation()
  entry = e.key === 'ArrowUp' ? 'last' : 'first'
  open.value = true
}
function items() {
  return Array.from(panel.value?.querySelectorAll<HTMLButtonElement>('button:enabled') ?? [])
}
// 手机页头和侧栏是两个独立入口。断点切换可能只隐藏旧头像，传送到 body 的菜单仍在。
watch(() => width.value <= 760, () => {
  if (!open.value) return
  const focused = panel.value?.contains(document.activeElement)
  open.value = false
  if (focused) requestAnimationFrame(() => {
    if (document.activeElement !== document.body) return
    const next = Array.from(document.querySelectorAll<HTMLButtonElement>('.account-button')).find(b => b.offsetWidth)
    next?.focus({preventScroll: true})
  })
}, {flush: 'sync'})
watch([open, panel], ([shown, el], _, cleanup) => {
  if (!shown || !el) return
  el.scrollTop = 0
  const first = entry === 'panel' ? el : items().at(entry === 'last' ? -1 : 0)
  first?.focus({preventScroll: true})
  if (entry === 'last') {
    el.scrollTop = el.scrollHeight
    // 短屏上的 max-height 由浮层定位后补上，此时最后一行才可能被裁切。
    const frame = requestAnimationFrame(() => {
      if (document.activeElement === first) el.scrollTop = el.scrollHeight
    })
    cleanup(() => cancelAnimationFrame(frame))
  }
}, {flush: 'post'})

function navigate(e: KeyboardEvent) {
  if (!open.value || !['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(e.key)) return
  e.preventDefault()
  e.stopPropagation()
  const rows = items()
  const i = rows.findIndex(row => row === document.activeElement)
  const next = e.key === 'Home' ? 0 : e.key === 'End' ? -1
    : e.key === 'ArrowDown' ? (i + 1) % rows.length : i > 0 ? i - 1 : -1
  rows.at(next)?.focus()
}
function point(e: PointerEvent) {
  if (!open.value || e.pointerType === 'touch') return
  const row = (e.target as Element).closest<HTMLButtonElement>('button:enabled')
  const target = e.type === 'pointerleave' ? panel.value : row ?? panel.value
  if (target !== document.activeElement) target?.focus({preventScroll: true})
}
function closeMenu() {
  open.value = false
  menu.value?.activatorEl?.focus({preventScroll: true})
}
// 触屏 WebKit 上，只有 document 的 click-outside 监听时，点遮罩不会合成 click。
// 在浮层本身接收点击，抬手后才收起，避免触发下面的操作。
function dismissScrim(e: MouseEvent) {
  if (open.value && e.target instanceof Element && e.target.classList.contains('v-overlay__scrim')) closeMenu()
}
function selectMode(key: keyof typeof modes) {
  if (!open.value) return
  prefs.mode = key
  closeMenu()
}

let valid = () => false
function askRestart() {
  if (!open.value || dialog.value || busy.value || config.saving) return
  closeMenu()
  error.value = ''
  waiting.value = false
  valid = auth.captureSession()
  dialog.value = true
}

async function confirmRestart() {
  if (!dialog.value || busy.value || waiting.value || config.saving) return
  busy.value = true
  error.value = ''
  try {
    const changed = needRestart.value
    await runAndWaitForRestart(async () => {
      if (changed) await dropServiceWorker()
      if (!valid() || config.saving || changed !== needRestart.value) {
        throw new ApiError(409, '登录状态或设置已变更，请关闭后重新确认。')
      }
      return restart()
    }, {
      onStarted() { waiting.value = true },
      onRecovered: changed ? () => { pluginsRestarted(); resetWebuiRoute() } : undefined,
      onTimeout() { error.value = '等待超时，请先确认服务状态，再刷新页面。' },
    })
  } catch (e) {
    error.value = e instanceof ApiError ? e.message : '无法确认重启结果，请先核对服务状态。'
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <v-menu ref="menu" v-model="open" :location="location" :offset="7" :capture-focus="false"
          scrim="rgba(0, 0, 0, 0)" class="apl-account-overlay" @click:outside="closeMenu"
          :transition="enabled ? flow : 'apl-account'" content-class="apl-account-surface"
          @click="dismissScrim"
          :content-props="{'data-placement': location}">
    <template #activator="{props}">
      <button type="button" v-bind="props" class="account-button" :class="{docked: location.startsWith('top')}"
              @click.capture="fromClick" @keydown.capture="openFromKey"
              :title="'外观与账户 · ' + modes[prefs.mode]" aria-label="外观与账户" :aria-description="modes[prefs.mode]">
        <span class="account-mark" aria-hidden="true">
          <span class="portrait"/>
          <SymbolIcon class="mode-mark" :key="prefs.mode" :name="icons[prefs.mode]" :size="15"/>
        </span>
      </button>
    </template>
    <GlassLayer v-if="enabled && !solid" kind="menu" :radius="18" class="account-lens"/>
    <svg v-if="animated" class="account-bridge" aria-hidden="true" focusable="false">
      <g><path stroke="none"/><path fill="none"/></g>
    </svg>
    <div ref="panel" class="apl-account-menu" role="menu" aria-label="外观与账户" tabindex="-1" :inert="!open"
         @keydown="navigate" @pointermove="point" @pointerleave="point" @click.stop>
      <div role="group" aria-label="外观">
        <div class="account-caption" aria-hidden="true">外观</div>
        <button v-for="(label, key) in modes" :key="key" type="button" tabindex="-1" class="account-row"
                role="menuitemradio" :aria-checked="prefs.mode === key" @click="selectMode(key)">
          <SymbolIcon v-if="prefs.mode === key" name="check" class="tick" :size="15"/>
          <SymbolIcon :name="icons[key]" :size="17"/>
          <span>{{ label }}</span>
        </button>
      </div>
      <hr role="separator">
      <button type="button" tabindex="-1" role="menuitem" class="account-row" aria-haspopup="dialog"
              :disabled="config.saving || busy" @click="askRestart">
        <SymbolIcon name="restart" :size="17"/>
        <span>重启服务<span aria-hidden="true">…</span></span>
      </button>
      <button type="button" tabindex="-1" role="menuitem" class="account-row" @click="open && logout()">
        <SymbolIcon name="logout" :size="17"/>
        <span>退出登录</span>
      </button>
    </div>
  </v-menu>
  <PluginDialog :open="dialog" title="重启 ANI-RSS？" :submit="waiting ? undefined : '立即重启'"
                :cancel="waiting ? '关闭' : '取消'" :busy="busy" :disabled="config.saving"
                :error="error" @close="dialog = false" @submit="confirmRestart">
    <p v-if="waiting" role="status">{{ error ? '已提交重启请求。' : '正在等待 ANI-RSS 恢复，随后会自动刷新页面…' }}</p>
    <template v-else>
      <p>服务会短暂中断。恢复后将自动刷新页面，可能需要重新登录。</p>
      <p v-if="unsaved" class="draft-warning">尚有未保存的设置，重启后这些改动会丢失。</p>
      <p v-if="needRestart" class="pending">重启后将应用已安装或卸载的插件。</p>
    </template>
  </PluginDialog>
</template>

<style scoped>
.account-button {
  display: grid;
  place-items: center;
  flex: none;
  width: 44px;
  height: 44px;
  border-radius: 50%;
  color: var(--apl-text);
  transition: background-color 150ms ease;
}
.account-button[aria-expanded="true"] { background: var(--apl-fill); }
.account-mark {
  position: relative;
  width: 32px;
  height: 32px;
  pointer-events: none;
}
.docked .account-mark { width: 29px; height: 29px; }
.docked .portrait { mask-image: radial-gradient(circle at 23.5px 23.5px, transparent 8.5px, #000 9.2px); }
.docked .portrait::before { inset: 4px 9px 14px; }
.docked .portrait::after { inset: 15px 3.5px -5px; }
.portrait {
  position: absolute;
  inset: 0 2px 2px 0;
  border-radius: 50%;
  overflow: hidden;
  background: linear-gradient(160deg, #a4b4c6, #62768f);
  box-shadow: inset 0 0 0 .5px #20334e1c;
  /* 明暗符号和头像之间留白，随侧栏、玻璃与深浅色底色变化。 */
  mask-image: radial-gradient(circle at 26.5px 26.5px, transparent 8.5px, #000 9.2px);
}
.portrait::before, .portrait::after {
  content: "";
  position: absolute;
  border-radius: 50%;
  background: #fff;
}
.portrait::before { inset: 5px 10px 15px; }
.portrait::after { inset: 17px 4px -5px; }
.mode-mark { position: absolute; bottom: -2px; right: -2px; }
html[data-ani-mode="dark"] .portrait { background: linear-gradient(160deg, #9eafc4, #586c84); }
@media (hover: hover) and (pointer: fine) {
  .account-button:hover { background: var(--apl-fill); }
}
@media (prefers-reduced-motion: no-preference) {
  .account-mark { transition: transform .16s var(--apl-settle); }
  .account-button:active .account-mark { transform: scale(.93); }
  .mode-mark { animation: mode-in .2s var(--apl-settle); }
  @keyframes mode-in { from { opacity: .5; transform: scale(.7) rotate(-20deg); } }
}
@media (forced-colors: active) {
  .portrait { background: ButtonText; forced-color-adjust: none; }
  .portrait::before, .portrait::after { background: ButtonFace; }
}
.apl-account-menu {
  --menu-fill: rgb(252 252 254 / 84%);
  --menu-solid: linear-gradient(165deg, #fefeff, #f5f5f8);
  --menu-edge: rgb(20 25 35 / 12%);
  --menu-rim: rgb(255 255 255 / 82%);
  --menu-shadow: 0 2px 6px rgb(22 27 40 / 8%), 0 10px 28px -4px rgb(22 27 40 / 18%);
  --menu-indent: 25px;
  width: min(max(198px, 11rem), calc(100vw - 32px));
  min-height: 0;
  /* 与浮层的上下 12px 边距一致。首次定位就按可用高度测量，避免反复挤压和翻转。 */
  max-height: calc(100vh - 24px);
  max-height: calc(100dvh - 24px - env(safe-area-inset-top, 0px) - env(safe-area-inset-bottom, 0px));
  overflow: auto;
  overscroll-behavior: contain;
  scroll-padding-block: 5px;
  padding: 5px;
  border-radius: 16px;
  background: var(--menu-solid);
  box-shadow: 0 0 0 .5px var(--menu-edge), inset 0 0 0 1px var(--menu-rim), var(--menu-shadow);
  color: var(--apl-text);
  font-size: var(--apl-label);
  line-height: 1.4;
  user-select: none;
  -webkit-user-select: none;
}
html[data-ani-mode="dark"] .apl-account-menu {
  --menu-fill: rgb(46 46 50 / 86%);
  --menu-solid: linear-gradient(165deg, #343438, #29292d);
  --menu-edge: rgb(0 0 0 / 50%);
  --menu-rim: rgb(255 255 255 / 15%);
  --menu-shadow: 0 2px 6px rgb(0 0 0 / 18%), 0 12px 36px -5px rgb(0 0 0 / 42%);
}
.account-bridge {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  overflow: visible;
  pointer-events: none;
  display: none;
  fill: rgb(242 246 252 / 90%);
  stroke: rgb(124 148 179 / 60%);
  stroke-width: .8px;
}
html[data-ani-mode="dark"] .account-bridge {
  fill: rgb(60 63 72 / 92%);
  stroke: rgb(225 235 255 / 33%);
}
[data-flowing] .account-bridge { display: block; }
html[data-tahoe-glass] .apl-account-menu {
  position: relative;
  background: transparent;
  border-radius: inherit;
  box-shadow: none;
  -webkit-backdrop-filter: none;
  backdrop-filter: none;
}
html[data-tahoe-glass="solid"] .apl-account-menu {
  background: var(--apl-surface);
  border: 1px solid var(--apl-separator);
}
html[data-tahoe-glass] .account-row { border-radius: 13px; }
html[data-tahoe-motion="reduced"] .account-mark,
html[data-tahoe-motion="reduced"] .account-button:active .account-mark,
html[data-tahoe-motion="reduced"] .mode-mark {
  animation: none;
  transform: none;
  transition: none;
}
/* 部分 WebKit 能解析 blur 却透出底层字形。该路径使用不透明的浅层渐变。 */
@supports (backdrop-filter: blur(1px)) and (not (-webkit-backdrop-filter: blur(1px))) {
  .apl-account-menu {
    background: var(--menu-fill);
    backdrop-filter: blur(22px) saturate(1.5);
  }
}
.account-caption {
  padding: 5px 12px 3px var(--menu-indent);
  font-size: var(--apl-footnote);
  font-weight: 550;
  color: var(--apl-secondary);
  color: color-mix(in srgb, var(--apl-secondary) 80%, var(--apl-text));
}
.account-row {
  position: relative;
  display: flex;
  align-items: center;
  text-align: start;
  column-gap: 8px;
  min-height: 32px;
  width: 100%;
  padding: 4px 12px 4px var(--menu-indent);
  border-radius: 11px;
  color: inherit;
  cursor: default;
}
.account-row .tick {
  position: absolute;
  left: 5px;
  stroke: currentColor;
  stroke-width: 1.3;
}
.apl-account-menu hr {
  border: 0;
  height: 1px;
  margin: 5px 9px;
  background: var(--apl-separator);
}
.account-row:disabled { color: var(--apl-tertiary); }
.apl-account-menu[role="menu"]:focus, .apl-account-menu .account-row:focus { outline: none; }
.account-row:enabled:is(:focus, :active) {
  background: var(--apl-button);
  color: white;
}
.account-row:enabled:active { background: #0459bd; }
@media (pointer: coarse), (max-width: 760px) {
  .apl-account-menu { width: min(max(216px, 12rem), calc(100vw - 32px)); font-size: var(--apl-body); }
  .account-row { min-height: 44px; }
}
@media (prefers-reduced-transparency: reduce), (prefers-contrast: more), (forced-colors: active) {
  .apl-account-menu {
    background: var(--apl-surface);
    -webkit-backdrop-filter: none;
    backdrop-filter: none;
    border: 1px solid var(--apl-separator);
  }
}
@media (forced-colors: active) {
  .account-row:enabled:is(:focus, :active) {
    forced-color-adjust: none;
    background: Highlight;
    color: HighlightText;
  }
  .apl-account-menu hr { background: GrayText; forced-color-adjust: none; }
}
.draft-warning, .pending { margin-top: 10px; }
.draft-warning { color: var(--apl-danger); }
</style>

<style>
/* 第一次在菜单外点按只用来收起，不同时打开下方的海报、链接或设置开关。 */
.apl-account-overlay > .v-overlay__scrim { position: fixed; }
.apl-account-overlay:not(.v-overlay--active) > .v-overlay__scrim { pointer-events: none; }
/* 玻璃与滚动面板互为同级，键盘滚到末项时背景仍铺满可视范围。 */
html[data-tahoe-glass] .apl-account-overlay > .apl-account-surface {
  isolation: isolate;
  border-radius: 18px;
  box-shadow: 0 2px 6px rgb(22 27 40 / 9%), 0 14px 34px -6px rgb(22 27 40 / 22%);
}
html[data-tahoe-glass][data-ani-mode="dark"] .apl-account-overlay > .apl-account-surface {
  box-shadow: 0 2px 6px rgb(0 0 0 / 22%), 0 14px 36px -4px rgb(0 0 0 / 46%);
}
.apl-account-surface[data-flowing] { transform-origin: 0 0 !important; }
.apl-account-surface[data-flowing] > .account-lens { border-radius: inherit !important; }
/* 通用的极短过渡仍会让 WebKit 在重定位时读到上一帧坐标。位置从不参与过渡。 */
@media (prefers-reduced-motion: reduce) {
  .apl-account-surface { transition-property: none; }
}

/* Vuetify 把缩放原点放在浮层靠头像的一角。把这角偏移到 44px 按钮的中心，
   以头像为锚点缩放，保留位置翻转。整块表面一起动，不给各行增加延时。 */
@media (prefers-reduced-motion: no-preference) {
  .apl-account-surface {
    --account-x: -22px;
    --account-y: 29px;
  }
  .apl-account-surface[data-placement="top start"] { --account-x: 22px; }
  .apl-account-surface[data-placement="bottom end"] { --account-y: -29px; }
  .apl-account-enter-active {
    transition: opacity 105ms ease-out, transform 215ms cubic-bezier(.18, .86, .24, 1.035);
  }
  .apl-account-enter-from {
    opacity: 0;
    transform: translate(calc(var(--account-x) * .16), calc(var(--account-y) * .16)) scale(.84);
  }
  .apl-account-leave-active {
    transition: opacity 110ms 10ms ease-in, transform 130ms cubic-bezier(.36, 0, .68, .52);
  }
  .apl-account-leave-to {
    opacity: 0;
    transform: translate(calc(var(--account-x) * .06), calc(var(--account-y) * .06)) scale(.94);
  }
}
</style>
