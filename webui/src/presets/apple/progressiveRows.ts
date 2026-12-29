import {computed, nextTick, ref, useTemplateRef, watch, type Ref} from 'vue'

/**
 * 只控制已挂到页面上的条目数，不对数据源分页。
 * 保留已展开行、键盘焦点和原生滚动位置。查询、计数、勾选始终基于完整结果。
 */
export function useProgressiveRows(
    length: () => number,
    rowSelector: string,
    root?: Ref<HTMLElement | undefined>,
) {
    const step = 96
    const limit = ref(step)
    const shown = computed(() => length() <= 144 ? length() : Math.min(length(), limit.value))
    const more = useTemplateRef<HTMLButtonElement>('more')

    function reset() {
        limit.value = step
    }
    // 快速连续滚到底时，浏览器可能合并“移出再进入”两次通知。
    // 每批渲染后按新位置重新观察，避免后续自动加载停住。
    watch([more, () => root?.value, shown], ([button, viewport], _, cleanup) => {
        if (!button || typeof IntersectionObserver === 'undefined') return
        const observer = new IntersectionObserver(([entry]) => {
            if (!entry?.isIntersecting || more.value !== button || !button.isConnected ||
                document.activeElement === button || !button.getClientRects().length) return
            limit.value = Math.min(length(), limit.value + step)
        }, {root: viewport ?? null, rootMargin: '0px 0px 720px'})
        observer.observe(button)
        cleanup(() => observer.disconnect())
    }, {flush: 'post'})

    async function showAll() {
        const parent = more.value?.parentElement
        const next = shown.value
        limit.value = length()
        await nextTick()
        const button = parent?.querySelectorAll<HTMLElement>(rowSelector)[next]
        if (button && (document.activeElement === document.body || !document.activeElement))
            button.focus()
    }

    return {shown, reset, showAll}
}
