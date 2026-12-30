<script setup lang="ts">
import {computed, ref, useId, watch} from 'vue'
import {resolverFilename, resolverReleasePage, type ResolverState} from '@shared/magnetSetup'
import Reveal from './Reveal.vue'
import SymbolIcon from './Symbol.vue'

export type GuideState = Exclude<ResolverState, 'ready'> | 'wrongTool' | 'noTool' | 'session'
const props = defineProps<{state: GuideState; downloader: string; locked: boolean}>()
const emit = defineEmits<{recheck: []; chooseFile: []; attempt: []}>()
const open = ref(false)
const steps = useId()
const releases = resolverReleasePage(import.meta.env.VITE_TAHOE_MAGNET_TAG)
const installer = computed(() => props.state === 'missing')
const tool = computed(() => props.state === 'wrongTool' || props.state === 'noTool')
const note = computed(() => ({
  missing: {
    title: '安装「合集磁力解析」',
    detail: (releases ? '' : '解析插件尚未公开发布。') + '磁力链接需要独立插件和内置 qBittorrent 5.2.0 或更高版本。使用种子文件可跳过安装。',
  },
  installed: {
    title: '插件已安装，尚未加载',
    detail: '如果刚刚上传，请重启 ANI-RSS 后刷新页面。若已重启，请检查插件版本和启动日志。刷新会清空当前表单。',
  },
  incompatible: {
    title: '请核对插件版本',
    detail: '已检测到安装包，但插件列表提示版本不兼容。请在插件设置中核对所需的 ANI-RSS 版本。',
  },
  unloaded: {
    title: '解析插件尚未加载',
    detail: '暂时读不到安装记录。请检查插件设置，若刚上传过，请先确认是否已重启 ANI-RSS。',
  },
  unknown: {
    title: '无法确认解析插件状态',
    detail: '请检查服务连接和反向代理。如果已安装并重启，可手动尝试解析。',
  },
  wrongTool: {
    title: '需要内置 qBittorrent',
    detail: '当前下载器为 ' + props.downloader + '。请在下载设置中切换并保存，回到这里重新检查。解析磁力链接需要 5.2.0 或更高版本。',
  },
  noTool: {
    title: '未能读取下载器设置',
    detail: '请检查 ANI-RSS 连接后重试。当前填写的番剧信息会保留。',
  },
  session: {
    title: '登录状态已更改',
    detail: '请刷新页面并重新登录，再选择文件或输入磁力链接。',
  },
}[props.state]))
watch(() => props.state, () => open.value = false)
</script>

<template>
  <div class="guide apl-fade-in">
    <div class="notice">
      <SymbolIcon :name="installer ? 'puzzle' : tool ? 'settings' : state === 'installed' ? 'restart' : 'info'" :size="22"/>
      <div role="status">
        <strong>{{ note.title }}</strong>
        <p>{{ note.detail }}</p>
      </div>
    </div>
    <template v-if="state !== 'session'">
      <div class="buttons">
        <a v-if="installer && releases" class="apl-primary" :href="releases" target="_blank" rel="noopener noreferrer">
          获取解析插件<SymbolIcon name="open" :size="15"/>
        </a>
        <button v-if="installer" type="button" class="instructions" :aria-expanded="open"
                :aria-controls="open ? steps : undefined" @click="open = !open">
          {{ open ? '收起安装说明' : '查看安装说明' }}<SymbolIcon :name="open ? 'chevron-up' : 'chevron-down'" :size="14"/>
        </button>
        <router-link v-else-if="tool" to="/settings/download" target="_blank" rel="noopener noreferrer">
          下载设置<SymbolIcon name="open" :size="15"/>
        </router-link>
        <button v-else-if="state === 'unknown'" type="button" :disabled="locked" @click="emit('attempt')">手动尝试</button>
        <router-link v-else to="/settings/plugin" target="_blank" rel="noopener noreferrer">
          插件设置<SymbolIcon name="open" :size="15"/>
        </router-link>
        <button v-if="!tool" type="button" :disabled="locked" @click="emit('chooseFile')">选择种子文件</button>
        <button type="button" :disabled="locked" @click="emit('recheck')">重新检查</button>
      </div>
      <Reveal :show="installer && open">
        <ol :id="steps">
          <li>{{ releases ? '从发布页下载' : '已有可信安装包时，请核对文件名' }} <code>{{ resolverFilename }}</code>。</li>
          <li>在<router-link to="/settings/plugin" target="_blank" rel="noopener noreferrer">设置 → 插件<SymbolIcon name="open" :size="14"/></router-link>中点「上传插件」，选择这个 JAR。下载器仍选内置 qBittorrent。</li>
          <li>重启 ANI-RSS 并刷新本页，回到「合集下载 → 磁力链接」。刷新前请记下未完成的改动。</li>
        </ol>
      </Reveal>
    </template>
  </div>
</template>

<style scoped>
.guide { min-width: 0; overflow-wrap: anywhere; }
.notice { display: flex; gap: 12px; align-items: flex-start; }
.notice > svg { color: var(--apl-accent); margin-top: 1px; }
strong { font-size: var(--apl-body); line-height: 1.5; font-weight: 600; }
p, ol { color: var(--apl-secondary); font-size: var(--apl-label); line-height: 1.55; }
p { margin: 4px 0 0; text-wrap: pretty; }
.buttons { display: flex; flex-wrap: wrap; align-items: center; gap: 0 18px; margin: 6px 0 -6px 34px; }
button, a { display: inline-flex; gap: 4px; align-items: center; color: var(--apl-accent); min-height: 40px;
  font-weight: 500; font-size: var(--apl-label); text-decoration: none; border-radius: 7px; }
a.apl-primary { color: #fff; padding-inline: 14px; border-radius: 24px; }
ol { margin: 12px 0 0; padding: 12px 14px 12px 34px; background-color: var(--apl-fill); border-radius: 13px; }
li + li { margin-top: 9px; }
li::marker { font-variant-numeric: tabular-nums; }
li a { min-height: 0; margin: 0 4px; }
code { font: .92em/1.5 var(--apl-mono); color: var(--apl-text); user-select: all; }
@media (hover: hover) {
  a:not(.apl-primary):hover, button:enabled:hover { text-decoration: underline; }
}
@media (max-width: 600px), (pointer: coarse) {
  .buttons { margin-left: 0; column-gap: 14px; }
  .buttons > * { min-height: 44px; }
}
</style>
