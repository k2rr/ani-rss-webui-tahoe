import {nextTick, watch} from 'vue'

/**
 * 从弹层回到原先的入口。弹层由 modelValue 打开，Vuetify 没有 activator 可以自动还原。
 * 不抢新弹层或用户已移走的焦点。复用浏览器的滚动位置，避免长列表返回时跳动。
 */
export function useReturnFocus(isOpen: () => boolean) {
  let from: HTMLElement | undefined
  let change = 0
  watch(isOpen, (open) => {
    const request = ++change
    if (open) {
      const el = document.activeElement
      from = el instanceof HTMLElement && el !== document.body ? el : undefined
    } else {
      const target = from
      from = undefined
      if (!target) return
      const deadline = performance.now() + 320
      function restore() {
        if (change !== request || !target?.isConnected || isOpen() || document.hidden) return
        const current = document.activeElement
        const panel = target.closest('.v-dialog.v-overlay--active .v-overlay__content')
        if (current === target || current !== document.body && current !== panel &&
            !current?.closest('.v-overlay:not(.v-overlay--active)')) return
        if (!target.closest('[inert]') && !target.matches(':disabled') &&
            getComputedStyle(target).visibility === 'visible') {
          target.focus({preventScroll: true})
        }
        // WebKit 可能比 Vue 晚几帧解除父面板的不可交互状态，尤其是在减弱动效时。
        // 仅在返回原父面板时重试。切换步骤或用户主动移动焦点均结束重试。
        if (panel && document.activeElement !== target && performance.now() < deadline) {
          requestAnimationFrame(restore)
        }
      }
      void nextTick(restore)
    }
  }, {immediate: true})
}
