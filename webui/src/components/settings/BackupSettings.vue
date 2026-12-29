<script setup lang="ts">
import {computed, onScopeDispose, ref, shallowRef, watch} from 'vue'
import * as api from '@shared/api'
import {ApiError} from '@shared/http'
import {useAuthStore} from '@/stores/auth'
import {restoreRetentionIssue} from '@shared/configGuard'
import {checkBackup, type BackupSummary} from '@shared/backupCheck'
import {useConfigStore} from '@/stores/config'
import {useUiStore} from '@/stores/ui'
import {pickedFile} from '@/composables/pickedFile'
import {pluginsChanged} from '@/composables/pluginChanges'
import {useAniStore} from '@/stores/ani'
import {saveBlob} from '@/composables/saveBlob'
import DangerConfirm from '@/components/common/DangerConfirm.vue'

const store = useConfigStore()
const ani = useAniStore()
const ui = useUiStore()
const sameSession = useAuthStore().captureSession()
const file = shallowRef<File | File[] | null>(null)
const selected = computed(() => pickedFile(file.value))
const busy = ref('')
const confirming = ref(false)
const error = ref('')
const validating = ref(false)
const percent = ref(0)
const verified = shallowRef<{file: File; info: BackupSummary}>()
const inspection = computed(() => verified.value?.file === selected.value ? verified.value?.info : undefined)
const controlsLocked = computed(() => !!busy.value || store.loading || store.saving)
let revision = 0

onScopeDispose(() => {revision++})
watch(selected, async f => {
  const current = ++revision
  confirming.value = false
  error.value = ''
  verified.value = undefined
  percent.value = 0
  validating.value = !!f
  if (!f) return
  const active = () => current === revision && selected.value === f
  try {
    const info = await checkBackup(f, active, (done, total) => {
      if (active()) percent.value = Math.round(done / total * 100)
    })
    if (active()) verified.value = {file: f, info}
  } catch (e) {
    if (active()) error.value = e instanceof Error && !(e instanceof TypeError) ? e.message : '无法读取此备份，请重新选择'
  } finally {
    if (active()) validating.value = false
  }
}, {flush: 'sync'})

async function doImport() {
  const f = selected.value
  if (!f || !inspection.value || !confirming.value || controlsLocked.value) return
  const current = revision
  if (!sameSession()) {
    confirming.value = false
    error.value = '登录状态已变更。请刷新页面，核对账号后再恢复。'
    return
  }
  const check = verified.value
  busy.value = 'import'
  error.value = ''
  let submitted = false
  try {
    const latest = await api.getConfig()
    if (revision !== current || verified.value !== check || selected.value !== f || !confirming.value) return
    const issue = restoreRetentionIssue(latest)
    if (issue || store.loading || store.saving || !sameSession()) {
      confirming.value = false
      error.value = issue || '会话或设置已变更。请核对后再恢复。'
      return
    }
    submitted = true
    const result = await api.importBackup(f)
    if (!sameSession()) return
    confirming.value = false
    file.value = null
    pluginsChanged()
    const message = result?.message || '导入成功'
    ui.success(message.includes('重启') ? message : message + '。请重启 ANI-RSS 以应用插件变更。')
    store.invalidate()
    const reads = await Promise.allSettled([store.load(true), ani.reload()])
    if (sameSession() && reads.some(r => r.status === 'rejected')) ui.warn('备份已导入，未能完整读取新设置。请重新登录后核对。')
  } catch (e) {
    if (current !== revision || !sameSession()) return
    confirming.value = false
    if (!submitted) {
      error.value = '未能读取服务器当前的备份保留天数。文件未上传，请检查连接后重试。'
      return
    }
    error.value = e instanceof ApiError ? '服务未完成导入，请检查设置、种子和插件目录后再试。'
      : '连接已中断，导入结果未知。请先核实服务状态，避免重复提交。'
    verified.value = undefined
  } finally {
    busy.value = ''
  }
}

async function doExport() {
  if (controlsLocked.value) return
  if (__DEMO__) return ui.info('演示模式不导出真实备份')
  busy.value = 'export'
  try {
    const {blob, filename} = await api.exportBackup()
    const signature = new Uint8Array(await blob.slice(0, 4).arrayBuffer())
    if (signature[0] !== 80 || signature[1] !== 75 || signature[2] !== 3 || signature[3] !== 4)
      return ui.warn('服务没有返回可用的备份，请检查服务状态后重试')
    saveBlob(blob, filename)
  } catch (e) {
    if (!(e instanceof ApiError)) ui.error('导出未完成，请检查连接后重试')
  } finally {
    busy.value = ''
  }
}

