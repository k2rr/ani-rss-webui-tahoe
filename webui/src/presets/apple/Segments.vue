<script setup lang="ts">
import {onActivated, onBeforeUnmount, onDeactivated, onMounted, ref} from 'vue'
import './segments.css'

const group = ref<HTMLDivElement>()
let disconnect: (() => void) | undefined

function observe() {
  if (!group.value || disconnect) return
  const root = group.value
  let previous: HTMLButtonElement | undefined
  let bounds = ''

  function measure() {
    const selected = root.querySelectorAll<HTMLButtonElement>(
      ':scope > button:is([aria-pressed="true"], [aria-selected="true"])'
    )
    const button = selected.length === 1 ? selected[0] : undefined
    // 日志筛选允许多选，此时保留每个按钮自己的高亮。
    if (!button || !button.offsetWidth || !button.offsetHeight) {
      delete root.dataset.aplThumb
      previous = undefined
      return
    }
    // 相对于定位容器测量，避免把页面或弹窗入场时的缩放计入底片。
    const {offsetLeft: x, offsetTop: y, offsetWidth: width, offsetHeight: height} = button
    const next = `${x},${y},${width},${height}`
    if (button === previous && bounds === next) return
    root.dataset.aplThumb = previous && button !== previous ? 'slide' : 'still'
    root.style.setProperty('--apl-thumb-offset', `${x}px, ${y}px`)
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
    if (records.some(r => r.type === 'childList' && r.target === root)) watchSizes()
    measure()
  })
  changes.observe(root, {
    childList: true, subtree: true, attributeFilter: ['aria-pressed', 'aria-selected']
  })
  watchSizes()
  measure()
  disconnect = () => {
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
