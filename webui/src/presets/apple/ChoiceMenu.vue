<script lang="ts">
export const pageSizes = [10, 25, 50, 100, 0].map(key => ({key, label: key ? String(key) : '全部'}))
export function pageChoices(count: number) {
  return Array.from({length: count}, (_, i) => ({key: i + 1, label: String(i + 1)}))
}
</script>

<script setup lang="ts" generic="T extends string | number">
import {computed, ref, shallowRef, useId, watch} from 'vue'
import {useGlass} from './glass/state'
import GlassLayer from './glass/GlassLayer.vue'
import SymbolIcon from './Symbol.vue'

const value = defineModel<T>({required: true})
const {options, month, label, listLabel, id, separateFirst} = defineProps<{
  options: readonly {key: T; label: string}[]
  label: string
  listLabel?: string
  id?: string
  month?: boolean
  separateFirst?: boolean
}>()
const {enabled} = useGlass()
const listId = useId()
const menu = ref<{activatorEl?: HTMLButtonElement}>()
const list = ref<HTMLElement>()
const open = ref(false)
const placement = ref<'top center' | 'bottom center'>('bottom center')
const maxHeight = ref(360)
// 高亮用实际值标记，后台刷新时插入或删除一行不会让回车选中相邻项。
const highlight = shallowRef<T>()
const selected = computed(() => options.find(item => item.key === value.value))
const active = computed(() => options.findIndex(item => item.key === (highlight.value ?? value.value)))

// 键盘焦点留在入口。只移动列表内部的滚动位置，不让吸顶筛选栏带着页面跳动。
function reveal(i: number) {
  const el = list.value
  const row = el?.children[i] as HTMLElement | undefined
  if (!el || !row) return
  const top = row.offsetTop
  const bottom = top + row.offsetHeight
  if (top < el.scrollTop || !i) el.scrollTop = top
  else if (bottom > el.scrollTop + el.clientHeight) el.scrollTop = bottom - el.clientHeight
}

let query = ''
let lastKey = 0
// 先选入口上下空间较大的一侧，再交给浮层处理左右边缘。短屏至少留出一行可点按的选项。
function measure() {
  const rect = menu.value?.activatorEl?.getBoundingClientRect()
  if (!rect) return
  const bottom = Math.min(innerHeight, window.visualViewport?.height ?? innerHeight)
  const dock = document.querySelector('.apl-shell .tab-bar')?.getBoundingClientRect()
  const above = rect.top - 18
  let below = Math.min(bottom - 12, dock ? dock.top - 8 : bottom) - rect.bottom - 6
  if (Math.max(above, below) < 108) below = bottom - rect.bottom - 18
  placement.value = above > below && below < 360 ? 'top center' : 'bottom center'
  maxHeight.value = Math.max(54, Math.min(360, Math.floor(Math.max(above, below))))
}

watch(open, (shown, _, clear) => {
  query = ''
  highlight.value = undefined
  const button = menu.value?.activatorEl
  if (!shown || !button) return
  button.focus({preventScroll: true})
  measure()
  const size = new ResizeObserver(measure)
  size.observe(button)
  window.addEventListener('resize', measure)
  window.visualViewport?.addEventListener('resize', measure)
  clear(() => {
    size.disconnect()
    window.removeEventListener('resize', measure)
    window.visualViewport?.removeEventListener('resize', measure)
  })
}, {flush: 'sync'})
watch([list, open, () => options], ([el, shown], _, clear) => {
  if (!el || !shown) return
  if (active.value < 0) highlight.value = value.value
  const size = new ResizeObserver(() => reveal(active.value))
  size.observe(el)
  reveal(active.value)
  clear(() => size.disconnect())
}, {flush: 'post'})

