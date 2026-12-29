<script setup lang="ts">
import {onActivated, onBeforeUnmount, onDeactivated, onMounted, ref, watch} from 'vue'
import {selectionBox, selectionFlow} from './glass/selection'
import {useGlass} from './glass/state'
import './segments.css'

const group = ref<HTMLDivElement>()
const {animated} = useGlass()
const flow = selectionFlow()
watch(animated, flow.cancel)
let disconnect: (() => void) | undefined

function observe() {
  if (!group.value || disconnect) return
  const root = group.value
  let previous: HTMLButtonElement | undefined
  let bounds: ReturnType<typeof selectionBox> | undefined

  function measure() {
    const selected = root.querySelectorAll<HTMLButtonElement>(
      ':scope > button:is([aria-pressed="true"], [aria-selected="true"])'
    )
    const button = selected.length === 1 ? selected[0] : undefined
    // 日志筛选允许多选，此时保留每个按钮自己的高亮。
    if (!button || !button.offsetWidth || !button.offsetHeight) {
      flow.cancel()
      delete root.dataset.aplThumb
      previous = undefined
      bounds = undefined
      return
    }
    // 相对于定位容器测量，避免把页面或弹窗入场时的缩放计入底片。
    const next = selectionBox(button)
    const {x, y, width, height} = next
    if (button === previous && bounds && x === bounds.x && y === bounds.y &&
        width === bounds.width && height === bounds.height) return
    if (animated.value && previous && button !== previous && bounds && !button.disabled) {
      flow.move(root, bounds, next, 10)
    } else flow.cancel()
    root.dataset.aplThumb = previous && button !== previous ? 'slide' : 'still'
    root.style.setProperty('--apl-thumb-offset', `${x}px, ${y}px`)
    root.style.setProperty('--apl-thumb-center', `${x + width / 2}px ${y + height / 2}px`)
    root.style.setProperty('--apl-thumb-width', `${width}px`)
    root.style.setProperty('--apl-thumb-height', `${height}px`)
    previous = button
    bounds = next
  }

  const sizes = new ResizeObserver(measure)
  function watchSizes() {
    // 字体、计数或换行会改变前面按钮的宽度，即使整组宽度未变。
    sizes.disconnect()
    sizes.observe(root)
    for (const button of root.querySelectorAll(':scope > button')) sizes.observe(button)
  }
  const changes = new MutationObserver(records => {
    // 临时液桥不改变按钮位置，也不应让 ResizeObserver 反复重新绑定。
    const buttonsChanged = records.some(r => r.target === root &&
      [...r.addedNodes, ...r.removedNodes].some(el => el instanceof HTMLButtonElement))
    if (buttonsChanged) watchSizes()
    else if (records.every(r => r.target === root)) return
    measure()
  })
  changes.observe(root, {
    childList: true, subtree: true, attributeFilter: ['aria-pressed', 'aria-selected']
  })
  watchSizes()
  measure()
  disconnect = () => {
    flow.cancel()
    changes.disconnect()
    sizes.disconnect()
  }
}

function stop() {
  disconnect?.()
  disconnect = undefined
}

onMounted(observe)
onActivated(observe)
onDeactivated(stop)
onBeforeUnmount(stop)
</script>

<template>
  <div ref="group" class="apl-segments apl-segments--sliding"><slot/></div>
</template>
