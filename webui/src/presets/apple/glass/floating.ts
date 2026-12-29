import {computed, nextTick, onActivated, onDeactivated, ref, watch, type Ref} from 'vue'
import {useGlass} from './state'

// 只在筛选条抵达顶边或离开时切换材质。不监听滚动，不在每一帧读布局。
// 多选时把顶边交给批量工具栏，短屏和多行超高时优先留出内容空间。
export function useFloatingFilters(bar: Ref<HTMLElement | undefined>, selecting: Readonly<Ref<boolean>>) {
  const {enabled, solid} = useGlass()
  const active = ref(true)
  const pinned = ref(false)
  const height = ref(0)
  const floating = computed(() => enabled.value && !solid.value && !selecting.value && active.value &&
    typeof IntersectionObserver !== 'undefined')
  onActivated(() => active.value = true)
  onDeactivated(() => active.value = false)

  // 横屏、放大字体或系统切到实色时，保留键盘用户正在操作的筛选项。
  watch(height, async (value, old) => {
    if (value || !old || !active.value) return
    const target = document.activeElement
    if (!(target instanceof HTMLElement) || !bar.value?.contains(target)) return
    await nextTick()
    if (document.activeElement !== target || !target.isConnected) return
    const rect = target.getBoundingClientRect()
    if (rect.top < 0 || rect.bottom > innerHeight) target.scrollIntoView({block: 'nearest', behavior: 'instant'})
  })

  watch([bar, floating], ([el, allow], _, clear) => {
    height.value = 0
    pinned.value = false
    if (!el || !allow) return
    let edge: IntersectionObserver | undefined
    let generation = 0
    async function measure() {
      const id = ++generation
      if (!el?.isConnected) return
      edge?.disconnect()
      edge = undefined
      const h = el.offsetHeight
      const fits = window.innerHeight > 480 && h < window.innerHeight * .23
      height.value = fits ? h : 0
      if (!fits) {
        pinned.value = false
        return
      }
      // can-pin 会在下一次渲染才写入。等实际安全区偏移生效后再确定吸顶坐标。
      await nextTick()
      if (id !== generation || !el.isConnected) return
      const inset = parseFloat(getComputedStyle(el).top) || 0
      // 根边界向下多收 1px。普通流里整条可见，吸顶后恰好裁去这 1px。
      edge = new IntersectionObserver(([entry], observer) => {
        if (observer !== edge || !entry.rootBounds) return
        // threshold=1 时，浏览器可能在部分相交时就返回 isIntersecting=false。
        // 以实际的边界坐标判定，避免已经吸顶的文字裸露在海报上。
        pinned.value = entry.boundingClientRect.top < entry.rootBounds.top
      }, {threshold: [.995, 1], rootMargin: '-' + (Math.ceil(inset) + 1) + 'px 0px 0px'})
      edge.observe(el)
    }
    const size = new ResizeObserver(measure)
    size.observe(el, {box: 'border-box'})
    window.addEventListener('resize', measure)
    clear(() => {
      generation++
      window.removeEventListener('resize', measure)
      size.disconnect()
      edge?.disconnect()
      edge = undefined
    })
  }, {flush: 'post', immediate: true})
  return {pinned, floating, height}
}
