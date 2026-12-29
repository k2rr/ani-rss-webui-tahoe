<script lang="ts">
import {fitText, type FitKind} from './preview'

// 只给可见的行测量字宽。一个预览可以有数百个资源，共享画布，滚动时不循环读取布局。
let measureContext: CanvasRenderingContext2D | null | undefined
const updateText = new WeakMap<Element, () => void>()
const resized = new ResizeObserver(entries => {
  for (const {target} of entries) updateText.get(target)?.()
})
const visible = new IntersectionObserver(entries => {
  for (const {target, isIntersecting} of entries) {
    if (isIntersecting) resized.observe(target)
    else resized.unobserve(target)
  }
}, {rootMargin: '180px 0px'})
const allowGlance = matchMedia('(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)')
</script>

<script setup lang="ts">
import {nextTick, onBeforeUnmount, onMounted, ref, watch} from 'vue'

const props = withDefaults(defineProps<{
  text: string
  kind?: FitKind
  /** 仅用于海报条上的单行片名。文件与路径保持静止。 */
  glance?: boolean
}>(), {kind: 'file'})
const box = ref<HTMLElement>()
const line = ref<HTMLElement>()
const full = ref<HTMLElement>()
const clipped = ref(props.text)
const peeking = ref(false)
const canGlance = ref(false)
let trigger: HTMLElement | null | undefined
let timer: ReturnType<typeof setTimeout> | undefined
let motion: Animation | undefined
let revision = 0

function reset() {
  clearTimeout(timer)
  motion?.cancel()
  motion = undefined
  peeking.value = false
}
async function layout() {
  const el = box.value
  if (!el) return
  const id = ++revision
  reset()
  const width = el.clientWidth
  if (!width) return
  // 原文始终参与 max-content 排版，省略后的短字符串不会反过来压缩容器。
  // 目录按钮按内容收缩，宽度经常与全文恰好相等。比较两个同级坐标系的
  // 小数宽度，只有确实超宽才给省略符留余量。
  if (full.value && full.value.getBoundingClientRect().width <= el.getBoundingClientRect().width) {
    clipped.value = props.text
    canGlance.value = false
    return
  }
  measureContext ??= document.createElement('canvas').getContext('2d')
  if (!measureContext) return
  const css = getComputedStyle(line.value ?? el)
  const ctx = measureContext
  const font = [css.fontStyle, css.fontWeight, css.fontSize, css.fontFamily].join(' ')
  const spacing = css.letterSpacing === 'normal' ? '0px' : css.letterSpacing
  let budget = width - 2
  for (let pass = 0; pass < 4; pass++) {
    // 画布由所有行共用。跨过更新周期后，先恢复当前行的字体。
    ctx.font = font
    if ('letterSpacing' in ctx) ctx.letterSpacing = spacing
    if (!pass) canGlance.value = props.glance && ctx.measureText(props.text).width - width <= 138 && allowGlance.matches
    clipped.value = fitText(props.text, Math.max(1, budget), text => ctx.measureText(text).width, props.kind)
    if (props.kind === 'label' || pass === 3) return
    // WebKit 在中西文混排时，实际字形可能比 Canvas 多占几个像素。
    // scrollWidth 会取整，用同批更新后的真实字宽核对，防止尾部再被截一次。
    await nextTick()
    const target = line.value
    if (id !== revision || !target || peeking.value || !target.isConnected) return
    const range = document.createRange()
    range.selectNodeContents(target)
    const room = target.getBoundingClientRect().width
    if (!room) return
    const excess = range.getBoundingClientRect().width - room
    if (excess < -.5) return
    budget -= Math.ceil(Math.max(0, excess) * width / room) + 2
  }
}

// 指针停住或键盘焦点到达后，才对单个有溢出的标题平移一次。离开时立即还原。
function glance(event: Event) {
  reset()
  if (!canGlance.value || clipped.value === props.text || !allowGlance.matches) return
  if (event.type === 'focus' && !trigger?.matches(':focus-visible')) return
  timer = setTimeout(async () => {
    if (!allowGlance.matches) return
    peeking.value = true
    await nextTick()
    if (!peeking.value || !box.value || !line.value) return
    const distance = line.value.scrollWidth - box.value.clientWidth
    // 极长文本如果要读完，速度就会过快。保留原生悬浮全文。
    if (distance < 2 || distance > 138 || !line.value.animate) return reset()
    motion = line.value.animate([
      {transform: 'translateX(0)', offset: 0},
      {transform: 'translateX(-' + distance + 'px)', offset: .74},
      {transform: 'translateX(-' + distance + 'px)', offset: 1},
    ], {duration: Math.max(1600, Math.round(distance * 34)), easing: 'linear', iterations: 1})
    motion.onfinish = () => { peeking.value = false; motion = undefined }
  }, 1150)
}

onMounted(() => {
  if (!box.value) return
  updateText.set(box.value, layout)
  visible.observe(box.value)
  if (props.glance) {
    allowGlance.addEventListener('change', layout)
    trigger = box.value.closest('button')
    trigger?.addEventListener('pointerenter', glance)
    trigger?.addEventListener('pointerleave', reset)
    trigger?.addEventListener('focus', glance)
    trigger?.addEventListener('blur', reset)
    trigger?.addEventListener('pointerdown', reset)
  }
})
watch(() => [props.text, props.kind], () => {
  clipped.value = props.text
  layout()
}, {flush: 'post'})
onBeforeUnmount(() => {
  reset()
  allowGlance.removeEventListener('change', layout)
  if (box.value) {
    visible.unobserve(box.value)
    resized.unobserve(box.value)
    updateText.delete(box.value)
  }
  trigger?.removeEventListener('pointerenter', glance)
  trigger?.removeEventListener('pointerleave', reset)
  trigger?.removeEventListener('focus', glance)
  trigger?.removeEventListener('blur', reset)
  trigger?.removeEventListener('pointerdown', reset)
})
</script>

<template>
  <span ref="box" class="fit" :title="clipped === text || canGlance ? undefined : text">
    <span ref="full" class="full">{{ text }}</span>
    <span ref="line" class="line" :class="{peeking}" aria-hidden="true">{{ peeking ? text : clipped }}</span>
  </span>
</template>

<style scoped>
.fit {
  display: block;
  position: relative;
  min-width: 0;
  max-width: 100%;
  white-space: nowrap;
  overflow: hidden;
  text-autospace: no-autospace;
}
.line { display: block; width: max-content; font-variant-numeric: normal; }
.line:not(.peeking) { width: 100%; overflow: hidden; text-overflow: ellipsis; }
/* 同一位置保留完整的可访问文本和原始内在宽度，不拿缩略后的单行当测量依据。 */
.full { display: block; width: max-content; height: 1px; margin-bottom: -1px; overflow: hidden; clip-path: inset(50%); font-variant-numeric: normal; }
</style>
