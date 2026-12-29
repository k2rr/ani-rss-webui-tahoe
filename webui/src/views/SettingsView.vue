<script setup lang="ts">
/* 演示构建才有那枚左下角徽标 */
const isDemo = __DEMO__
import {computed, defineAsyncComponent, nextTick, onDeactivated, onMounted, ref, watch} from 'vue'
import {useRoute, useRouter} from 'vue-router'
import * as api from '@shared/api'
import {loadedPlugins} from '@shared/pluginFields'
import type {Config, PluginInfo} from '@shared/types'
import {useReturnFocus} from '@/composables/useReturnFocus'
import {
  basicSections, changedCategories, connectionIssue, fieldIssue, firstIssue, proxyMatches, sameDownloader,
  sameProxy, saveWarnings, trackerIssue, type Issue,
} from '@/components/settings/preferenceRules'
import BangumiAccount from '@/components/settings/BangumiAccount.vue'
import {useConfigStore} from '@/stores/config'
import {useUiStore} from '@/stores/ui'
import {BACKUP_SECTION, BASIC_SECTIONS, buildDownloadSections, EXCLUDE_SECTION, LOGIN_SECTIONS, PROXY_SECTION} from '@/components/settings/schema'
import SettingSection from '@/components/settings/SettingSection.vue'
import PageSettings from '@/components/settings/PageSettings.vue'
import NotificationSettings from '@/components/settings/NotificationSettings.vue'
import PluginSettings from '@/components/settings/PluginSettings.vue'
import BackupSettings from '@/components/settings/BackupSettings.vue'
import PasskeySettings from '@/components/settings/PasskeySettings.vue'
import IntegrationUrls from '@/components/settings/IntegrationUrls.vue'
import AboutSettings from '@/components/settings/AboutSettings.vue'
import AfdianSettings from '@/components/settings/AfdianSettings.vue'

// 只在 Apple 构建中引入双栏设置页。配置、测试操作和已有书签仍由这一页统一处理。
const PreferencesView = __PRESET__ === 'apple'
    ? defineAsyncComponent(() => import('@/presets/apple/PreferencesView.vue'))
    : null

const store = useConfigStore()
const ui = useUiStore()
const route = useRoute()
const router = useRouter()

const TABS = [
  {value: 'download', label: '下载设置'},
  {value: 'basic', label: '基本设置'},
  {value: 'exclude', label: '全局排除'},
  {value: 'proxy', label: '代理'},
  // 上游 3.2.36（046975d）改叫「安全」。value 不动：地址 #/settings/login 可能已经被人存成书签
  {value: 'login', label: '安全'},
  {value: 'notification', label: '通知'},
  {value: 'plugin', label: '插件'},
  {value: 'afdian', label: '捐赠'},
  {value: 'about', label: '关于'},
]

// 标签页写进路由，刷新和分享链接都能停在同一页
const tab = computed({
  get: () => (TABS.some(t => t.value === route.params.tab) ? String(route.params.tab) : 'download'),
  set: v => void router.replace({name: 'settings', params: {tab: v}}),
})

const config = computed(() => store.config)
const testing = ref('')
const registeredTools = ref<string[]>([])
const toolPlugins = ref<PluginInfo[]>([])
const loadingTools = ref(false)
const failedTools = ref(false)
const downloadSections = computed(() => buildDownloadSections(registeredTools.value, toolPlugins.value, {
  pending: loadingTools.value, failed: failedTools.value, current: config.value.downloadToolType, retry: loadTools,
}))
const bodyEl = ref<HTMLElement>()
const preferences = ref<{showTarget: (tab: string, target?: string) => void}>()
const openBasic = ref<number>()
const openDownload = ref([0, 1, 2])
const dirty = computed(() => changedCategories(config.value, store.savedConfig))
const dirtyNames = computed(() => TABS.filter(t => dirty.value.includes(t.value)).map(t => t.label).join('、'))
const busy = computed(() => store.saving || store.loading || !!testing.value || !store.loaded)
const confirmation = ref({title: '', action: '', notes: [] as string[], danger: false})
const confirming = ref(false)
let accept: (() => Promise<void>) | undefined
useReturnFocus(() => confirming.value)

