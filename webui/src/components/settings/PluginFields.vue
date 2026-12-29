<script setup lang="ts">
import {computed, watch} from 'vue'
import type {PluginInfo} from '@shared/types'
import {applyDefaults, parameterIssue, pluginFields} from '@shared/pluginFields'
import SettingField from './SettingField.vue'

const props = defineProps<{plugin: PluginInfo; showIssues?: boolean}>()
const params = defineModel<Record<string, unknown>>()
const fields = computed(() => pluginFields(props.plugin))

watch([fields, params], ([schema, values]) => {
  if (!schema.length) return
  if (!values || typeof values !== 'object' || Array.isArray(values)) {
    const defaults = {}
    applyDefaults(defaults, schema)
    params.value = defaults
    return
  }
  applyDefaults(values, schema)
}, {immediate: true})
</script>

<template>
  <template v-if="params">
    <template v-for="field in fields" :key="plugin.id + ':' + field.key">
      <SettingField :def="field" :params="params"/>
      <p v-if="(showIssues || params[field.key] != null) && parameterIssue(field, params)" class="parameter-error">
        {{ parameterIssue(field, params) }}
      </p>
    </template>
  </template>
</template>

<style scoped>
.parameter-error {
    color: var(--apl-danger, rgb(var(--v-theme-error)));
    font-size: var(--apl-caption, .8125rem);
    line-height: 1.5;
    padding-bottom: 8px;
}
.parameter-error:not(:last-child) { border-bottom: 1px solid var(--apl-separator, transparent); }
</style>
