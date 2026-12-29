import {useUiStore} from '@/stores/ui'

/** 局域网 HTTP 常常没有 Clipboard API。回退控件放进当前弹层，复制后原位恢复焦点。 */
export async function copyPreviewText(text: string | undefined, label: string) {
    const ui = useUiStore()
    if (!text) return ui.error('这一条没有' + label)
    const trigger = document.activeElement
    try {
        await navigator.clipboard.writeText(text)
    } catch {
        // 权限弹窗期间用户可能已经切换窗口或继续输入，不能再把焦点拉回来。
        if (document.activeElement !== trigger || trigger?.closest('[inert], .v-overlay:not(.v-overlay--active)')) return
        const el = document.createElement('textarea')
        el.value = text
        el.readOnly = true
        el.style.cssText = 'position:fixed;inset:0 auto auto 0;opacity:0;pointer-events:none'
        const host = trigger?.closest('[role="dialog"]') ?? document.body
        host.appendChild(el)
        try {
            el.select()
            if (!document.execCommand('copy')) throw Error()
        } catch {
            return ui.error('浏览器未能复制，请选中文字后手动复制')
        } finally {
            el.remove()
            if (trigger instanceof HTMLElement) trigger.focus({preventScroll: true})
        }
    }
    ui.success(label + '已复制')
}