watch(tab, () => {
  if (bodyEl.value) bodyEl.value.scrollTop = 0
})
watch(config, () => { confirming.value = false })
watch(confirming, open => { if (!open) accept = undefined })
onDeactivated(() => { confirming.value = false })

onMounted(() => {
  void store.load().catch(() => { /* 读取失败由页面提供重试 */ })
  void loadTools()
})

async function loadTools() {
  if (loadingTools.value) return
  loadingTools.value = true
  try {
    const [names, plugins] = await Promise.allSettled([api.downloadTools(), api.downloadPlugins()])
    registeredTools.value = names.status === 'fulfilled' && Array.isArray(names.value) ? names.value : []
    failedTools.value = names.status === 'rejected' || !Array.isArray(names.value)
    toolPlugins.value = plugins.status === 'fulfilled' ? loadedPlugins(plugins.value) : []
  } finally {
    loadingTools.value = false
  }
}

async function locate(issue: Issue) {
  ui.error(issue.message)
  if (preferences.value) return preferences.value.showTarget(issue.tab, issue.target)
  await router.replace({name: 'settings', params: {tab: issue.tab}})
  if (issue.tab === 'basic') openBasic.value = basicSections.findIndex(s => s.title === issue.section)
  if (issue.tab === 'download') openDownload.value = [downloadSections.value.findIndex(s => s.title === issue.section)]
  await nextTick()
  requestAnimationFrame(() => {
    const row = bodyEl.value?.querySelector<HTMLElement>('[data-pref-target="' + CSS.escape(issue.target) + '"]')
    row?.scrollIntoView({block: 'center'})
    row?.querySelector<HTMLElement>('input:not(:disabled),textarea:not(:disabled)')?.focus({preventScroll: true})
  })
}

function ask(title: string, action: string, notes: string[], run: () => Promise<void>, danger = false) {
  if (busy.value || confirming.value) return
  const draft = config.value
  const before = JSON.stringify(draft)
  confirmation.value = {title, action, notes, danger}
  accept = async () => {
    if (draft !== config.value || before !== JSON.stringify(draft)) {
      return ui.warn('设置已发生变化，请重新核对后再操作')
    }
    await run()
  }
  confirming.value = true
}

async function proceed() {
  if (!confirming.value || busy.value) return
  const run = accept
  confirming.value = false
  await run?.()
}

async function reload() {
  if (store.loading || store.saving || testing.value) return
  try {
    await store.load(true)
  } catch {
    if (store.loaded) ui.warn('重新读取失败，已保留当前草稿')
  }
}

function discard() {
  if (!dirty.value.length) return reload()
  ask('放弃所有未保存的改动？', '全部放弃', [
    '将重新读取服务器设置，放弃「' + dirtyNames.value + '」的草稿。',
    '此浏览器的外观与显示偏好不受影响。',
  ], reload, true)
}

async function requestSave() {
  if (busy.value || confirming.value || !store.savedConfig) return
  const issue = firstIssue(config.value, store.savedConfig, downloadSections.value)
  if (issue) return locate(issue)
  if (!dirty.value.length) return ui.info('没有需要保存的服务器改动')
  const warnings = saveWarnings(config.value, store.savedConfig)
  const write = async () => {
    if (busy.value || !store.savedConfig) return
    const current = firstIssue(config.value, store.savedConfig, downloadSections.value)
    if (current) return locate(current)
    try {
      await store.save()
    } catch {
      if (store.loaded) ui.warn('未能确认保存结果，草稿已保留。请核对服务器设置。')
    }
  }
  if (warnings.length || dirty.value.some(id => id !== tab.value)) {
    return ask('保存全部设置？', '保存全部', ['本次将同时保存「' + dirtyNames.value + '」的改动。', ...warnings], write)
  }
  await write()
}

function snapshot(): Config {
  return JSON.parse(JSON.stringify(config.value))
}