function close() {
  open.value = false
  menu.value?.activatorEl?.focus({preventScroll: true})
}
function choose(key: T) {
  if (!open.value || !options.some(item => item.key === key)) return
  close()
  if (key !== value.value) value.value = key
}
function navigate(e: KeyboardEvent) {
  if (e.isComposing || e.metaKey || e.ctrlKey || e.altKey) return
  const key = e.key
  if (key === 'Tab') {
    open.value = false
    return
  }
  const typing = month ? /^\d$/.test(key) : /^[\p{L}\p{N}]$/u.test(key)
  const page = key === 'PageUp' || key === 'PageDown'
  if (page && !open.value) return
  if (!typing && !page && !['ArrowDown', 'ArrowUp', 'Home', 'End', 'Enter', ' ', 'Escape'].includes(key)) return
  if (!open.value && key === 'Escape') return
  e.preventDefault()
  e.stopImmediatePropagation()
  if (key === 'Escape') return close()
  if (key === 'Enter' || key === ' ') {
    if (e.repeat) return
    if (open.value) choose(highlight.value ?? value.value)
    else {
      open.value = true
      highlight.value = value.value
    }
    return
  }
  const wasOpen = open.value
  open.value = true
  let i = active.value
  const last = options.length - 1
  if (typing) {
    // 依次匹配可见名称、字段名或页码，月份支持直接输入 202607。
    const character = key.normalize('NFKC').toLowerCase()
    // 年月固定六位，紧接着键入另一组年月时无需先等待超时。
    const continuing = e.timeStamp - lastKey < 900 && (!month || query.length < 6)
    query = (continuing ? query : '') + character
    lastKey = e.timeStamp
    const find = (prefix: string) => options.findIndex(item => month
      ? String(item.key).replace('-', '').startsWith(prefix)
      : item.label.toLowerCase().startsWith(prefix) || String(item.key).toLowerCase().startsWith(prefix))
    let match = find(query)
    if (match < 0 && !month) {
      query = character
      match = find(query)
    }
    if (match < 0) {
      // 月份可以不连续。前五位命中过的月份不能成为第六位未命中时的回车目标。
      if (month) {
        highlight.value = undefined
        reveal(active.value)
      }
      return
    }
    i = match
  } else {
    query = ''
    if (key === 'Home') i = 0
    else if (key === 'End') i = last
    else if (wasOpen) {
      const el = list.value
      const rowHeight = el?.firstElementChild?.clientHeight
      const step = page && el && rowHeight ? Math.max(1, Math.floor(el.clientHeight / rowHeight) - 1) : 1
      i = Math.max(0, Math.min(last, i + (key.endsWith('Down') ? step : -step)))
    }
  }
  highlight.value = options[i]?.key
  reveal(i)
}
let x = -1, y = -1
function point(e: PointerEvent, key?: T) {
  // WebKit 在列表滚到静止的指针下方时也会派发移动事件。不要覆盖刚用键盘定位的行。
  if (e.clientX === x && e.clientY === y) return
  x = e.clientX
  y = e.clientY
  if (e.pointerType !== 'touch' && open.value) highlight.value = key
}
function dismiss(e: MouseEvent) {
  // 触屏上第一次点菜单外只收起，不打开下方海报。
  if (open.value && (e.target as Element).classList.contains('v-overlay__scrim')) close()
}
</script>

<template>
  <select v-if="!month && !enabled" :id="id" v-model="value" class="choice-trigger" :aria-label="label">
    <option v-for="item in options" :key="item.key" :value="item.key">{{ item.label }}</option>
  </select>
  <v-menu v-else ref="menu" v-model="open" :location="placement" :offset="6" :capture-focus="false" scroll-strategy="close"
          class="apl-choice-overlay" :class="{'apl-month-overlay': month}" scrim="rgba(0, 0, 0, 0)"
          @click="dismiss" @click:outside="close" content-class="lg-popover" transition="apl-library-menu">
    <template #activator="{props}">
      <button v-bind="props" :id="id" class="choice-trigger" :class="{'month-trigger': month}"
              type="button" role="combobox" :aria-label="label" aria-haspopup="listbox"
              :aria-controls="open ? listId : undefined" :aria-owns="undefined"
              :aria-activedescendant="open && active >= 0 ? listId + '-' + active : undefined"
              @pointerdown="point($event)" @keydown.capture="navigate">
        <span>{{ selected?.label }}</span>
        <SymbolIcon v-if="month" name="chevron-down" :size="13"/>
      </button>
    </template>
    <div class="choice-menu" :class="{'month-menu': month}" :style="{maxHeight: maxHeight + 'px'}"
         :inert="!open" @mousedown.prevent @click.stop>
      <div :id="listId" ref="list" class="choices" :class="{months: month, separate: separateFirst}"
           role="listbox" :aria-label="listLabel || label" @pointerleave="point($event)">
        <div v-for="(item, i) in options" :id="listId + '-' + i" :key="item.key" role="option"
             :aria-selected="item.key === value" :class="{highlight: item.key === highlight}"
             @pointermove="point($event, item.key)" @click="choose(item.key)">
          <SymbolIcon v-if="item.key === value" name="check" class="tick" :size="15"/>
          <span>{{ item.label }}</span>
        </div>
      </div>
    </div>
    <GlassLayer kind="menu" :radius="18"/>
  </v-menu>
