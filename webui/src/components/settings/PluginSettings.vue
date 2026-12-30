<script setup lang="ts">
import {choiceList} from '@/composables/listProps'
import {computed, onMounted, ref} from 'vue'
import * as api from '@shared/api'
import {confirmedMarketItems, pluginHomepage, pluginSourceLabel, unsupportedPluginApi, type MarketPlugin} from '@shared/pluginSources'
import {conflictingPlugin, ownPlugin} from '@shared/appProfile'
import {resolverRepository} from '@shared/magnetSetup'
import {useUiStore} from '@/stores/ui'
import {pickedFile} from '@/composables/pickedFile'
import {dropServiceWorker} from '@/composables/dropServiceWorker'
import {checkPluginRestart, needRestart, pluginsChanged, pluginsRestarted} from '@/composables/pluginChanges'
import {resetWebuiRoute, runAndWaitForRestart} from '@/composables/serviceRestart'
import PluginDialog from './PluginDialog.vue'
import PluginSourceDialog from './PluginSourceDialog.vue'

const ui = useUiStore()
const profile = __DISTRIBUTION__
const heading = ref<HTMLElement>()
const loading = ref(false)
const unsupported = ref(false)
const loadError = ref(false)
const currentAniVersion = ref('')
const sourceTags = ref<string[]>([])
const pluginList = ref<MarketPlugin[]>([])
const keyword = ref<string | null>('')
const activeFilter = ref('all')
const tag = ref<string | null>(null)
const manageSources = ref(false)

const action = ref<'install' | 'delete' | 'updateAll' | 'upload' | 'restart'>('install')
const target = ref<MarketPlugin>()
const dialog = ref(false)
const working = ref(false)
const busy = computed(() => loading.value || working.value)
const actionError = ref('')
const uploadFile = ref<File | File[] | null>(null)

const TYPE_LABELS: Record<string, string> = {
  download: '下载器', webui: 'WebUI', notification: '通知', player: '播放器',
}
function typeLabel(type?: string) {
  return type ? TYPE_LABELS[type.toLowerCase()] || type : ''
}
function isWebUI(item: MarketPlugin) {
  return item.type?.toLowerCase() === 'webui'
}
function nameOf(item: MarketPlugin) {
  return item.name || item.filename || item.id || '未命名插件'
}
function canDownload(item: MarketPlugin) {
  return !conflict(item) && !!(item.owner && item.repo && item.filename && item.version)
}
function conflict(item: MarketPlugin) {
  return conflictingPlugin(profile, item)
}
function installLabel(item: MarketPlugin) {
  return item.hasUpdate ? '更新' : item.installed ? '重装' : '安装'
}

const updates = computed(() => pluginList.value.filter(p => p.installed && p.hasUpdate && !conflict(p)))
const updatable = computed(() => updates.value.filter(p => p.compatible !== false && canDownload(p)))
const filters = computed(() => [
  {label: '全部', value: 'all', count: pluginList.value.length},
  {label: '已安装', value: 'installed', count: pluginList.value.filter(p => p.installed).length},
  {label: '可更新', value: 'updates', count: updates.value.length},
])
const filteredPlugins = computed(() => {
  const q = keyword.value?.trim().toLowerCase()
  return pluginList.value.filter(item => {
    if (activeFilter.value === 'installed' && !item.installed) return false
    if (activeFilter.value === 'updates' && !updates.value.includes(item)) return false
    if (tag.value && !item.tags?.includes(tag.value)) return false
    return !q || [item.name, item.description, item.author, item.id, item.filename, typeLabel(item.type),
      pluginSourceLabel(item), ...(item.tags || [])].some(text => text?.toLowerCase().includes(q))
  })
})
function resetFilters() {
  keyword.value = ''
  tag.value = null
  activeFilter.value = 'all'
}

async function loadPlugins(refresh = false) {
  if (loading.value) return
  loading.value = true
  try {
    const data = await api.plugins(refresh)
    if (!Array.isArray(data?.plugins)) throw new Error('插件列表不完整')
    pluginList.value = data.plugins
    sourceTags.value = Array.isArray(data.tags) ? data.tags : []
    if (tag.value && !sourceTags.value.includes(tag.value)) tag.value = null
    currentAniVersion.value = data.currentAniVersion || ''
    unsupported.value = false
    loadError.value = false
  } catch (e) {
    unsupported.value = unsupportedPluginApi(e)
    loadError.value = !unsupported.value
    // 市场依赖官方源。刷新失败时保留上次的内容，但停用针对旧列表的写操作。
  } finally {
    loading.value = false
  }
}

