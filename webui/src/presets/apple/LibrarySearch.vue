<script setup lang="ts">
import {computed, ref} from 'vue'
import {useAniStore} from '@/stores/ani'
import SymbolIcon from './Symbol.vue'

defineProps<{shortcut?: string}>()
const emit = defineEmits<{lookup: []}>()
const ani = useAniStore()
const field = ref<HTMLInputElement>()
const query = computed({
  get: () => ani.keyword,
  set: value => {
    ani.keyword = value
    emit('lookup')
  },
})
function onKey(event: KeyboardEvent) {
  if (event.isComposing || event.keyCode === 229) return
  if (event.key === 'Enter') emit('lookup')
  else if (event.key === 'Escape') {
    event.preventDefault()
    event.stopPropagation()
    clear()
  }
}
function clear() {
  ani.keyword = ''
  field.value?.focus({preventScroll: true})
}
</script>

<template>
  <div class="library-search" role="search">
    <SymbolIcon name="search" :size="17"/>
    <input id="apl-library-search" ref="field" v-model="query" type="search" placeholder="搜索订阅"
           aria-label="搜索订阅" title="搜索标题、字幕组或拼音首字母"
           aria-keyshortcuts="Meta+k Control+k" autocapitalize="off" autocomplete="off"
           enterkeyhint="search" @keydown="onKey"/>
    <button v-if="ani.keyword" type="button" aria-label="清除搜索" @click="clear">
      <SymbolIcon name="close" :size="12"/>
    </button>
    <kbd v-else-if="shortcut" aria-hidden="true">{{ shortcut }}</kbd>
  </div>
</template>

<style scoped>
.library-search {
  display: flex;
  align-items: center;
  gap: 7px;
  border-radius: 11px;
  padding-left: 11px;
  color: var(--apl-secondary);
  background: var(--apl-fill);
  transition: background-color 160ms ease;
  font-size: var(--apl-label);
}
.library-search:focus-within { outline: 2px solid var(--apl-accent); outline-offset: 1px; }
input {
  flex: 1;
  min-width: 0;
  height: 36px;
  padding-right: 6px;
  color: var(--apl-text);
  appearance: none;
  outline: none;
  user-select: text;
}
input::-webkit-search-cancel-button { appearance: none; }
input::placeholder { color: var(--apl-secondary); opacity: 1; }
button {
  display: grid;
  place-items: center;
  width: 36px;
  height: 36px;
  border-radius: 50%;
}
button :deep(svg) {
  background: var(--apl-tertiary);
  color: var(--apl-surface);
  padding: 2px;
  box-sizing: content-box;
  border-radius: 50%;
  transition: background-color 140ms ease, transform 140ms var(--apl-ease);
}
@media (hover: hover) and (pointer: fine) {
  .library-search:hover { background: color-mix(in srgb, var(--apl-text) 12%, transparent); }
  button:hover :deep(svg) { background: var(--apl-text); }
}
button:active :deep(svg) { transform: scale(.88); }
kbd { font: 500 var(--apl-footnote) var(--apl-font); margin-right: 11px; }
@media (max-width: 760px), (pointer: coarse) {
  input { font-size: 1rem; height: 44px; }
  button { width: 44px; height: 44px; }
}
</style>
