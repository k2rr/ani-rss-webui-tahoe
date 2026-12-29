<script setup lang="ts">
import {ref, useId, watch} from 'vue'

const props = withDefaults(defineProps<{
  open: boolean
  title: string
  width?: number
  busy?: boolean
  disabled?: boolean
  error?: string
  submit?: string
  cancel?: string
  color?: string
}>(), {width: 460, cancel: '取消', color: 'primary'})
const emit = defineEmits<{close: []; submit: []; closed: []}>()
const titleId = useId()
const panel = ref<{ $el: HTMLElement }>()
let trigger: HTMLElement | null

// 使用同一确认框处理多行入口。嵌套面板关闭后，恢复上一层的键盘位置。
watch(() => props.open, open => {
  if (open) trigger = document.activeElement instanceof HTMLElement ? document.activeElement : null
})
function entered() {
  const element = panel.value?.$el
  if (!element || element.contains(document.activeElement)) return
  element.querySelector<HTMLElement>('[data-initial] input, .plugin-cancel')?.focus({preventScroll: true})
}
function closed() {
  if (props.open) return
  if (trigger?.isConnected && !trigger.matches(':disabled')) trigger.focus({preventScroll: true})
  trigger = null
  emit('closed')
}
</script>

<template>
  <v-dialog :model-value="open" scrollable :max-width="width" :aria-labelledby="titleId"
            :persistent="busy" @after-enter="entered" @after-leave="closed"
            @update:model-value="!$event && !busy && emit('close')">
    <v-card ref="panel" class="plugin-dialog" :aria-busy="busy">
      <v-card-title :id="titleId">{{ title }}</v-card-title>
      <v-card-text><slot/></v-card-text>
      <p v-if="error" class="plugin-error" role="alert">{{ error }}</p>
      <v-divider/>
      <v-card-actions>
        <slot name="before"/>
        <v-spacer/>
        <v-btn class="plugin-cancel" :disabled="busy" variant="text" @click="emit('close')">{{ cancel }}</v-btn>
        <v-btn v-if="submit" :loading="busy" :disabled="disabled || busy" :color="color" variant="flat"
               @click="emit('submit')">{{ submit }}</v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>

<style scoped>
.plugin-dialog { overflow-wrap: anywhere; }
.plugin-dialog > .v-card-title { white-space: normal; }
.plugin-dialog > .v-card-text { min-width: 0; overscroll-behavior: contain; }
.plugin-dialog > .v-card-actions { flex-wrap: wrap; gap: 6px; }
.plugin-error {
  flex: none;
  max-height: 24dvh;
  overflow: auto;
  margin: 0;
  padding: 0 var(--apl-sheet-gutter, 24px) 14px;
  font-size: var(--apl-label, .875rem);
  color: var(--apl-danger, rgb(var(--v-theme-error)));
}
@media (pointer: coarse), (max-width: 600px) {
  .plugin-dialog .v-card-actions .v-btn { min-height: 44px; }
}
</style>