function sourcesSaved() {
  ui.success('插件源已保存，正在刷新市场')
  void loadPlugins(true)
}

const replaced = computed(() => target.value && isWebUI(target.value)
    ? pluginList.value.find(p => p.installed && isWebUI(p) && p.filename !== target.value!.filename)
    : undefined)
const prompt = computed(() => {
  switch (action.value) {
    case 'delete': return {title: '卸载插件？', submit: '确认卸载', color: 'error'}
    case 'updateAll': return {title: '更新全部插件？', submit: '全部更新', color: 'primary'}
    case 'upload': return {title: '上传本地插件', submit: '上传', color: 'primary'}
    case 'restart': return {title: '重启 ANI-RSS？', submit: '立即重启', color: 'warning'}
    default: {
      if (replaced.value) return {title: '替换 WebUI 插件？', submit: '继续替换', color: 'warning'}
      const verb = target.value ? installLabel(target.value) : '安装'
      return {title: verb + '插件？', submit: '确认' + verb, color: 'primary'}
    }
  }
})

function ask(kind: typeof action.value, item?: MarketPlugin) {
  if (busy.value || dialog.value || manageSources.value) return
  action.value = kind
  target.value = item
  actionError.value = ''
  uploadFile.value = null
  dialog.value = true
}

function afterClose() {
  uploadFile.value = null
  target.value = undefined
  // 卸载后原入口可能消失，或已处于刷新状态。
  if (document.activeElement === document.body) heading.value?.focus({preventScroll: true})
}

async function restart() {
  await dropServiceWorker()
  await runAndWaitForRestart(() => api.restart(), {
    onRecovered: () => { pluginsRestarted(); resetWebuiRoute() },
    onStarted: () => {
      dialog.value = false
      ui.success('已请求重启，等待服务恢复后自动刷新…')
    },
    onTimeout: () => ui.error('等待重启超时，请手动刷新并检查服务状态'),
  })
}

async function performAction() {
  if (busy.value || !dialog.value) return
  let item = target.value
  working.value = true
  actionError.value = ''
  try {
    let success = ''
    let reviewed: MarketPlugin[] = []
    if (item || action.value === 'updateAll') {
      const chosen = item ? [item] : updatable.value
      if (!chosen.length || chosen.some(conflict)) return
      const data = await api.plugins(true)
      const market = data.plugins || []
      const checked = confirmedMarketItems(chosen, market)
      // 即使要装的插件没有变化，也不能替换用户没见过的另一套界面。
      const uiTarget = (p: MarketPlugin) => isWebUI(p) && p.installed
      const current = pluginList.value.filter(uiTarget)
      const changed = action.value !== 'delete' && chosen.some(isWebUI) &&
          (current.length !== market.filter(uiTarget).length || !confirmedMarketItems(current, market))
      if (!checked || changed) {
        actionError.value = '插件来源、版本或安装记录已变更。请取消后刷新插件市场，重新核对。'
        return
      }
      reviewed = checked
      if (item) item = reviewed[0]
    }
    switch (action.value) {
      case 'restart':
        return await restart()
      case 'upload': {
        const file = pickedFile(uploadFile.value)
        if (!file || !/\.jar$/i.test(file.name)) {
          actionError.value = '请选择 .jar 格式的插件文件'
          return
        }
        if (!file.size || file.size > 200 * 1024 * 1024) {
          actionError.value = '插件文件不能为空，且不能超过 200 MB'
          return
        }
        await api.uploadPlugin(file)
        success = '插件已上传'
        break
      }
      case 'updateAll': {
        // 4.1.7 的 updateAll 会在服务器重新选取目标，可能扩大本次确认的范围。
        let count = 0
        for (const row of reviewed) {
          try {
            await api.installPlugin(row)
            count++
            if (count === 1) pluginsChanged()
          } catch {
            actionError.value = '已更新 ' + count + ' 个插件。「' + nameOf(row) + '」的更新结果未确认，后续操作已暂停。请取消并刷新列表。'
            return
          }
        }
        success = '已更新 ' + count + ' 个插件'
        break
      }
      case 'delete':
        if (!item?.filename) return
        await api.deletePlugin(item.filename)
        success = '已卸载「' + nameOf(item) + '」'
        break
      case 'install':
        if (!item || item.compatible === false || !canDownload(item)) return
        await api.installPlugin(item)
        success = '已' + installLabel(item) + '「' + nameOf(item) + '」'
        break
    }
    if (success) {
      if (action.value !== 'updateAll') pluginsChanged()
      ui.success(success + '，重启 ANI-RSS 后生效')
    }
    dialog.value = false
    await loadPlugins()
  } catch {
    actionError.value = '未能确认操作结果。请检查服务状态，刷新后再试。'
  } finally {
    working.value = false
  }
}

