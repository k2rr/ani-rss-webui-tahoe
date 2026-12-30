<script setup lang="ts">
import {computed, onMounted, ref} from 'vue'
import {useRouter} from 'vue-router'
import * as api from '@shared/api'
import {APP_TAGLINE, ownPlugin} from '@shared/appProfile'
import {resolverRepository} from '@shared/magnetSetup'
import type {About, PluginInfo, UpdateInfo} from '@shared/types'
import {renderMarkdown} from '@shared/markdown'
import {ApiError} from '@shared/http'
import {useConfigStore} from '@/stores/config'
import {useUiStore} from '@/stores/ui'
import {checkPluginRestart, needRestart, pluginsChanged, pluginsRestarted} from '@/composables/pluginChanges'
import {dropServiceWorker} from '@/composables/dropServiceWorker'
import {resetWebuiRoute, runAndWaitForRestart} from '@/composables/serviceRestart'
import PluginDialog from '@/components/settings/PluginDialog.vue'
import AppMark from './AppMark.vue'
import SymbolIcon from './Symbol.vue'
import Reveal from './Reveal.vue'

const profile = __DISTRIBUTION__!
const demo = __DEMO__
const official = profile.channel === 'store'
const ui = useUiStore()
const config = useConfigStore()
const router = useRouter()
const service = ref<About>()
const current = computed(() => service.value?.version || config.config.version || '未知版本')
const plugin = ref<PluginInfo>()
const info = ref<UpdateInfo>()
const notes = computed(() => renderMarkdown(info.value?.markdownBody || ''))
const expanded = ref(false)
const checking = ref(false)
const failed = ref(false)
const marketFailed = ref(false)
const working = ref(false)
const waiting = ref('')
const locked = computed(() => working.value || checking.value)
const updateReady = computed(() => official && plugin.value?.hasUpdate === true && plugin.value?.compatible !== false
    && !!plugin.value?.version && !needRestart.value)
const updateLink = computed(() => {
  try {
    const link = new URL(info.value?.downloadUrl || '')
    if (link.protocol === 'https:' && !link.username && !link.password) return link.href
  } catch { /* 没有可用下载链接 */ }
  return ''
})
const actions = {
  remove: {label: '卸载界面', title: '卸载当前界面？', text: '卸载后需要重启 ANI-RSS，随后恢复自带界面。请先保留当前安装包。'},
  install: {label: '更新界面', title: `更新 ${profile.name}？`, text: '将下载并替换当前界面插件。重启 ANI-RSS 后应用更新。'},
  upgrade: {label: '更新服务', title: '更新 ANI-RSS 服务？', text: '服务会中断并重启。使用 Docker 时，请按容器的升级方式操作。更新前请先备份配置。'},
  restart: {label: '重启服务', title: '重启 ANI-RSS？', text: '服务会短暂中断。恢复后自动重新加载界面，可能需要重新登录。'},
  stop: {label: '停止服务', title: '停止 ANI-RSS？', text: '停止后此页面将不可用。需要从服务器或容器管理界面重新启动。'},
}
type Action = keyof typeof actions
const selected = ref<Action>('restart')
const dialog = ref(false)
const error = ref('')
const confirmation = computed(() => actions[selected.value])
const releaseStatus = computed(() => {
  if (needRestart.value) return '插件已变更，重启服务后生效。'
  if (demo) return '当前使用演示数据，改动不会保存到服务器。'
  if (!official) return '本地验收版。请在插件页上传新版 JAR。'
  if (marketFailed.value) return '暂时无法读取插件市场。请稍后重试。'
  if (!plugin.value) return checking.value ? '正在检查插件…' : '当前插件源中未找到匹配的安装记录。'
  if (plugin.value.compatible === false) return '较新版本需要 ANI-RSS ' + (plugin.value.minVersion || '更高版本')
  return updateReady.value ? '可更新至 ' + plugin.value.version : '当前来源没有可用更新'
})

