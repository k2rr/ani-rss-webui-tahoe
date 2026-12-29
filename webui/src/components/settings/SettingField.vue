<script setup lang="ts">
import {choiceList} from '@/composables/listProps'
import {computed, onDeactivated, ref, useId, watch} from 'vue'
import type {Config} from '@shared/types'
import type {FieldDef} from './schema'
import type {Parameter} from '@shared/pluginFields'
import {fieldIssue, pluginTarget, switchConnection} from './preferenceRules'
import StringListField from '@/components/common/StringListField.vue'

const props = defineProps<{config?: Config; def: FieldDef | Parameter; params?: Record<string, unknown>}>()

// Apple 的单值输入在列表右侧，标签和说明在左侧。多行文本、标签列表仍占整行。
const apple = __PRESET__ === 'apple'
const fieldId = useId()
const inline = computed(() => apple && !['switch', 'list', 'textarea'].includes(props.def.type))
const inputProps = computed(() => apple
    ? {id: fieldId, hideDetails: true, density: 'compact' as const, 'aria-label': props.def.label,
        'aria-describedby': props.def.hint || issue.value ? fieldId + '-description' : undefined}
    : {label: props.def.label, hint: props.def.hint})

/**
 * 按 key 读写 Config。
 * Config 有 121 个字段、类型各异，逐个做联合类型收益极低，
 * 所以把 any 收敛在这一个 computed 里，外面全部是有类型的。
 */
const value = computed({
  get: () => ((props.params ?? props.config) as Record<string, unknown>)[props.def.key],
  set: v => {
    if (props.params) props.params[props.def.key] = v
    else if (props.config && props.def.key === 'downloadToolType') switchConnection(props.config, String(v ?? ''))
    else if (props.config) (props.config as Record<string, unknown>)[props.def.key] = v
  },
})

const issue = computed(() => props.config ? fieldIssue(props.def as FieldDef, props.config) : '')
const disabled = computed(() => !issue.value && !!(props.config && 'disabledWhen' in props.def && props.def.disabledWhen?.(props.config)))
const target = computed(() => props.params ? pluginTarget(props.def) : props.def.key)
const menu = apple ? {contentClass: 'apl-pref-options'} : undefined
const warn = computed(() => (props.config && 'warn' in props.def && props.def.warn?.(props.config)) || '')

/* 密码类字段默认打码，但要能点开看一眼 —— ApiKey / token 这些粘进去之后
   看不见内容，粘错了只能等到「测试」失败才知道 */
const reveal = ref(false)
watch([() => props.config, () => props.params, () => props.def.key, disabled], () => { reveal.value = false })
onDeactivated(() => { reveal.value = false })
</script>

<template>
  <div :class="apple && ['apl-pref-field', {'is-inline': inline, 'is-disabled': disabled}]"
       :data-pref-target="target">
  <div v-if="inline" class="apl-pref-label">
    <label :for="fieldId">{{ def.label }}</label>
    <div v-if="def.hint || issue" :id="fieldId + '-description'" class="apl-pref-hint">
      {{ def.hint }}
      <span v-if="issue" class="pref-error" role="alert">{{ issue }}</span>
    </div>
  </div>
  <!-- 开关单独一行，标签在左、控件在右，比把开关塞进表单栅格里更好扫读 -->
  <div v-if="def.type === 'switch'" class="d-flex align-center py-1">
    <div class="flex-grow-1 pr-4">
      <label v-if="apple" :for="fieldId">{{ def.label }}</label>
      <div v-else class="text-body-2">{{ def.label }}</div>
      <div v-if="def.hint" class="text-caption text-medium-emphasis">{{ def.hint }}</div>
    </div>
    <v-switch
        :id="fieldId"
        :aria-label="def.label"
        :disabled="disabled"
        :model-value="!!value"
        color="primary"
        density="compact"
        hide-details
        @update:model-value="v => value = !!v"
    />
  </div>

  <StringListField
      v-else-if="def.type === 'list'"
      :disabled="disabled"
      :hint="def.hint"
      :label="def.label"
      :model-value="(value as string[] | undefined)"
      :external-label="apple"
      :sensitive="def.key === 'barkDeviceKeys'"
      class="mb-3"
      @update:model-value="v => value = v"
  />

  <v-textarea
      v-else-if="def.type === 'textarea'"
      :disabled="disabled"
      :hint="def.hint"
      :label="def.label"
      :model-value="(value as string | undefined)"
      :placeholder="def.placeholder"
      auto-grow
      class="mb-3"
      persistent-hint
      rows="3"
      @update:model-value="v => value = v"
  />

  <v-select
      v-else-if="def.type === 'select'"
      v-bind="inputProps"
      :disabled="disabled"
      :items="def.items"
      :list-props="choiceList(def.label)"
      :menu-props="menu"
      :model-value="value"
      class="mb-3"
      persistent-hint
      @update:model-value="v => value = v"
  />

  <v-text-field
      v-else-if="def.type === 'number'"
      v-bind="inputProps"
      :disabled="disabled"
      :max="def.max"
      :error="!!issue"
      :step="params ? 'any' : 1"
      :min="def.min"
      :model-value="value"
      :suffix="def.suffix"
      class="mb-3"
      persistent-hint
      type="number"
      @update:model-value="v => value = v == null || v === '' ? undefined : Number(v)"
  />

  <v-text-field
      v-else
      v-bind="inputProps"
      :disabled="disabled"
      :model-value="(value as string | undefined)"
      :placeholder="def.placeholder"
      :error="!!issue"
      :type="def.type === 'password' && !reveal ? 'password' : 'text'"
      :autocomplete="def.type === 'password' ? 'new-password' : 'off'"
      autocapitalize="off" :spellcheck="false"
      class="mb-3"
      persistent-hint
      @update:model-value="v => value = v"
  >
    <template v-if="def.type === 'password'" #append-inner>
      <button type="button" class="pref-eye" :disabled="disabled" :aria-pressed="reveal"
              :aria-label="'显示' + def.label" @mousedown.prevent @click.stop="reveal = !reveal">
        <v-icon :icon="reveal ? 'mdi-eye-off' : 'mdi-eye'" size="19"/>
      </button>
    </template>
  </v-text-field>
  <div v-if="issue && !inline" class="pref-error" role="alert">{{ issue }}</div>

  <!-- 值本身是合法的，只是很可能不是用户想要的 —— 不拦，只提醒 -->
  <v-alert v-if="warn" class="mb-3 mt-n1" style="grid-column: 1 / -1" density="compact" icon="mdi-alert-outline"
           type="warning" variant="tonal">
    <span class="text-caption">{{ warn }}</span>
  </v-alert>
  </div>
</template>

<style scoped>
.pref-eye {
    display: inline-grid;
    place-items: center;
    width: 40px;
    min-height: 36px;
    margin-inline-end: -6px;
    color: var(--apl-secondary, currentColor);
    border-radius: 9px;
}
.pref-eye[aria-pressed="true"] { color: var(--apl-accent, rgb(var(--v-theme-primary))); }
.pref-error {
    display: block;
    font-size: var(--apl-caption, .8125rem);
    color: var(--apl-danger, rgb(var(--v-theme-error)));
    line-height: 1.5;
}
@media (pointer: coarse) {
    .pref-eye { min-height: 44px; width: 44px; }
}
</style>
