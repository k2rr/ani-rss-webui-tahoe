import {ApiError} from '@shared/http'
import type {Ani} from '@shared/types'
import type {AniScreen} from '@/composables/useAniScreen'
import {useUiStore} from '@/stores/ui'
import type {MenuAction} from './LibraryMenu.vue'

// 业务错误已经由 HTTP 层提示。网络中断、反代返回 HTML 时也要给出可操作的反馈。
export async function libraryRequest(request: () => Promise<unknown>) {
  const ui = useUiStore()
  try {
    await request()
  } catch (error) {
    if (error instanceof ApiError && (error.code === 403 || ui.toasts.some(t => t.text === error.message))) return
    ui.error('未能确认操作结果，请检查连接并重新读取订阅列表。')
  }
}

export function reloadAction(ani: AniScreen['ani']): MenuAction {
  return {
    title: '重新读取订阅列表', icon: 'refresh', disabled: ani.loading,
    run: () => { if (!ani.loading) void ani.reload().catch(() => {}) },
  }
}

export function rssAction(ani: AniScreen['ani'], item?: Ani): MenuAction {
  const enabled = item ? item.enable : ani.enabledCount
  return {
    title: item ? '检查这条 RSS' : '检查全部 RSS',
    icon: 'sync',
    detail: ani.rssBusy ? '正在检查订阅' : !enabled ? (item ? '需先启用订阅' : '暂无启用的订阅')
      : '按已保存的规则下载新资源',
    disabled: !enabled || ani.rssBusy || ani.loading,
    run: () => {
      if (!enabled || ani.rssBusy || ani.loading) return
      void libraryRequest(() => item ? ani.refreshOne(item) : ani.refreshAll())
    },
  }
}
