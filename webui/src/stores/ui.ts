import {defineStore} from 'pinia'
import {ref} from 'vue'

export interface Toast {
    id: number
    text: string
    color: 'success' | 'error' | 'warning' | 'info'
}

/** 全局提示条。接口层出错时也往这里丢，所以不能依赖任何组件先挂载 */
export const useUiStore = defineStore('ui', () => {
    const toasts = ref<Toast[]>([])
    let seq = 0

    function push(text: string, color: Toast['color'] = 'info') {
        const id = ++seq
        if (typeof __PRESET__ !== 'undefined' && __PRESET__ === 'apple') {
            // 连续完成表单步骤时只展示最近一条回执。警告和错误分别保留，重复出现则重置停留时间。
            const receipt = color === 'success' || color === 'info'
            toasts.value = toasts.value.filter(t =>
                !(receipt && (t.color === 'success' || t.color === 'info')) &&
                !(t.color === color && t.text === text))
        }
        toasts.value.push({id, text, color})
        // 避免批量操作遮住整个界面。
        if (toasts.value.length > 3) toasts.value.shift()
        setTimeout(() => dismiss(id), color === 'error' ? 6000 : 3000)
    }

    const dismiss = (id: number) => {
        toasts.value = toasts.value.filter(t => t.id !== id)
    }

    return {
        toasts,
        dismiss,
        success: (t: string) => push(t, 'success'),
        error: (t: string) => push(t, 'error'),
        warn: (t: string) => push(t, 'warning'),
        info: (t: string) => push(t, 'info'),
    }
})