async function resolvePlugin(refresh: boolean) {
  const catalog = await api.plugins(refresh)
  return catalog.plugins?.find(p => ownPlugin(profile, p))
}
async function check(refresh = false) {
  if (locked.value) return
  checking.value = true
  try {
    const about = api.about().then(data => { service.value = data }).catch(() => {})
    const server = api.checkUpdate().then(data => {
      info.value = data
      failed.value = !data || typeof data.update !== 'boolean'
    }).catch(() => { info.value = undefined; failed.value = true })
    const market = resolvePlugin(refresh).then(p => {
      plugin.value = p
      marketFailed.value = false
    }).catch(() => {
      plugin.value = undefined
      marketFailed.value = true
    })
    await Promise.all([about, server, market, checkPluginRestart()])
  } finally { checking.value = false }
}
function ask(action: Action) {
  if (locked.value) return
  selected.value = action
  error.value = ''
  dialog.value = true
}
async function confirm() {
  if (!dialog.value || locked.value) return
  const action = selected.value
  working.value = true
  error.value = ''
  try {
    if (action === 'install' || action === 'remove') {
      const old = plugin.value
      const fresh = await resolvePlugin(true)
      if (!old || !fresh || old.installedVersion !== fresh.installedVersion || needRestart.value ||
          (action === 'install' && (!updateReady.value || !fresh.hasUpdate || fresh.compatible === false || fresh.version !== old.version))) {
        plugin.value = fresh
        error.value = '安装记录或版本已变更，请取消后重新核对插件。'
        return
      }
      if (action === 'remove') await api.deletePlugin(profile.filename)
      else await api.installPlugin(fresh)
      dialog.value = false
      plugin.value = undefined
      pluginsChanged()
      ui.success(action === 'remove' ? '已卸载插件，请重启服务' : '界面已更新，请重启服务')
      await dropServiceWorker()
    } else if (action === 'stop') {
      await api.shutdown()
      dialog.value = false
      waiting.value = '已提交停止请求，请从服务器端确认状态。'
    } else {
      if (action === 'upgrade' && !info.value?.update) return
      const changed = needRestart.value
      if (changed) await dropServiceWorker()
      await runAndWaitForRestart(action === 'restart' ? api.restart : api.update, {
        shouldWait: res => !res.message?.startsWith('更新失败'),
        onRejected: message => { error.value = message || '服务拒绝了这次操作' },
        onStarted() {
          dialog.value = false
          waiting.value = '正在等待 ANI-RSS 恢复…'
        },
        onTimeout() { waiting.value = '等待超时，请核对服务状态后刷新页面。' },
        onRecovered: changed ? () => { pluginsRestarted(); resetWebuiRoute() } : undefined,
      })
    }
  } catch (e) {
    error.value = e instanceof ApiError ? e.message : '未能确认执行结果，请先核对服务状态。'
  } finally { working.value = false }
}
onMounted(() => void check())
</script>

<template>
  <div class="release-about">
    <section class="about-block">
      <div class="about-line">
        <AppMark :size="48"/>
        <div class="copy">
          <h2>{{ profile.name }}</h2>
          <p class="tagline">{{ APP_TAGLINE }}</p>
          <p v-if="demo">开发预览</p>
          <p v-else>{{ profile.version }} · {{ official ? '正式版' : '验收版' }}</p>
        </div>
        <button type="button" class="about-link" @click="router.push({name: 'settings', params: {tab: 'plugin'}})">
          管理插件 <SymbolIcon name="chevron-right" :size="15"/>
        </button>
      </div>
      <div class="about-line">
        <div class="copy">
          <p>{{ releaseStatus }}</p>
          <p v-if="marketFailed && !official">插件列表读取失败，暂时无法核对卸载目标。</p>
          <a v-if="official" :href="profile.homepage" rel="noopener noreferrer" target="_blank">{{ profile.owner }}/{{ profile.repo }}</a>
        </div>
        <button v-if="updateReady" type="button" class="about-link" :disabled="locked" @click="ask('install')">更新界面</button>
        <button v-else-if="plugin && !needRestart" type="button" class="about-link danger" :disabled="locked" @click="ask('remove')">卸载界面</button>
      </div>
    </section>

    <h3>服务器</h3>
    <section class="about-block">
      <div class="about-line">
        <div class="copy">
          <h2>ANI-RSS <span>{{ current }}</span></h2>
          <p v-if="service?.gitInfo?.shortCommitId">构建 {{ service.gitInfo.shortCommitId }}</p>
          <p role="status">{{ checking ? '正在检查更新…' : failed ? '暂时无法确认最新版本' :
            info?.update ? '可更新至 ' + info.latest : '当前服务已是最新版本' }}</p>
        </div>
        <button type="button" class="about-link" :disabled="locked" @click="check(true)">
          <v-progress-circular aria-hidden="true" v-if="checking" indeterminate width="2" size="15"/>
          {{ failed || marketFailed ? '重试检查' : '检查更新' }}
        </button>
      </div>
      <div v-if="info?.update || updateLink" class="about-line wrap">
        <button v-if="info?.update" type="button" class="about-link" :disabled="locked" @click="ask('upgrade')">
          更新服务到 {{ info.latest }}
        </button>
        <a v-if="updateLink" :href="updateLink" rel="noopener noreferrer" target="_blank">手动下载</a>
        <span v-if="info?.formatSize">{{ info.formatSize }}</span>
      </div>
      <div v-if="notes" class="about-detail">
        <button type="button" class="about-link" :aria-expanded="expanded" @click="expanded = !expanded">
          版本说明 <SymbolIcon :name="expanded ? 'chevron-up' : 'chevron-down'" :size="15"/>
        </button>
        <Reveal :show="expanded"><div class="release-notes" v-html="notes"/></Reveal>
      </div>
      <div class="about-line wrap">
        <button type="button" class="about-link" :disabled="locked" @click="ask('restart')">重启服务</button>
        <button type="button" class="about-link danger" :disabled="locked" @click="ask('stop')">停止服务</button>
      </div>
      <p v-if="waiting" class="waiting" role="status">{{ waiting }}</p>
    </section>

    <h3>了解更多</h3>
    <section class="about-block">
      <div class="about-line wrap">
        <a href="https://docs.wushuo.top" rel="noopener noreferrer" target="_blank">使用文档</a>
        <a href="https://docs.wushuo.top/history" rel="noopener noreferrer" target="_blank">更新历史</a>
        <a href="https://github.com/wushuo894/ani-rss" rel="noopener noreferrer" target="_blank">ANI-RSS 项目</a>
        <a :href="resolverRepository" rel="noopener noreferrer" target="_blank">合集磁力解析仓库</a>
        <a href="https://t.me/ani_rss" rel="noopener noreferrer" target="_blank">社区</a>
        <a v-if="official" :href="`${profile.homepage}/blob/v${profile.version}/THIRD_PARTY.md`"
           rel="noopener noreferrer" target="_blank">开源许可</a>
      </div>
    </section>
    <div class="foot">
      <p>界面和服务分别更新。当前插件需要 ANI-RSS {{ profile.minVersion }} 或更高版本。</p>
      <p v-if="official">播放器使用 FFmpeg 5.1.11 音频解码组件，遵循 LGPL 2.1 或更高版本许可。</p>
    </div>
    <PluginDialog :open="dialog" :title="confirmation.title" :submit="confirmation.label" :busy="working" :error="error"
                  :color="selected === 'remove' || selected === 'stop' ? 'error' : 'primary'"
                  @close="dialog = false" @submit="confirm">
      <p>{{ confirmation.text }}</p>
      <p v-if="selected === 'install' || selected === 'remove'" class="about-target">{{ profile.filename }}</p>
      <p v-if="selected === 'install'" class="about-target">{{ profile.owner }}/{{ profile.repo }} · {{ plugin?.version }}</p>
      <p v-if="selected === 'upgrade'" class="about-target">{{ current }} → {{ info?.latest }}</p>
    </PluginDialog>
  </div>
