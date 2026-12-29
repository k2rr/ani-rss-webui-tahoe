import {shallowReactive, type VNode} from 'vue'

// VSelect、VCombobox 在内部创建 VMenu，无法在列表外插入兄弟节点。
// 只登记这些浮层和共用对话框的操作列表。内置了材质的菜单自行管理。
export const menuPanels = shallowReactive(new Map<HTMLElement, number>())
let serial = 0
export const menuContent = {
  class: 'lg-options',
  onVnodeMounted({el}: VNode) {
    if (!(el instanceof HTMLElement) || el.matches('.lg-popover, .apl-account-surface')) return
    if (el.matches('.v-select__content, .v-combobox__content') || el.querySelector(':scope > .v-list')) {
      menuPanels.set(el, ++serial)
    }
  },
  onVnodeBeforeUnmount({el}: VNode) {
    if (el instanceof HTMLElement) menuPanels.delete(el)
  },
}