onMounted(() => {
  void checkPluginRestart()
  void loadPlugins()
})
</script>

<template>
  <div class="plugin-settings">
    <div v-if="needRestart" class="restart-note" role="status">
      <div>
        <strong>插件变更等待重启</strong>
        <p class="muted">重启 ANI-RSS 后加载新插件或移除已卸载的插件。</p>
      </div>
      <v-btn variant="tonal" color="primary" prepend-icon="mdi-restart" :disabled="busy"
             :loading="working && action === 'restart'" @click="ask('restart')">立即重启</v-btn>
    </div>

    <header class="plugin-header">
      <div>
        <h2 ref="heading" tabindex="-1">插件市场</h2>
        <p v-if="currentAniVersion" class="muted">ANI-RSS v{{ currentAniVersion }}</p>
      </div>
      <div v-if="!unsupported" class="plugin-tools">
        <v-btn variant="tonal" color="primary" prepend-icon="mdi-upload" :disabled="busy"
               @click="ask('upload')">上传插件</v-btn>
        <v-btn variant="tonal" :disabled="busy" @click="manageSources = true">管理插件源</v-btn>
        <v-btn icon="mdi-refresh" title="刷新插件源" aria-label="刷新插件源" variant="text"
               :loading="loading" :disabled="busy" @click="loadPlugins(true)"/>
      </div>
    </header>

    <v-alert v-if="unsupported" icon="mdi-information-outline" type="info" variant="tonal">
      当前服务没有提供插件市场，请检查 ANI-RSS 版本与反向代理。
      <v-btn variant="text" :disabled="busy" @click="loadPlugins()">重试</v-btn>
    </v-alert>

    <template v-else>
      <div v-if="loadError" class="plugin-empty" role="alert">
        <strong>插件市场读取失败</strong>
        <p class="muted">请检查服务与官方源的连接。{{ pluginList.length ? '下方保留上次的列表。' : '' }}</p>
        <v-btn color="primary" variant="text" :disabled="busy" @click="loadPlugins(true)">重新加载</v-btn>
      </div>

      <div v-if="!loadError || pluginList.length" class="plugin-filter">
        <v-text-field v-model="keyword" class="plugin-search" clearable density="compact" hide-details
                      aria-label="搜索插件" placeholder="搜索名称、简介、作者或来源" prepend-inner-icon="mdi-magnify"/>
        <v-select v-if="sourceTags.length" v-model="tag" class="plugin-tags" :items="sourceTags"
                  aria-label="按插件标签筛选" :list-props="choiceList('插件标签')"
                  placeholder="全部标签" clearable density="compact" hide-details/>
        <div class="plugin-status" role="group" aria-label="安装状态">
          <v-btn v-for="filter in filters" :key="filter.value" size="small" :aria-pressed="activeFilter === filter.value"
                 :color="activeFilter === filter.value ? 'primary' : undefined"
                 :variant="activeFilter === filter.value ? 'tonal' : 'text'" @click="activeFilter = filter.value">
            {{ filter.label }} <span>{{ filter.count }}</span>
          </v-btn>
        </div>
        <v-btn v-if="updatable.length && !loadError" variant="text" color="primary"
               :disabled="busy" @click="ask('updateAll')">一键更新全部 ({{ updatable.length }})</v-btn>
      </div>

      <div v-if="loading && !pluginList.length" class="plugin-grid" role="status" aria-label="正在加载插件">
        <v-skeleton-loader v-for="i in 3" :key="i" type="article"/>
      </div>
      <div v-else-if="!filteredPlugins.length && (!loadError || pluginList.length)" class="plugin-empty">
        <strong>{{ pluginList.length ? '没有匹配的插件' : '暂无插件' }}</strong>
        <v-btn v-if="pluginList.length" color="primary" variant="text" @click="resetFilters">清除筛选</v-btn>
      </div>

      <div v-else class="plugin-grid" :aria-busy="loading">
        <v-card v-for="item in filteredPlugins" :key="item.filename || item.id || item.name"
                class="plugin-card" variant="flat">
          <div class="plugin-title">
            <div>
              <h3>{{ nameOf(item) }}</h3>
              <div class="plugin-meta muted">
                <span v-if="item.type">{{ typeLabel(item.type) }}</span>
                <span v-if="item.author">{{ item.author }}</span>
                <span v-if="pluginSourceLabel(item)" :class="{'text-primary': item.thirdParty}">
                  {{ pluginSourceLabel(item) }}
                </span>
              </div>
            </div>
            <v-btn v-if="pluginHomepage(item)" :href="pluginHomepage(item)" icon="mdi-open-in-new"
                   rel="noopener noreferrer" size="small" target="_blank" title="查看插件主页"
                   :aria-label="'查看「' + nameOf(item) + '」主页'" variant="text"/>
          </div>
          <div class="plugin-description">
            <p>{{ item.description || '暂无简介' }}</p>
            <a v-if="profile && ownPlugin(profile, item)" class="resolver-link" :href="resolverRepository"
               target="_blank" rel="noopener noreferrer">合集磁力解析仓库<v-icon icon="mdi-open-in-new" size="14"/></a>
          </div>
          <div class="plugin-meta muted">
            <span v-if="item.hasUpdate" class="version">v{{ item.installedVersion || '?' }} → v{{ item.version }}</span>
            <span v-else-if="item.installed && item.installedVersion">当前 v{{ item.installedVersion }}</span>
            <span v-else-if="item.version">最新 v{{ item.version }}</span>
            <span v-if="item.minVersion" :class="{'text-error': item.compatible === false}">需 ANI-RSS ≥ {{ item.minVersion }}</span>
            <span v-if="item.compatible === false" class="text-error">版本不兼容</span>
          </div>
          <div v-if="item.tags?.length" class="plugin-meta muted">
            <span v-for="label in item.tags" :key="label">#{{ label }}</span>
          </div>
          <p v-if="conflict(item)" class="plugin-warning">与当前界面的安装标识冲突，已停用操作。请核对插件源。</p>
          <div v-else-if="item.installed || canDownload(item)" class="plugin-actions">
            <span v-if="item.installed" class="muted">{{ item.hasUpdate ? '有更新' : '已安装' }}</span>
            <v-spacer/>
            <v-btn v-if="item.installed" color="error" size="small" variant="text"
                   :disabled="busy || loadError || !item.filename" @click="ask('delete', item)">卸载</v-btn>
            <v-btn v-if="canDownload(item)" color="primary" size="small"
                   :disabled="busy || loadError || item.compatible === false"
                   :variant="item.installed && !item.hasUpdate ? 'tonal' : 'flat'"
                   @click="ask('install', item)">{{ installLabel(item) }}</v-btn>
          </div>
        </v-card>
      </div>
    </template>

    <PluginSourceDialog v-model="manageSources" @saved="sourcesSaved"/>

    <PluginDialog :open="dialog" :title="prompt.title" :submit="prompt.submit" :color="prompt.color"
                  :busy="working" :error="actionError" :disabled="action === 'upload' && !pickedFile(uploadFile)"
                  :cancel="action === 'restart' ? '稍后重启' : '取消'"
                  @close="dialog = false" @closed="afterClose" @submit="performAction">
      <div class="plugin-confirm">
        <template v-if="action === 'upload'">
          <v-file-input v-model="uploadFile" accept=".jar" density="comfortable" label="选择插件 .jar 文件"
                        hide-details="auto" prepend-icon="" prepend-inner-icon="mdi-puzzle-outline"
                        show-size :disabled="working" @update:model-value="actionError = ''"/>
          <p class="muted">请选择可信的 JAR 文件，最大 200 MB。上传至 plugins/ 目录后需要重启 ANI-RSS。</p>
          <p class="plugin-warning">同名文件会被覆盖。上传 WebUI 插件会移除其他已安装的 WebUI，请保留旧安装包。</p>
        </template>
        <template v-else-if="action === 'restart'">
          <p>重启时连接会短暂中断，服务恢复后页面将自动刷新。你可能需要重新登录。</p>
          <p class="muted">Windows 的 .exe 版本需要手动重启。</p>
        </template>
        <template v-else-if="action === 'updateAll'">
          <p>将按下方清单逐一更新 {{ updatable.length }} 个插件，包括筛选范围外的项目。更新前会重新核对版本和来源。</p>
          <ul class="plugin-updates">
            <li v-for="item in updatable" :key="item.filename">
              <strong>{{ nameOf(item) }}</strong>
              <p class="muted">v{{ item.installedVersion }} → v{{ item.version }}　{{ pluginSourceLabel(item) }}</p>
            </li>
          </ul>
          <p class="plugin-warning">请确认这些来源可信。中途失败时会暂停，已更新的插件将在重启后生效。</p>
        </template>
        <template v-else-if="target">
          <div>
            <strong>{{ nameOf(target) }}</strong>
            <p class="muted">{{ target.filename }}</p>
          </div>
          <template v-if="action === 'delete'">
            <p>{{ isWebUI(target) ? '卸载并重启 ANI-RSS 后将恢复自带界面。请保留当前界面的安装包。' : '卸载会移除插件文件，重启 ANI-RSS 后生效。' }}</p>
          </template>
          <template v-else>
            <div class="muted">
              <p>{{ pluginSourceLabel(target) || '来源未标明' }} · v{{ target.version }}</p>
              <p>GitHub · {{ target.owner }}/{{ target.repo }}</p>
            </div>
            <p v-if="replaced" class="plugin-warning">将移除已安装的 WebUI「{{ nameOf(replaced) }}」。请保留旧安装包。</p>
            <p v-else-if="target.installed">将覆盖当前版本{{ target.installedVersion ? ' v' + target.installedVersion : '' }}。</p>
            <p>请确认来源可信。插件将在重启 ANI-RSS 后生效。</p>
          </template>
        </template>
      </div>
    </PluginDialog>
  </div>
