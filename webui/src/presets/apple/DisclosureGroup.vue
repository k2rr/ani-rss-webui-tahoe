<script setup lang="ts">
import {nextTick, ref, useId} from 'vue'
import Reveal from './Reveal.vue'
import SymbolIcon from './Symbol.vue'

const {title, icon, summary, attention, initial} = defineProps<{
  title: string
  icon: string
  summary?: string
  attention?: boolean
  initial?: boolean
}>()
const open = ref(!!initial)
const bodyId = useId()
const trigger = ref<HTMLButtonElement>()
let afterOpen: (() => void) | undefined
function show(onVisible: () => void) {
  if (open.value) void nextTick(onVisible)
  else {
    afterOpen = onVisible
    open.value = true
  }
}
function toggle() {
  afterOpen = undefined
  open.value = !open.value
}
defineExpose({show})

// 折叠时只卸载控件。值保留在父级草稿中，不会触发保存或重置。
function revealFields() {
  if (!open.value) return
  if (afterOpen) {
    const callback = afterOpen
    afterOpen = undefined
    callback()
    return
  }
  const button = trigger.value
  const viewport = button?.closest('.apl-editor-scroll')
  if (!button || !viewport) return
  const y = button.getBoundingClientRect().top - viewport.getBoundingClientRect().top
  // 从底部展开时，让标题和新字段一起进入视野。只滚动这张表单。
  if (y > viewport.clientHeight * .38) {
    viewport.scrollTo({top: viewport.scrollTop + y - 12,
      behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth'})
  }
}
</script>

<template>
  <section class="disclosure" :class="{open}">
    <button ref="trigger" type="button" :aria-expanded="open" :aria-controls="bodyId"
            class="disclosure-title" @click="toggle">
      <SymbolIcon class="glyph" :name="icon" :size="20"/>
      <span>{{ title }}</span>
      <span :class="{attention}" class="explanation" :title="summary">{{ summary }}</span>
      <SymbolIcon class="chevron" name="chevron-right" :size="16"/>
    </button>
    <div :id="bodyId" :inert="!open">
      <Reveal :show="open" @revealed="revealFields">
        <div class="details"><slot/></div>
      </Reveal>
    </div>
  </section>
</template>

<style scoped>
.disclosure { position: relative; }
.disclosure + .disclosure::before {
  content: "";
  position: absolute;
  inset: 0 0 auto 48px;
  border-top: 1px solid var(--apl-separator);
}
.disclosure-title {
  width: 100%;
  display: flex;
  align-items: center;
  padding: 12px 16px;
  gap: 12px;
  text-align: left;
  min-height: 53px;
  border-radius: 12px;
  font-size: var(--apl-body);
  color: var(--apl-text);
  white-space: nowrap;
  font-weight: 500;
}
.glyph { color: var(--apl-accent); }
.chevron { color: var(--apl-tertiary); transition: transform 180ms var(--apl-ease); }
.open .chevron { transform: rotate(90deg); }
.explanation {
  margin-left: auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  color: var(--apl-secondary);
  font-size: var(--apl-label);
  font-variant-numeric: tabular-nums;
  font-weight: 400;
}
.explanation.attention { color: var(--apl-danger); }
.details { padding: 8px 18px 23px; display: grid; gap: 19px; grid-template-columns: minmax(0, 1fr); }
@media (hover: hover) { .disclosure-title:hover { background: var(--apl-fill); } }
@media (max-width: 520px) {
  .disclosure-title { padding: 12px 14px; gap: 9px; }
  .disclosure + .disclosure::before { left: 43px; }
  .explanation { font-size: var(--apl-caption); }
  .details { padding: 6px 14px 20px; }
}
@media (max-width: 380px) {
  .disclosure-title { display: grid; grid-template-columns: 20px minmax(0, 1fr) 16px; gap: 2px 10px; }
  .chevron, .glyph { grid-row: 1 / 3; }
  .chevron { grid-column: 3; }
  .explanation { grid-column: 2; width: 100%; }
}
</style>
