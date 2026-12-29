import {onScopeDispose} from 'vue'

const modal = '.v-dialog.v-overlay--active:not([inert])'
const menu = '.v-menu.v-overlay--active:not([inert])'
const focusable = 'a[href],input,textarea,select,button,[tabindex],[contenteditable="true"]'

function topPanel() {
  // 复用的弹层在 DOM 中的顺序与当前打开顺序不一定一致。
  let panel: HTMLElement | undefined
  let depth = -1
  for (const layer of document.querySelectorAll<HTMLElement>(modal + ', ' + menu)) {
    const order = Number(getComputedStyle(layer).zIndex) || 0
    if (order < depth || layer.closest('[inert]')) continue
    depth = order
    panel = layer.matches(menu) ? undefined : layer.querySelector<HTMLElement>('.v-overlay__content') ?? undefined
  }
  return panel
}

function available(el?: HTMLElement): el is HTMLElement {
  return !!el && el.isConnected && el.tabIndex >= 0 && !el.matches(':disabled') &&
    !el.closest('[inert], [hidden], [aria-hidden="true"]') &&
    el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden'
}

/** 单选组只占一个 Tab 停靠位，组内继续交给浏览器处理方向键。 */
function tabOrder(panel: HTMLElement) {
  const entries = Array.from(panel.querySelectorAll<HTMLElement>(focusable)).filter(available)
  const radios = new Map<string, HTMLInputElement>()
  for (const el of entries) {
    if (el instanceof HTMLInputElement && el.type === 'radio' && el.name &&
        (el.checked || !radios.has(el.name))) radios.set(el.name, el)
  }
  return entries.filter(el => !(el instanceof HTMLInputElement && el.type === 'radio' && el.name) ||
    radios.get(el.name) === el)
}

/** 管理最上层对话框。菜单展开时由菜单接管按键。 */
export function useDialogFocus() {
  const previous = new WeakMap<HTMLElement, HTMLElement>()
  let frame = 0
  function remember(event: FocusEvent) {
    const el = event.target
    if (!(el instanceof HTMLElement)) return
    const panel = el.closest<HTMLElement>('.v-dialog .v-overlay__content')
    if (panel && panel !== el) previous.set(panel, el)
  }
  function lost(event: FocusEvent) {
    if (event.relatedTarget || !(event.target instanceof Element) || !event.target.closest('.v-overlay')) return
    cancelAnimationFrame(frame)
    frame = requestAnimationFrame(() => {
      if (document.activeElement !== document.body || !document.hasFocus()) return
      const panel = topPanel()
      if (!panel) return
      const last = previous.get(panel)
      // 触摸设备不应在收起选择器或键盘后重新弹出软键盘。
      const restore = available(last) && panel.contains(last) &&
        (!last.matches('input,textarea,[contenteditable]') || last.matches('input[readonly],input[type=checkbox]'))
      const target = restore ? last : panel
      target.focus({preventScroll: true})
    })
  }
  function tab(event: KeyboardEvent) {
    if (event.key !== 'Tab' || event.defaultPrevented || event.isComposing || event.altKey || event.ctrlKey || event.metaKey) return
    const panel = topPanel()
    if (!panel) return
    const active = document.activeElement
    // WebKit 的原生 Tab 顺序可能跳过所有按钮，单纯判断首尾会落到背景中的选择器。
    const items = tabOrder(panel)
    const index = active instanceof HTMLElement ? items.indexOf(active) : -1
    event.preventDefault()
    event.stopPropagation()
    const target = (event.shiftKey ? items[index - 1] ?? items.at(-1) : items[index + 1] ?? items[0]) ?? panel
    target.focus()
  }
  document.addEventListener('focusin', remember)
  document.addEventListener('focusout', lost)
  document.addEventListener('keydown', tab, true)
  onScopeDispose(() => {
    cancelAnimationFrame(frame)
    document.removeEventListener('focusin', remember)
    document.removeEventListener('focusout', lost)
    document.removeEventListener('keydown', tab, true)
  })
}
