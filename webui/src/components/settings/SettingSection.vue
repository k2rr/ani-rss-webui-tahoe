<script setup lang="ts">
import {computed} from 'vue'
import {pluginFields} from '@shared/pluginFields'
import type {Config} from '@shared/types'
import type {SectionDef} from './schema'
import SettingField from './SettingField.vue'
import PluginFields from './PluginFields.vue'

const props = defineProps<{config: Config; section: SectionDef; hideNote?: boolean}>()

const plugin = computed(() => props.section.plugins?.find(p => p.id === props.config.downloadToolType))
const visible = computed(() => props.section.fields.filter(f => !f.when || f.when(props.config)))
</script>

<template>
  <div>
    <div v-if="section.note && !hideNote" class="text-caption text-medium-emphasis mb-3">{{ section.note }}</div>
    <SettingField
        v-for="f in visible"
        :key="f.key === 'downloadToolPassword' ? f.key + config.downloadToolType : f.key"
        :config="config"
        :def="f"
    />
    <div v-if="section.unavailable" role="status" class="d-flex align-center flex-wrap ga-2 py-3 text-body-2">
      <span>{{ section.unavailable.message }}</span>
      <v-btn v-if="section.unavailable.retry" color="primary" variant="text" size="small"
             @click="section.unavailable.retry()">重新读取</v-btn>
    </div>
    <template v-else-if="plugin">
      <PluginFields v-if="pluginFields(plugin).length" :key="plugin.id" v-model="config.downloadPluginParams" :plugin="plugin"/>
      <div v-else class="text-caption text-medium-emphasis py-3">此插件未声明额外参数。</div>
    </template>
    <slot/>
  </div>
</template>