function stillCurrent(draft: Config) {
  return store.loaded && !store.loading && !store.saving && JSON.stringify(draft) === JSON.stringify(config.value)
}

async function testDownloadTool() {
  if (busy.value) return
  const draft = snapshot()
  const issue = connectionIssue(draft, downloadSections.value[0])
  if (issue) return locate(issue)
  testing.value = 'download'
  try {
    if (!await store.canContactDownloader() || !stillCurrent(draft)) return
    const tool = draft.downloadToolType
    if (tool === 'qBittorrent' && draft.downloadToolHost !== store.savedConfig?.downloadToolHost &&
        draft.downloadToolPassword === store.savedConfig?.downloadToolPassword) {
      return ui.warn('下载器地址已改变，测试前请先保存新地址，或更换对应的 API Key。')
    }
    // Transmission 先用草稿访问首页，随后用服务端已保存的连接访问 RPC。
    if (tool === 'Transmission' && (!sameDownloader(draft, store.savedConfig) || !sameDownloader(draft, await api.getConfig()))) {
      return ui.warn('Transmission 的 RPC 会使用已保存的连接。请先保存并重新读取，再测试。')
    }
    if (!stillCurrent(draft)) return
    await api.downloadLoginTest(draft)
    if (stillCurrent(draft)) ui.success(tool === 'Transmission'
      ? 'Transmission 首页响应正常，任务列表仍需在下载页核对' : tool + ' 连接测试通过')
  } catch { /* 接口层显示具体错误 */ }
  finally { testing.value = '' }
}

async function testProxy() {
  if (busy.value) return
  const draft = snapshot()
  for (const field of PROXY_SECTION.fields) {
    const message = fieldIssue(field, draft)
    if (message) return locate({tab: 'proxy', section: PROXY_SECTION.title, target: field.key, message: field.label + ' · ' + message})
  }
  testing.value = 'proxy'
  try {
    if (!sameProxy(draft, store.savedConfig) || !sameProxy(draft, await api.getConfig())) {
      return ui.warn('代理目标或身份信息与服务器不一致。请先保存并重新读取，再测试。')
    }
    if (!stillCurrent(draft)) return
    const result = await api.testProxy('https://api.bgm.tv', draft)
    if (!stillCurrent(draft)) return
    const method = proxyMatches(draft, 'api.bgm.tv') ? '命中代理规则' : '按当前规则直连'
    const elapsed = result?.time == null ? '' : '，耗时 ' + result.time + ' ms'
    const status = result?.status
    const summary = method + '，api.bgm.tv ' + (status ? '返回 HTTP ' + status : '未响应') + elapsed
    if (!status || status < 200 || status >= 300) ui.warn(summary)
    else ui.success(summary)
  } catch { /* 接口层显示具体错误 */ }
  finally { testing.value = '' }
}

function updateTrackers() {
  if (busy.value) return
  const draft = snapshot()
  if (draft.downloadToolType === 'Transmission') return ui.warn('当前版本的 Transmission 不支持更新 Trackers')
  const error = trackerIssue(draft)
  if (error) return locate({tab: 'basic', section: 'Trackers', target: 'trackersUpdateUrls', message: error})
  const issue = connectionIssue(draft, downloadSections.value[0])
  if (issue) return locate(issue)
  if (!sameDownloader(draft, store.savedConfig)) return ui.warn('请先保存下载器连接信息，重新读取后再更新')
  const count = new Set(draft.trackersUpdateUrls!.split('\n').filter(line => line.trim())).size
  ask('立即更新 Trackers？', '立即更新', [
    '将读取当前填写的 ' + count + ' 个地址，直接修改 ' + draft.downloadToolType + ' 的 Tracker 设置。',
    '此操作立即生效，不会保存其他设置。请只使用可信来源。',
  ], async () => {
    testing.value = 'trackers'
    try {
      if (!await store.canContactDownloader() || !stillCurrent(draft)) return
      const current = await api.getConfig()
      if (!stillCurrent(draft) || !sameDownloader(draft, current)) {
        return ui.warn('下载器连接已改变，请重新读取后再试')
      }
      await api.trackersUpdate(draft)
      ui.success('已提交 Trackers 更新，请在下载器中核对结果')
    } catch { /* 接口层显示具体错误 */ }
    finally { testing.value = '' }
  })
}

