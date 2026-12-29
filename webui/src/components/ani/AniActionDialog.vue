<script setup lang="ts">
import {ref, useId, watch} from 'vue'

/** 订阅操作统一保留可滚动的核对区、可见的错误和底部动作，提交完成后再退出。 */
const props = withDefaults(defineProps<{
  title: string
  submit: string
  width?: number
  busy?: boolean
  disabled?: boolean
  error?: string
  danger?: boolean
  cancel?: string
}>(), {width: 480, cancel: '取消'})
const open = defineModel<boolean>({required: true})
const emit = defineEmits<{submit: []; closed: []}>()
const heading = useId()
const card = ref<{$el: HTMLElement}>()

function entered() {
  const panel = card.value?.$el
  if (!open.value || !panel?.isConnected || panel.contains(document.activeElement) || panel.closest('[inert]')) return
  panel.querySelector<HTMLElement>('.cancel')?.focus({preventScroll: true})
}
// 菜单切换到确认框时尽快交还键盘。若挂载时面板仍不可见，过渡结束后再补一次。
watch(card, entered, {flush: 'post'})

function close() {
  if (!props.busy) open.value = false
}
</script>

<template>
  <v-dialog :model-value="open" :aria-labelledby="heading" :persistent="busy" scrollable :max-width="width"
            @update:model-value="!$event && close()" @after-enter="entered" @after-leave="!open && emit('closed')">
    <v-card ref="card" class="ani-action" :aria-busy="busy">
      <v-card-title :id="heading">{{ title }}</v-card-title>
      <v-card-text><slot/></v-card-text>
      <slot name="status"/>
      <p v-if="error" class="failure" role="alert" :tabindex="error.includes('\n') ? 0 : undefined">{{ error }}</p>
      <v-divider/>
      <v-card-actions>
        <v-spacer/>
        <v-btn class="cancel" variant="text" :disabled="busy" @click="close">{{ cancel }}</v-btn>
        <v-btn variant="flat" :color="danger ? 'error' : 'primary'" :disabled="busy || disabled"
               :loading="busy" @click="!busy && !disabled && emit('submit')">{{ submit }}</v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>

<style scoped>
.ani-action { overflow-wrap: anywhere; font-variant-numeric: tabular-nums; }
.ani-action > .v-card-title { white-space: normal; }
.ani-action > .v-card-text { min-width: 0; overscroll-behavior: contain; }
.ani-action > .v-card-actions { flex-wrap: wrap; gap: 6px; }
.ani-action > .v-card-actions .v-btn { min-height: 40px; max-width: 100%; height: auto; padding-block: 8px; }
.ani-action > .v-card-actions :deep(.v-btn__content) { white-space: normal; line-height: 1.4; }
.failure {
  white-space: pre-line;
  flex: none;
  max-height: 22dvh;
  overflow: auto;
  margin: 0;
  padding: 0 var(--apl-sheet-gutter, 24px) 12px;
  font-size: var(--apl-label, .875rem);
  color: var(--apl-danger, rgb(var(--v-theme-error)));
}
.ani-action :deep(.action-note) {
  margin-top: 10px;
  font-size: var(--apl-caption, .875rem);
  color: var(--apl-secondary, rgba(var(--v-theme-on-surface), .72));
}
.ani-action :deep(.action-warning) {
  margin-top: 12px;
  padding: 10px 12px;
  font-size: var(--apl-label, .875rem);
  background-color: rgba(var(--v-theme-warning), .12);
  border-radius: 12px;
}
.ani-action :deep(.action-list) {
  margin: 8px 0 14px;
  padding: 0;
  list-style: none;
  max-height: min(240px, 34dvh);
  overflow: auto;
  font-size: var(--apl-label, .875rem);
}
.ani-action :deep(.action-list li) { padding-block: 8px; }
.ani-action :deep(.action-list li + li) {
  border-top: 1px solid var(--apl-separator, rgba(var(--v-theme-on-surface), .12));
}
@media (pointer: coarse), (max-width: 760px) {
  .ani-action :deep(.v-btn), .ani-action > .v-card-actions .v-btn,
  .ani-action :deep(.v-selection-control) { min-height: 44px; }
}
</style>
