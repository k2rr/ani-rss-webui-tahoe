<script setup lang="ts">
import {computed, ref, useId, watch} from 'vue'
import type {Config} from '@shared/types'
import {useConfigStore} from '@/stores/config'
import {useUiStore} from '@/stores/ui'

/**
 * 字符串数组编辑框。
 * 后端把「匹配」「排除」「标签」「优先保留」这些都存成 List<String>，
 * 用 combobox 的多选 + chips 形态，回车即成一项，比一行一个输入框省事得多。
 *
 * 上游在「排除」和「优先保留」两处还各挂了一颗「从全局导入」和一颗「清空」——
 * 全局排除通常已经攒了十几条（720、简、CHT 之类），单条订阅要在它基础上再加，
 * 没有这颗按钮就得一条条照抄。传 importKey 就长出来。
 */
const props = defineProps<{
  label?: string
  externalLabel?: boolean
  sensitive?: boolean
  disabled?: boolean
  hint?: string
  /** 设了就显示「导入全局」，值是 Config 上对应的那个数组字段 */
  importKey?: 'exclude' | 'priorityKeywords'
  /** 说明文字下面的文档链接 */
  doc?: {text: string; href: string}
}>()
const inputId = useId()
const model = defineModel<string[] | undefined>()

const config = useConfigStore()
const ui = useUiStore()
const loading = ref(false)
const secret = ref('')
const reveal = ref(false)
const apple = __PRESET__ === 'apple'
watch(() => props.disabled, () => { reveal.value = false })

function addSecret() {
  if (!secret.value.trim() || props.disabled) return
  update([...(model.value ?? []), secret.value.trim()])
  secret.value = ''
}

function update(values?: string[] | null) {
  model.value = [...new Set((values ?? []).filter(item => typeof item === 'string' && item.trim()))]
}
const count = computed(() => model.value?.length ?? 0)

/** 合并而不是覆盖：这一栏里本来就有的是用户自己加的，导入不该把它们冲掉 */
async function importGlobal() {
  const key = props.importKey
  if (!key) return
  loading.value = true
  try {
    const c = await config.load()
    const from = (c as Config)[key] as string[] | undefined
    if (!from?.length) return ui.warn('全局那份是空的')
    const cur = model.value ?? []
    const added = from.filter(x => !cur.includes(x))
    if (!added.length) return ui.info('全局那几条都已经在了')
    model.value = [...cur, ...added]
    ui.success(`导入了 ${added.length} 条`)
  } finally {
    loading.value = false
  }
}
</script>

<template>
  <div>
    <label v-if="externalLabel" class="external-label" :for="inputId">{{ label }}</label>
    <div v-if="sensitive">
      <div v-for="(entry, index) in model" :key="index" class="d-flex align-center ga-2 mb-2">
        <span class="flex-grow-1" style="overflow-wrap: anywhere">{{ reveal ? entry : '•••••••• ' + (index + 1) }}</span>
        <v-btn :aria-label="'移除第 ' + (index + 1) + ' 个' + label" :disabled="disabled"
               icon="mdi-close" size="small" variant="text" @click="update(model?.filter((_, i) => i !== index))"/>
      </div>
      <div class="d-flex align-center ga-2">
        <v-text-field :id="inputId" v-model="secret" :aria-label="label" :disabled="disabled"
                      autocomplete="new-password" :type="reveal ? 'text' : 'password'" :placeholder="'添加' + label"
                      :hint="hint" hide-details="auto" @keydown.enter.prevent="addSecret" @blur="addSecret"/>
        <v-btn :disabled="disabled" :aria-label="'显示' + label" :aria-pressed="reveal" size="small"
               variant="text" :icon="reveal ? 'mdi-eye-off' : 'mdi-eye'" @click="reveal = !reveal"/>
        <v-btn :disabled="disabled || !secret.trim()" :aria-label="'添加' + label" size="small"
               variant="text" icon="mdi-plus" @mousedown.prevent @click="addSecret"/>
      </div>
    </div>
    <v-combobox
        v-else
        class="list-input"
        :id="externalLabel ? inputId : undefined"
        :aria-label="label"
        :menu-icon="apple ? '' : undefined"
        :placeholder="apple ? '输入后按回车添加' : undefined"
        :spellcheck="false"
        autocomplete="off"
        :disabled="disabled"
        :hint="hint"
        :label="externalLabel ? undefined : label"
        :model-value="model ?? []"
        chips
        closable-chips
        multiple
        persistent-hint
        @update:model-value="v => update(v as string[])"
    />
    <div v-if="importKey || doc || count" class="d-flex align-center flex-wrap ga-2 mt-2">
      <v-btn v-if="importKey" :disabled="disabled" :loading="loading" prepend-icon="mdi-tray-arrow-down"
             size="small" variant="tonal" @click="importGlobal">
        导入全局
      </v-btn>
      <v-btn v-if="count" :disabled="disabled" :aria-label="'清空' + (label || '列表') + count + '项'" prepend-icon="mdi-close-circle-outline" size="small"
             variant="text" @click="model = []">
        清空（{{ count }}）
      </v-btn>
      <a v-if="doc" :href="doc.href" class="text-caption doc-link touch-link" rel="noopener" target="_blank">
        {{ doc.text }}
        <v-icon icon="mdi-open-in-new" size="12"/>
      </a>
    </div>
  </div>
</template>

<style scoped>
.external-label {
    display: block;
    margin-bottom: 6px;
    font-size: var(--apl-label);
    font-weight: 550;
}

.doc-link {
    color: rgb(var(--v-theme-primary));
    text-decoration: none;
}

.doc-link:hover {
    text-decoration: underline;
}

.list-input :deep(.v-chip) {
    max-width: 100%;
    min-height: 30px;
    height: auto;
}
.list-input :deep(.v-chip__content) {
    overflow-wrap: anywhere;
    white-space: normal;
    padding-block: 4px;
}
.list-input :deep(.v-combobox__selection) { min-width: 0; max-width: 100%; }
.list-input :deep(.v-field__input input) { min-width: min(100%, 9em); }
@media (pointer: coarse) {
    .list-input :deep(.v-chip__close) { min-width: 34px; min-height: 36px; }
}
</style>