async function testIpWhitelist() {
  if (busy.value) return
  testing.value = 'ip'
  try {
    await api.testIpWhitelist()
    ui.success('按服务器已保存的规则，当前 IP 可免登录访问')
  } catch { /* 接口层显示具体错误 */ }
  finally { testing.value = '' }
}
</script>

<template>
  <PreferencesView
      v-if="PreferencesView" ref="preferences" :dirty="dirty"
      @save="requestSave" @discard="discard" @reload="reload"
      :tabs="TABS" :tab="tab" :download-sections="downloadSections" :testing="testing"
      @test-download="testDownloadTool" @test-proxy="testProxy"
      @update-trackers="updateTrackers" @test-ip="testIpWhitelist"
  />
  <div v-else class="settings-page">
    <v-tabs v-model="tab" density="comfortable" show-arrows>
      <v-tab v-for="t in TABS" :key="t.value" :value="t.value">{{ t.label }}</v-tab>
    </v-tabs>
    <v-divider/>

    <v-progress-linear v-if="store.loading" indeterminate/>

    <div v-if="!store.loaded && !(store.saving && store.savedConfig) && !['plugin', 'about'].includes(tab)" class="settings-body pa-4">
      <p v-if="store.loading" role="status">正在读取设置…</p>
      <v-btn v-else @click="reload">重新读取设置</v-btn>
    </div>
    <div v-else ref="bodyEl" class="pa-4 settings-body" :inert="store.saving || store.loading">
      <v-tabs-window v-model="tab">
        <!-- ══ 下载设置 ══ -->
        <v-tabs-window-item value="download" :transition="false" :reverse-transition="false">
          <v-expansion-panels v-model="openDownload" multiple variant="accordion">
            <v-expansion-panel v-for="s in downloadSections" :key="s.title" :title="s.title">
              <template #text>
                <SettingSection :config="config" :section="s">
                  <v-btn v-if="s.title === '下载工具'" :disabled="!!s.unavailable || busy" :loading="testing === 'download'" class="mt-2"
                         prepend-icon="mdi-lan-connect" variant="tonal" @click="testDownloadTool">
                    测试连接
                  </v-btn>
                </SettingSection>
              </template>
            </v-expansion-panel>
          </v-expansion-panels>
        </v-tabs-window-item>

        <!-- ══ 基本设置 ══ -->
        <v-tabs-window-item value="basic" :transition="false" :reverse-transition="false">
          <v-expansion-panels v-model="openBasic" variant="accordion">
            <!-- 页面设置里有一半是浏览器本地偏好，单独做一个组件 -->
            <v-expansion-panel title="页面设置">
              <template #text>
                <PageSettings :config="config"/>
              </template>
            </v-expansion-panel>

            <v-expansion-panel v-for="s in BASIC_SECTIONS.slice(1)" :key="s.title" :title="s.title">
              <template #text>
                <SettingSection :config="config" :section="s">
                  <v-btn v-if="s.title === 'Trackers'" :disabled="busy || config.downloadToolType === 'Transmission'" :loading="testing === 'trackers'" class="mt-2"
                         prepend-icon="mdi-download" variant="tonal" @click="updateTrackers">
                    立即更新
                  </v-btn>
                  <IntegrationUrls v-if="s.title === '其他'" :config="config"/>
                </SettingSection>
                <BangumiAccount v-if="s.fields.some(f => f.key === 'bgmTokenType')"/>
              </template>
            </v-expansion-panel>

            <v-expansion-panel title="备份">
              <template #text>
                <SettingSection :config="config" :section="BACKUP_SECTION" class="mb-4"/>
                <v-divider class="mb-4"/>
                <BackupSettings/>
              </template>
            </v-expansion-panel>
          </v-expansion-panels>
        </v-tabs-window-item>

        <!-- ══ 全局排除 ══ -->
        <v-tabs-window-item value="exclude" :transition="false" :reverse-transition="false">
          <v-card class="settings-panel" variant="flat">
            <v-card-text>
              <SettingSection :config="config" :section="EXCLUDE_SECTION"/>
            </v-card-text>
          </v-card>
        </v-tabs-window-item>

        <!-- ══ 代理 ══ -->
        <v-tabs-window-item value="proxy" :transition="false" :reverse-transition="false">
          <v-card class="settings-panel" variant="flat">
            <v-card-text>
              <SettingSection :config="config" :section="PROXY_SECTION">
                <v-btn :disabled="busy" :loading="testing === 'proxy'" prepend-icon="mdi-lan-connect" variant="tonal" @click="testProxy">
                  测试代理
                </v-btn>
              </SettingSection>
            </v-card-text>
          </v-card>
        </v-tabs-window-item>

        <!-- ══ 登录 ══ -->
        <v-tabs-window-item value="login" :transition="false" :reverse-transition="false">
          <v-card class="settings-panel" variant="flat">
            <v-card-text>
              <div v-if="config.login" class="mb-6">
                <div class="text-subtitle-2 mb-1">账号</div>
                <div class="text-caption text-medium-emphasis mb-3">新密码留空保留原密码。修改用户名或密码后需重新登录。</div>
                <v-text-field data-pref-target="username" v-model="config.login.username" autocomplete="off" class="mb-3" label="用户名"/>
                <v-text-field v-model="config.login.password" autocomplete="new-password" label="新密码"
                              placeholder="留空则不修改" type="password"/>
              </div>

              <p v-else role="status">服务未返回账号信息，请重新读取设置。</p>
              <PasskeySettings/>
              <template v-for="s in LOGIN_SECTIONS.slice(1)" :key="s.title">
                <div class="text-subtitle-2 mb-2 mt-4">{{ s.title }}</div>
                <SettingSection :config="config" :section="s">
                  <v-btn v-if="s.title === '访问控制'" :disabled="busy" :loading="testing === 'ip'" class="mt-2"
                         prepend-icon="mdi-ip-network-outline" variant="tonal" @click="testIpWhitelist">
                    按已保存规则测试当前 IP
                  </v-btn>
                </SettingSection>
              </template>
            </v-card-text>
          </v-card>
        </v-tabs-window-item>

        <!-- ══ 通知 ══ -->
        <v-tabs-window-item value="notification" :transition="false" :reverse-transition="false">
          <v-card class="settings-panel" variant="flat">
            <v-card-text>
              <NotificationSettings :config="config"/>
            </v-card-text>
          </v-card>
        </v-tabs-window-item>

        <!-- ══ 插件 ══ -->
        <v-tabs-window-item value="plugin" :transition="false" :reverse-transition="false">
          <PluginSettings/>
        </v-tabs-window-item>

        <!-- ══ 捐赠 ══ -->
        <v-tabs-window-item value="afdian" :transition="false" :reverse-transition="false">
          <AfdianSettings :config="config"/>
        </v-tabs-window-item>

        <!-- ══ 关于 ══ -->
        <v-tabs-window-item value="about" :transition="false" :reverse-transition="false">
          <AboutSettings/>
        </v-tabs-window-item>
      </v-tabs-window>
    </div>

    <!-- 保存条常驻底部：设置项很长，翻到哪都能存 -->
    <v-sheet v-if="tab !== 'about' && tab !== 'afdian' && tab !== 'plugin'" class="save-bar d-flex align-center ga-2 px-4 py-3" elevation="4">
      <!-- 演示站左下角钉着一枚「演示模式」徽标，正好压在这句话上，给它让开一截。
           手机上徽标已经抬到底部导航上方去了（见 App.vue），这句话本身也让位给按钮 —— d-none d-sm-flex -->
      <span :class="{'demo-gap': isDemo}" class="text-caption text-medium-emphasis d-none d-sm-flex">{{ dirtyNames ? '待保存 · ' + dirtyNames : '本机偏好即时生效' }}</span>
      <v-spacer/>
      <v-btn :disabled="busy" variant="text" @click="discard">{{ dirty.length ? '全部放弃' : '重新读取' }}</v-btn>
      <v-btn :loading="store.saving" :disabled="busy || !dirty.length" color="primary" prepend-icon="mdi-content-save" variant="flat"
             @click="requestSave">
        保存全部
      </v-btn>
    </v-sheet>
  </div>

  <v-dialog v-model="confirming" max-width="440" scrollable :aria-label="confirmation.title">
    <v-card>
      <v-card-title>{{ confirmation.title }}</v-card-title>
      <v-card-text>
        <p v-for="note in confirmation.notes" :key="note" class="mb-2">{{ note }}</p>
      </v-card-text>
      <v-card-actions>
        <v-spacer/>
        <v-btn variant="text" @click="confirming = false">取消</v-btn>
        <v-btn :color="confirmation.danger ? 'error' : 'primary'" :disabled="busy" variant="flat" @click="proceed">
          {{ confirmation.action }}
        </v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>