</template>

<style scoped>
.release-about { font-size: var(--apl-label); color: var(--apl-text); }
.about-block { background: var(--pref-group, var(--apl-grouped)); border-radius: var(--apl-radius); padding-inline: 19px; }
.about-block > * + * { border-top: 1px solid var(--apl-separator); }
.about-line { display: flex; align-items: center; gap: 14px; padding: 17px 0; }
.about-detail, .waiting { padding: 10px 0; }
.wrap { flex-wrap: wrap; gap: 8px 22px; padding-block: 9px; }
.copy { min-width: 0; flex: 1; overflow-wrap: anywhere; }
h2, h3 { line-height: 1.4; margin: 0; font-weight: 600; }
h2 { font-size: 1.0625rem; letter-spacing: -.015em; }
h2 span { color: var(--apl-secondary); font-size: var(--apl-label); font-weight: 450; }
h3 { margin: 24px 0 9px 4px; font-size: var(--apl-body); }
p { margin: 0; }
.copy p, .foot, .wrap span { font-size: var(--apl-caption); color: var(--apl-secondary); line-height: 1.6; }
.copy .tagline { margin-block: 2px; text-wrap: balance; color: var(--apl-text); font-size: var(--apl-label); }
.foot { padding: 9px 5px; }
.about-link, a { display: inline-flex; align-items: center; gap: 4px; text-decoration: none; color: var(--pref-link, var(--apl-accent)); min-height: 36px; font-weight: 500; }
.danger { color: var(--apl-danger); }
.about-link:disabled { opacity: .6; }
.about-target { font: var(--apl-caption)/1.6 var(--apl-mono); margin-top: 12px; color: var(--apl-secondary); overflow-wrap: anywhere; }
.release-notes { line-height: 1.65; padding: 5px 0 9px; overflow-wrap: anywhere; min-width: 0; }
.release-notes :deep(:is(h1,h2,h3,h4,h5,h6)) { font-size: var(--apl-body); margin: 12px 0 6px; }
.release-notes :deep(:is(ul,ol)) { padding-left: 20px; }
.release-notes :deep(:is(pre,table)) { display: block; max-width: 100%; overflow: auto; }
.release-notes :deep(:is(pre,blockquote)) { margin-block: 10px; padding: 10px 14px; border-radius: 9px; background: var(--apl-fill); }
.release-notes :deep(:is(td,th)) { padding: 6px 10px; text-align: left; border-bottom: 1px solid var(--apl-separator); }
@media (max-width: 480px) {
  .about-block { padding-inline: 15px; }
  .about-line { gap: 10px; }
  .about-link, a { min-height: 44px; }
  .about-line:not(.wrap) { flex-wrap: wrap; }
  .copy { flex-basis: 44%; }
}
@media (hover: hover) { .about-link:enabled:hover, a:hover { text-decoration: underline; } }
</style>
