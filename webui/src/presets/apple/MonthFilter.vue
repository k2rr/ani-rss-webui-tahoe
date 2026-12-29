<script setup lang="ts">
import {computed, ref, useId, watch} from 'vue'
import {monthLabel} from './libraryCalendar'
import GlassLayer from './glass/GlassLayer.vue'
import SymbolIcon from './Symbol.vue'

const value = defineModel<string>({required: true})
const {months} = defineProps<{months: string[]}>()
const listId = useId()
const menu = ref<{activatorEl?: HTMLButtonElement}>()
const list = ref<HTMLElement>()
const open = ref(false)
const placement = ref<'top center' | 'bottom center'>('bottom center')
const maxHeight = ref(360)
// 高亮用月份值标记，后台刷新时插入或删除一行不会让回车选中相邻月份。
const highlight = ref<string>()
const options = computed(() => {
  // 月份可从侧栏进入。刷新后即使该月暂时不在候选中，也要能看见并清除它。
  const keys = new Set(months.filter(Boolean))
  const current = value.value
  return ['', ...(current && !keys.has(current) ? [current] : []), ...keys]
})
const active = computed(() => options.value.indexOf(highlight.value ?? value.value))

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

let digits = ''
let lastKey = 0
// 先选入口上下空间较大的一侧，再交给浮层处理左右边缘。短屏至少留出一行可点按的月份。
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
  digits = ''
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
watch([list, open, options], ([el, shown], _, clear) => {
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
function choose(key: string) {
  if (!open.value || !options.value.includes(key)) return
  close()
  value.value = key
}
function navigate(e: KeyboardEvent) {
  if (e.isComposing || e.metaKey || e.ctrlKey || e.altKey) return
  const key = e.key
  if (key === 'Tab') {
    open.value = false
    return
  }
  const digit = /^\d$/.test(key)
  const page = key === 'PageUp' || key === 'PageDown'
  if (page && !open.value) return
  if (!digit && !page && !['ArrowDown', 'ArrowUp', 'Home', 'End', 'Enter', ' ', 'Escape'].includes(key)) return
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
  const last = options.value.length - 1
  if (digit) {
    // 长列表可直接输入年份或连续输入年月，如 202607。
    digits = (e.timeStamp - lastKey < 900 ? digits : '') + key
    lastKey = e.timeStamp
    const match = options.value.findIndex(k => k.replace('-', '').startsWith(digits))
    if (match < 0) return
    i = match
  } else {
    digits = ''
    if (key === 'Home') i = 0
    else if (key === 'End') i = last
    else if (wasOpen) {
      const el = list.value
      const rowHeight = el?.firstElementChild?.clientHeight
      const step = page && el && rowHeight ? Math.max(1, Math.floor(el.clientHeight / rowHeight) - 1) : 1
      i = Math.max(0, Math.min(last, i + (key.endsWith('Down') ? step : -step)))
    }
  }
  highlight.value = options.value[i]
  reveal(i)
}
let x = -1, y = -1
function point(e: PointerEvent, key?: string) {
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
  <v-menu ref="menu" v-model="open" :location="placement" :offset="6" :capture-focus="false" scroll-strategy="close"
          class="apl-month-overlay" scrim="rgba(0, 0, 0, 0)" @click="dismiss" @click:outside="close"
          content-class="lg-popover" transition="apl-library-menu">
    <template #activator="{props}">
      <button v-bind="props" class="month-trigger" type="button" role="combobox" aria-label="按放送月份筛选"
              aria-haspopup="listbox" :aria-controls="open ? listId : undefined" :aria-owns="undefined"
              :aria-activedescendant="open && active >= 0 ? listId + '-' + active : undefined"
              @pointerdown="point($event)" @keydown.capture="navigate">
        <span>{{ monthLabel(value) || '全部月份' }}</span>
        <SymbolIcon name="chevron-down" :size="13"/>
      </button>
    </template>
    <div class="month-menu" :style="{maxHeight: maxHeight + 'px'}" :inert="!open" @mousedown.prevent @click.stop>
      <div :id="listId" ref="list" class="months" role="listbox" aria-label="放送月份" @pointerleave="point($event)">
        <div v-for="(key, i) in options" :id="listId + '-' + i" :key="key" role="option"
             :aria-selected="key === value" :class="{highlight: key === highlight}" @pointermove="point($event, key)"
             @click="choose(key)">
          <SymbolIcon v-if="key === value" name="check" class="tick" :size="15"/>
          <span>{{ monthLabel(key) || '全部月份' }}</span>
        </div>
      </div>
    </div>
    <GlassLayer kind="menu" :radius="18"/>
  </v-menu>
</template>

<style scoped>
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
.month-trigger[aria-expanded="true"] { background: var(--apl-fill); }
.month-trigger[aria-expanded="true"] :deep(svg) { transform: rotate(180deg); }
@media (hover: hover) and (pointer: fine) {
  .month-trigger:hover { background: var(--apl-fill); }
}
@media (prefers-reduced-motion: no-preference) {
  .month-trigger { transition: background-color 125ms ease, transform 155ms var(--apl-ease); }
  .month-trigger:active { transform: scale(.97); }
  .month-trigger :deep(svg) { transition: transform 185ms var(--apl-settle); }
}
@container library (max-width: 325px) {
  .month-trigger { gap: 3px; padding-inline: 4px; }
}
.month-menu {
  display: flex;
  flex-direction: column;
  min-height: 0;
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
html[data-tahoe-glass="on"] .month-menu { background: transparent; box-shadow: none; }
.months {
  position: relative;
  border-radius: 13px;
  overflow-y: auto;
  overscroll-behavior: contain;
  scrollbar-width: thin;
}
.months [role="option"] {
  position: relative;
  display: flex;
  align-items: center;
  min-height: 36px;
  padding: 5px 14px 5px 30px;
  border-radius: 13px;
  overflow-wrap: anywhere;
  cursor: default;
}
.months [role="option"]:first-child { margin-bottom: 9px; }
.months [role="option"]:first-child::after {
  content: "";
  position: absolute;
  inset: auto 9px -5px;
  height: 1px;
  background: var(--apl-separator);
}
.months .tick { position: absolute; left: 8px; stroke: currentColor; stroke-width: 1.3; }
.months [role="option"]:not(.highlight, :active) .tick { color: var(--apl-lens-ink, var(--apl-accent)); }
.months [aria-selected="true"] { font-weight: 550; }
.months .highlight, .months [role="option"]:active { background: var(--apl-button); color: white; }
@media (pointer: coarse), (max-width: 760px) {
  .month-trigger, .months [role="option"] { min-height: 44px; }
  .month-menu { font-size: var(--apl-body); width: min(max(176px, 11rem), calc(100vw - 32px)); }
}
@media (prefers-contrast: more), (forced-colors: active) {
  .month-menu { border: 1px solid currentColor; }
}
@media (forced-colors: active) {
  .months .highlight, .months [role="option"]:active {
    forced-color-adjust: none;
    background: Highlight;
    color: HighlightText;
  }
}
</style>

<style>
.apl-month-overlay > .v-overlay__scrim { position: fixed; }
.apl-month-overlay:not(.v-overlay--active) > .v-overlay__scrim { pointer-events: none; }
</style>