<style scoped>
/*
 * 整页不滚，只有中间那段滚。
 *
 * 高度不能写死 100vh - 64px：顶栏每款不一样高（56 / 64 / 悬浮岛 / Win98 的标题栏加菜单栏），手机上还多一条底部导航。
 * --v-layout-top / --v-layout-bottom 是 Vuetify 按实际布局算出来的；外壳自己额外占掉的
 * （液态玻璃的悬浮岛、手机上的底部导航垫片）Vuetify 不知道，由外壳写进 --ani-page-*。
 * dvh 而不是 vh：手机上地址栏收起时 vh 不变，用 vh 会把保存条顶到屏幕外面。
 */
.settings-page {
    display: flex;
    flex-direction: column;
    height: calc(100vh - var(--v-layout-top, 0px) - var(--v-layout-bottom, 0px)
    - var(--ani-page-top, 0px) - var(--ani-page-bottom, 0px));
    height: calc(100dvh - var(--v-layout-top, 0px) - var(--v-layout-bottom, 0px)
    - var(--ani-page-top, 0px) - var(--ani-page-bottom, 0px));
}

/*
 * min-height: 0 是这里的关键，不是可有可无的保险。
 *
 * flex 子项的默认 min-height 是 auto —— 内容有多高就赖着多高，一点都不肯缩。
 * 于是展开一个设置面板，内容撑到 1300px，收缩压力全转嫁给兄弟节点：
 * 上面的标签栏被从 48px 压成 27px，标签文字被自己的 overflow:hidden 拦腰切掉，
 * 底下的保存条同样被啃掉一截。看着就像「下面的东西把上面的挡住了」。
 * 让真正能滚的这一段可以缩到 0，兄弟才不会被挤。
 */
.settings-body {
    flex: 1 1 0;
    min-height: 0;
    overflow-y: auto;
    padding-bottom: 24px !important;
}

.settings-panel {
    border: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
}

/* 标签栏、分隔线、保存条都是固定高度，一律不参与收缩 */
.settings-page > :not(.settings-body) {
    flex: 0 0 auto;
}

/*
 * 徽标宽度 ≈ 128px，加 12px 左边距和一点余量。
 *
 * 只在宽屏让位。手机上整条保存条也才 390px，让掉 152px 之后
 * 「保存设置」会被顶出屏幕右边 25px —— 实测点不到。
 * 徽标在手机上已经抬到底部导航上方，压根不在这条上，没有让位的必要。
 */
@media (min-width: 600px) {
    .demo-gap {
        margin-left: 152px;
    }
}

.save-bar {
    position: sticky;
    bottom: 0;
    /* 底部安全区，避免被 iPhone 横条压住 */
    padding-bottom: calc(12px + env(safe-area-inset-bottom)) !important;
    background: rgb(var(--v-theme-surface));
}
</style>
