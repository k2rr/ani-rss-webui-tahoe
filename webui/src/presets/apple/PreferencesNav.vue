<script setup lang="ts">
import {computed, ref} from 'vue'
import {pluginFields} from '@shared/pluginFields'
import {pluginTarget} from '@/components/settings/preferenceRules'
import type {SectionDef} from '@/components/settings/schema'
import {useConfigStore} from '@/stores/config'
import AppleSymbol from './Symbol.vue'

type Entry = {value: string; label: string; target?: string; detail?: string}
const props = defineProps<{
  tabs: Entry[]
  tab: string
  dirty: string[]
  sections: Record<string, SectionDef[]>
  headings: Record<string, string>
  compact: boolean
}>()
const emit = defineEmits<{navigate: [tab: string, target?: string]}>()

const icons: Record<string, {icon: string; color: string; filled?: boolean}> = {
  download: {icon: 'downloads', color: '#007aff'},
  basic: {icon: 'settings', color: '#787880', filled: true},
  exclude: {icon: 'funnel', color: '#ff9500', filled: true},
  proxy: {icon: 'globe', color: '#30b0c7'},
  login: {icon: 'lock', color: '#5856d6', filled: true},
  notification: {icon: 'bell', color: '#ff3b30', filled: true},
  plugin: {icon: 'puzzle', color: '#34b759', filled: true},
  afdian: {icon: 'heart', color: '#ff2d55', filled: true},
  about: {icon: 'info', color: '#8e8e93'},
}

// 只索引标签和键名。字段值、密钥、地址等均不参与匹配。
const keywords: Record<string, string> = {
  账号: '通行密钥 Passkey 账户',
  通知: '渠道 消息 模版 模板 邮件 Telegram Webhook',
  插件: '插件源 商店 市场 上传 安装',
  关于: '更新 重启 版本',
  自动备份: '导入 导出 缓存',
  Bangumi: 'OAuth 授权 BGM',
  下载工具: '下载器 插件参数 连接测试',
  全局排除: '关键词 正则',
}
const extras: Record<string, [string, string, string?][]> = {
  页面设置: [
    ['mode', '外观', '明暗 模式 浅色 深色 跟随系统'],
    ['liquidGlass', '动态玻璃', 'Liquid Glass liquid-glass 液态玻璃 折射 透明度 动效 高光'],
    ['theme', '主题', '皮肤 壁纸 模糊 白纱'],
    ['accent', '主题色', '强调色'],
    ['showScore', '显示评分'], ['showWeek', '按星期分组'], ['showLastDownloadTime', '显示更新时间'],
    ['startupPage', '启动页'], ['coverClickAction', '点击封面'], ['loadCustomAssets', '加载自定义 CSS 和 JS'],
  ],
  其他: [['integration', '对外地址', '日历 ICS Emby Webhook']],
  账号: [['username', '用户名'], ['password', '新密码']],
}

const store = useConfigStore()
const query = ref('')
const search = ref<HTMLInputElement>()
const nav = ref<HTMLElement>()
const term = computed(() => query.value.trim().toLowerCase())
const pending = computed(() => store.loading || props.sections.download[0].unavailable?.pending)
const groups = computed<Entry[][]>(() => {
  if (!term.value) return [props.tabs.slice(0, 3), props.tabs.slice(3, 7), props.tabs.slice(7)]
  const matches = (...text: (string | undefined)[]) => text.some(t => t?.toLowerCase().includes(term.value))
  const results: Entry[] = []
  for (const {value, label} of props.tabs) {
    if (matches(label, keywords[label])) results.push({value, label})
    for (const s of props.sections[value] || []) {
      const title = props.headings[s.title] || s.title
      if (title !== label && matches(title, s.title, keywords[s.title])) {
        results.push({value, label: title, target: s.title, detail: label})
      }
      const detail = title === label ? label : label + ' › ' + title
      const add = (target: string, name: string, disabled = false) => {
        results.push({value, label: name, target, detail: detail + (disabled ? ' · 未启用' : '')})
      }
      if (s.title !== '账号' || store.config.login) {
        for (const [target, name, alias] of extras[s.title] || []) {
          if (matches(target, name, alias)) add(target, name)
        }
      }
      for (const f of s.fields) {
        if (!matches(f.label, f.key) || (f.when && !f.when(store.config))) continue
        add(f.key, f.label, f.disabledWhen?.(store.config))
      }
      const plugin = s.plugins?.find(p => p.id === store.config.downloadToolType)
      for (const f of pluginFields(plugin)) {
        if (matches(f.label, f.key, plugin?.name)) add(pluginTarget(f), f.label)
      }
    }
  }
  return results.length ? [results] : []
})

let previous: HTMLElement | undefined

function select(event: MouseEvent, item: Entry) {
  if (event.metaKey || event.altKey || event.ctrlKey || event.shiftKey || event.button !== 0) return
  event.preventDefault()
  previous = event.currentTarget as HTMLElement
  if (!props.compact) query.value = ''
  emit('navigate', item.value, item.target)
}

function restore() {
  const target = previous?.isConnected ? previous : nav.value?.querySelector<HTMLElement>('.apl-pref-link')
  target?.focus({preventScroll: true})
  target?.scrollIntoView({block: 'nearest'})
}

function clearSearch() {
  query.value = ''
  search.value?.focus()
}

defineExpose({restore})
</script>

<template>
  <nav ref="nav" aria-label="设置分类" class="apl-pref-nav">
    <div class="apl-pref-search">
      <AppleSymbol name="search" size="18"/>
      <input ref="search" v-model="query" type="search" autocomplete="off" placeholder="搜索设置" aria-label="搜索设置"
             @keydown.esc.stop.prevent="clearSearch"
             @keydown.down.prevent="nav?.querySelector<HTMLElement>('.apl-pref-link')?.focus()"/>
      <button v-if="query" type="button" aria-label="清空设置搜索" @click="clearSearch">
        <AppleSymbol name="close-circle" filled size="18"/>
      </button>
    </div>
    <div v-if="term" class="apl-pref-count" role="status">
      <template v-if="pending">正在读取设置…</template>
      <template v-else-if="!store.loaded">未能读取全部设置</template>
      <template v-else-if="groups.length">{{ groups[0].length }} 个结果</template>
      <template v-else>没有匹配的设置</template>
    </div>
    <div v-for="(group, index) in groups" :key="index" class="apl-pref-links">
      <router-link v-for="item in group" :key="item.value + (item.target || '')"
                   v-slot="{href}" custom :to="{name: 'settings', params: {tab: item.value}}">
        <a :href="href" class="apl-pref-link" :class="{'is-current': !compact && !term && tab === item.value}"
           :aria-current="!compact && !term && tab === item.value ? 'page' : undefined"
           @click="select($event, item)">
          <span class="apl-pref-icon" :style="{'--tile-color': icons[item.value].color}">
            <AppleSymbol :name="icons[item.value].icon" :filled="icons[item.value].filled" :size="compact ? 21 : 17"/>
          </span>
          <span class="apl-pref-name">
            {{ item.label }}
            <small v-if="item.detail">{{ item.detail }}</small>
          </span>
          <span v-if="!term && dirty.includes(item.value)" class="apl-pref-dirty" role="img" aria-label="有未保存的改动"/>
          <AppleSymbol v-if="compact" name="chevron-right" size="16"/>
        </a>
      </router-link>
    </div>
  </nav>
</template>
