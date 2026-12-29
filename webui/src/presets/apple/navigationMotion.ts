import {nextTick, onBeforeUnmount, watch, type Ref} from 'vue'
import {useRoute} from 'vue-router'
import {selectionBox, selectionFlow} from './glass/selection'
import {useGlass} from './glass/state'
import './segments.css'

/** 导航选区从上一项移动，图标和文字保持稳定。每次都从屏幕上的当前位置接续。 */
export function useNavigationMotion(root: Ref<HTMLElement | undefined>) {
  const route = useRoute()
  const {enabled, animated} = useGlass()
  const flow = selectionFlow()
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  const selected = () => root.value?.querySelector<HTMLElement>('.nav-selection')
  let bar: Animation | undefined
  let content: Animation | undefined
  let generation = 0

  function cancel() {
    generation++
    flow.cancel()
    bar?.cancel()
    content?.cancel()
  }
  reduced.addEventListener('change', cancel)
  watch([enabled, animated], cancel)
  onBeforeUnmount(() => {
    reduced.removeEventListener('change', cancel)
    cancel()
  })

  watch(() => route.name, async () => {
    const id = ++generation
    if (reduced.matches || (enabled.value && !animated.value) || !root.value) return
    const source = selected()
    const start = animated.value && source?.parentElement ? selectionBox(source.parentElement) : undefined
    const previous = source?.getBoundingClientRect()
    const group = source?.closest<HTMLElement>('.destinations, .rail-account, .tab-bar')
    await nextTick()
    if (id !== generation) return
    const marker = selected()
    const rect = marker?.getBoundingClientRect()
    bar?.cancel()
    if (marker && rect && previous && rect.width && previous.width) {
      const x = previous.left - rect.left
      const y = previous.top - rect.top
      const tab = marker.closest('.tab-bar')
      // 切换底部设置时就地淡入，避免选区横穿整列月份。
      if (group && !group.contains(marker)) {
        flow.cancel()
        bar = marker.animate([{opacity: 0}, {opacity: 1}], {duration: 155, easing: 'ease-out'})
      } else if (group && marker.parentElement && start && animated.value) {
        flow.move(group, start, selectionBox(marker.parentElement), tab ? 28 : 12, !tab)
      } else if (Math.abs(tab ? y : x) < 5 && Math.abs(tab ? x : y) > 1) {
        bar = marker.animate([
          {transform: 'translate(' + x + 'px,' + y + 'px)', opacity: .7},
          {transform: 'translate(0,0)', opacity: 1},
        ], {duration: 285, easing: 'cubic-bezier(.21,.81,.21,1.03)'})
      }
    } else flow.cancel()
    content?.cancel()
    const page = root.value?.querySelector<HTMLElement>('main .apl-page')
    // 顶层目的地是并列关系。页内导航单独处理，其余部分仅短暂淡入。
    content = page?.animate([{opacity: .55}, {opacity: 1}], {duration: 185, easing: 'ease-out'})
  })
}