</template>

<style scoped>
:where(button.choice-trigger:not(.month-trigger)) {
  border-radius: 999px;
  font-variant-numeric: tabular-nums;
  color: var(--apl-text);
  cursor: pointer;
  font-weight: 500;
  min-height: 40px;
  min-width: 40px;
}
.choice-trigger[aria-expanded="true"] { background: var(--apl-fill); }
.month-trigger {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-height: 36px;
  max-width: 100%;
  padding-inline: 11px;
  border-radius: 999px;
  color: var(--apl-text);
  font-weight: 500;
}
.month-trigger span { overflow: hidden; text-overflow: ellipsis; }
.month-trigger :deep(svg) { color: var(--apl-secondary); }
.month-trigger[aria-expanded="true"] :deep(svg) { transform: rotate(180deg); }
@media (hover: hover) and (pointer: fine) {
  button.choice-trigger:hover { background: var(--apl-fill); }
}
@media (prefers-reduced-motion: no-preference) {
  .month-trigger { transition: background-color 125ms ease, transform 155ms var(--apl-ease); }
  .month-trigger:active { transform: scale(.97); }
  .month-trigger :deep(svg) { transition: transform 185ms var(--apl-settle); }
}
@container library (max-width: 325px) {
  .month-trigger { gap: 3px; padding-inline: 4px; }
}
.choice-menu {
  display: flex;
  flex-direction: column;
  min-height: 0;
  min-width: 100%;
  width: min(max(162px, 10rem), calc(100vw - 32px));
  padding: 5px;
  border-radius: 18px;
  background: var(--apl-surface);
  box-shadow: var(--apl-popover-shadow);
  color: var(--apl-text);
  font-size: var(--apl-label);
  font-variant-numeric: tabular-nums;
  line-height: 1.4;
  user-select: none;
  -webkit-user-select: none;
}
html[data-tahoe-glass="on"] .choice-menu { background: transparent; box-shadow: none; }
.choices {
  position: relative;
  border-radius: 13px;
  overflow-y: auto;
  overscroll-behavior: contain;
  scrollbar-width: thin;
}
.choices [role="option"] {
  position: relative;
  display: flex;
  align-items: center;
  min-height: 36px;
  padding: 5px 14px 5px 30px;
  border-radius: 13px;
  overflow-wrap: anywhere;
  cursor: default;
}
.choices.separate [role="option"]:first-child { margin-bottom: 9px; }
.choices.separate [role="option"]:first-child::after {
  content: "";
  position: absolute;
  inset: auto 9px -5px;
  height: 1px;
  background: var(--apl-separator);
}
.choices .tick { position: absolute; left: 8px; stroke: currentColor; stroke-width: 1.3; }
.choices [role="option"]:not(.highlight, :active) .tick { color: var(--apl-lens-ink, var(--apl-accent)); }
.choices [aria-selected="true"] { font-weight: 550; }
.choices .highlight, .choices [role="option"]:active { background: var(--apl-button); color: white; }
@media (pointer: coarse), (max-width: 760px) {
  :where(button.choice-trigger:not(.month-trigger)) { min-width: 44px; min-height: 44px; }
  .month-trigger, .choices [role="option"] { min-height: 44px; }
  .choice-menu { font-size: var(--apl-body); width: min(max(176px, 11rem), calc(100vw - 32px)); }
}
@media (prefers-contrast: more), (forced-colors: active) {
  .choice-menu { border: 1px solid currentColor; }
}
@media (forced-colors: active) {
  .choices .highlight, .choices [role="option"]:active {
    forced-color-adjust: none;
    background: Highlight;
    color: HighlightText;
  }
}
</style>

<style>
/* 排序、每页条数和来源字段沿用各自的箭头布局。 */
.choice-trigger[aria-expanded="true"] + svg { rotate: 180deg; }
@media (prefers-reduced-motion: no-preference) {
  button.choice-trigger + svg { transition: rotate 185ms var(--apl-settle); }
}
.apl-choice-overlay > .v-overlay__scrim { position: fixed; }
.apl-choice-overlay:not(.v-overlay--active) > .v-overlay__scrim { pointer-events: none; }
</style>