async function doClearCache() {
  if (controlsLocked.value) return
  busy.value = 'cache'
  try {
    await api.clearCache()
    ui.success('已清理多余封面和预览图片')
  } catch (e) {
    if (!(e instanceof ApiError)) ui.error('清理未完成，请检查连接')
  } finally {
    busy.value = ''
  }
}
</script>

<template>
  <div class="backup-panel">
    <div class="backup-actions">
      <div>
        <h4>备份当前设置</h4>
        <p>请单独保存导出的 ZIP。文件可能包含登录信息、订阅、通行密钥、种子缓存和插件。</p>
      </div>
      <v-btn :disabled="controlsLocked" :loading="busy === 'export'" color="primary" variant="text" @click="doExport">
        导出设置
      </v-btn>
    </div>
    <div class="backup-import">
      <h4>从备份恢复</h4>
      <p>选择可信的 ANI-RSS 备份，先在此设备上核对内容。只有确认恢复后才会上传。</p>
      <div class="backup-picker">
        <v-file-input v-model="file" :disabled="controlsLocked || confirming" accept=".zip" density="comfortable"
                      hide-details label="选择备份文件" prepend-icon="" prepend-inner-icon="mdi-folder-zip-outline" show-size/>
        <v-btn :disabled="controlsLocked || !inspection" :loading="busy === 'import'" color="primary"
               variant="tonal" @click="confirming = true">导入设置</v-btn>
      </div>
      <div aria-live="polite">
        <p v-if="validating" role="status">正在检查备份完整性 · {{ percent }}%</p>
        <p v-else-if="error" role="alert" class="backup-error">{{ error }}</p>
        <p v-else-if="inspection">
          {{ inspection.subscriptions === undefined ? '不含订阅清单' : inspection.subscriptions + ' 条订阅' }}
          · {{ inspection.plugins }} 个插件 · {{ inspection.torrents }} 个种子缓存文件
          <template v-if="inspection.passkeys !== undefined"> · {{ inspection.passkeys }} 个通行密钥</template>
        </p>
      </div>
    </div>
    <div class="backup-actions">
      <div>
        <h4>图片缓存</h4>
        <p>清理未使用的封面和预览图片，保留视频和种子。</p>
      </div>
      <v-btn :disabled="controlsLocked" :loading="busy === 'cache'" variant="text" @click="doClearCache">清理缓存</v-btn>
    </div>

    <DangerConfirm v-model="confirming" :loading="busy === 'import'" title="从备份恢复设置？"
                   ok-text="确认恢复" @ok="doImport">
      <p class="backup-name">{{ selected?.name }}</p>
      <p>将覆盖设置和未保存的改动<span v-if="inspection?.subscriptions !== undefined">，并恢复为 {{ inspection.subscriptions }} 条订阅</span>。登录凭据也可能改变。</p>
      <p class="mt-3">服务会按已保存的保留天数清理历史备份，尝试备份当前数据，再清空<strong>种子缓存和插件目录</strong>并恢复 {{ inspection?.plugins || 0 }} 个插件。未包含的插件和界面会在重启后失效。</p>
      <p class="mt-3">文件检查不能保证服务恢复成功。请确认来源可信，并已另存当前备份。</p>
    </DangerConfirm>
  </div>
</template>

<style scoped>
.backup-panel { min-width: 0; color: var(--apl-text, inherit); font-size: var(--apl-label, .875rem); }
.backup-panel > div { padding: 17px 0; }
.backup-panel > div + div { border-top: 1px solid var(--apl-separator, rgba(127,127,127,.2)); }
.backup-panel > div:last-of-type { padding-bottom: 6px; }
.backup-actions, .backup-picker { display: flex; gap: 16px; align-items: center; }
.backup-actions > div, .backup-picker > :first-child { flex: 1; min-width: 0; }
.backup-picker { margin-top: 12px; }
.backup-panel h4 { font-size: inherit; font-weight: 550; }
.backup-panel p { margin: 5px 0 0; font-size: var(--apl-caption, .8125rem); line-height: 1.55; color: var(--apl-secondary, inherit); overflow-wrap: anywhere; }
.backup-panel .backup-error { color: var(--apl-danger, rgb(var(--v-theme-error))); margin-top: 8px; }
.backup-name { overflow-wrap: anywhere; font-size: .875rem; font-weight: 550; margin-bottom: 12px; }
@media (max-width: 600px) {
  .backup-picker { flex-direction: column; align-items: stretch; gap: 10px; }
  .backup-actions { gap: 8px; }
}
</style>
