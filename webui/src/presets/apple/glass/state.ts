import {computed, inject, onScopeDispose, provide, ref, watch, type ComputedRef, type InjectionKey, type Ref} from 'vue'
import {usePrefsStore} from '@/stores/prefs'

interface GlassState {
  spotlight: Ref<string | undefined>
  enabled: ComputedRef<boolean>
  animated: ComputedRef<boolean>
  solid: ComputedRef<boolean>
}

const key: InjectionKey<GlassState> = Symbol('Tahoe material')

// 所有窗口部件共享一组系统偏好。挂在 html 上，传送到 body 的菜单也能同步切换。
export function provideGlass() {
  const prefs = usePrefsStore()
  const root = document.documentElement
  const enabled = computed(() => prefs.liquidGlass === true)
  const motion = ref(false)
  const opaque = ref(false)
  const solid = computed(() => enabled.value && opaque.value)
  const animated = computed(() => enabled.value && !motion.value && !solid.value)
  provide(key, {spotlight: ref(), enabled, solid, animated})

  const clear = () => {
    delete root.dataset.tahoeGlass
    delete root.dataset.tahoeMotion
  }
  watch(enabled, (on, _, cleanup) => {
    if (!on) return clear()
    const less = matchMedia('(prefers-reduced-motion: reduce)')
    const denser = matchMedia('(prefers-reduced-transparency: reduce), (prefers-contrast: more), (forced-colors: active)')
    function update() {
      motion.value = less.matches
      opaque.value = denser.matches
      root.dataset.tahoeGlass = solid.value ? 'solid' : 'on'
      root.dataset.tahoeMotion = animated.value ? 'full' : 'reduced'
    }
    update()
    less.addEventListener('change', update)
    denser.addEventListener('change', update)
    cleanup(() => {
      less.removeEventListener('change', update)
      denser.removeEventListener('change', update)
    })
  }, {immediate: true, flush: 'sync'})
  onScopeDispose(clear)
}

export function useGlass() {
  return inject(key)!
}