</template>

<style scoped>
.plugin-settings {
  container-type: inline-size;
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 18px;
  overflow-wrap: anywhere;
}
.plugin-header, .plugin-tools, .plugin-title, .plugin-actions, .plugin-filter, .plugin-status,
.restart-note, .plugin-meta {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}
.plugin-header, .restart-note { justify-content: space-between; gap: 12px; }
.plugin-header h2 { font-size: var(--apl-section, 1.35rem); font-weight: 600; line-height: 1.35; }
.plugin-header p { margin-top: 2px; }
.plugin-title h3 { font-size: 1rem; line-height: 1.4; font-weight: 600; margin-bottom: 4px; }
.muted {
  color: var(--apl-secondary, rgba(var(--v-theme-on-surface), .78));
  font-size: var(--apl-caption, .8125rem);
  font-variant-numeric: tabular-nums;
  line-height: 1.5;
}
.plugin-tools { gap: 6px; }
.plugin-filter { gap: 10px; }
.plugin-search { flex: 1 1 16rem; min-width: 0; }
.plugin-tags { flex: 0 1 12rem; min-width: 0; }
.plugin-status { flex: 1 0 100%; gap: 2px; }
.plugin-status span { margin-left: 5px; font-variant-numeric: tabular-nums; }
.plugin-status:has(+ .v-btn) { flex: 1 1 calc(100% - 12rem); }
.plugin-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 290px), 1fr));
  gap: 14px;
}
.plugin-card, .restart-note, .plugin-empty {
  padding: 16px;
  border: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
}
:global(.apl-pref-pane .plugin-settings :is(.plugin-card, .restart-note, .plugin-empty)) {
  background-color: var(--pref-group);
  color: var(--apl-text);
  border-radius: var(--apl-radius);
  border: 0;
}
.plugin-card { display: flex; flex-direction: column; gap: 10px; min-width: 0; }
.plugin-title { align-items: flex-start; flex-wrap: nowrap; justify-content: space-between; }
.plugin-title > div { min-width: 0; }
.plugin-title .v-btn { margin: -5px -5px 0 0; flex: none; }
.plugin-meta { gap: 2px 10px; }
.plugin-description { flex: 1; font-size: var(--apl-label, .875rem); line-height: 1.55; }
.plugin-description p { margin: 0; }
.resolver-link {
  display: inline-flex; align-items: center; gap: 5px; min-height: 36px;
  font-weight: 500; color: var(--pref-link, var(--apl-accent)); text-decoration: none; border-radius: 6px;
}
.resolver-link:hover { text-decoration: underline; }
.plugin-actions, .plugin-updates li + li {
  border-top: 1px solid var(--apl-separator, rgba(var(--v-border-color), var(--v-border-opacity)));
  padding-top: 10px;
}
.plugin-actions { gap: 4px; }
.plugin-empty { display: grid; gap: 6px; justify-items: center; text-align: center; }
.plugin-confirm, .plugin-updates { display: grid; gap: 12px; grid-template-columns: minmax(0, 1fr); list-style: none; }
.plugin-confirm :deep(.v-field__input) { overflow-wrap: anywhere; }
.plugin-updates { padding: 0; }
.plugin-warning { padding: 12px; border-radius: 10px; background: rgba(var(--v-theme-warning), .11); }
@container (max-width: 480px) {
  .plugin-tags { flex: 1 1 100%; }
  .plugin-tools { width: 100%; }
  .plugin-tools .v-btn:not(.v-btn--icon) { flex: 1; }
  .plugin-status { justify-content: space-between; }
}
@media (pointer: coarse), (max-width: 600px) {
  .plugin-settings .v-btn, .resolver-link { min-height: 44px; }
  .plugin-settings .v-btn--icon { min-width: 44px; }
  .plugin-card { padding-block-end: 10px; }
}
</style>
