import {computed, ref} from 'vue'
import {probePing} from './serviceRestart'

// 同一浏览器标签页中可切换设置、返回或重新加载。不同反向代理子路径分别记忆。
const key = 'ani-rss:pending-plugins:' + location.pathname
const pending = ref('')
try { pending.value = sessionStorage.getItem(key) || '' } catch { /* 隐私模式仍保留内存状态 */ }
export const needRestart = computed(() => !!pending.value)

function remember(value: string) {
    pending.value = value
    try {
        if (value) sessionStorage.setItem(key, value)
        else sessionStorage.removeItem(key)
    } catch { /* 存储禁用 */ }
}

export async function checkPluginRestart() {
    const before = pending.value
    if (!before) return
    const {ok, instanceId} = await probePing()
    if (!ok || !instanceId || before !== pending.value) return
    if (before === '?') remember(instanceId)
    else if (instanceId !== before) remember('')
}

export function pluginsChanged() {
    remember('?')
    void checkPluginRestart()
}

export function pluginsRestarted() {
    remember('')
}
