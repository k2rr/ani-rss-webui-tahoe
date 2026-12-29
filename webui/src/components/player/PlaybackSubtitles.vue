<script setup lang="ts">
import {ref} from 'vue'
import type {LegacySubtitle} from '@shared/api'
import {episodeName, subtitles, type Episode} from '@shared/playDetail'
import {useReturnFocus} from '@/composables/useReturnFocus'

defineProps<{item: Episode}>()
const emit = defineEmits<{close: []; choose: [sub: LegacySubtitle]}>()
const open = ref(true)
const cancel = ref<HTMLButtonElement>()
let choice: LegacySubtitle | undefined
useReturnFocus(() => open.value)

function pick(sub: LegacySubtitle) {
  choice = sub
  open.value = false
}
function leave() {
  if (choice) emit('choose', choice)
  emit('close')
}
</script>

<template>
  <v-dialog v-model="open" aria-label="选择外挂字幕" max-width="440" scrollable
            @after-enter="cancel?.focus({preventScroll:true})" @after-leave="leave">
    <v-card class="subtitles">
      <header>
        <h2>选择外挂字幕</h2>
        <button ref="cancel" type="button" @click="open = false">取消</button>
      </header>
      <v-card-text class="pt-0">
        <p>{{ episodeName(item) }}</p>
        <button v-for="(sb, i) in subtitles(item)" :key="i" type="button" @click="pick(sb)">
          <span>{{ sb.name || sb.html || '字幕 ' + (i + 1) }}</span>
          <small v-if="sb.type">{{ sb.type.toUpperCase() }}</small>
        </button>
        <button type="button" @click="pick({})">不加载外挂字幕</button>
      </v-card-text>
    </v-card>
  </v-dialog>
</template>

<style scoped>
.subtitles { --accent: var(--apl-accent, rgb(var(--v-theme-primary))); }
header, button { display: flex; gap: 12px; align-items: center; justify-content: space-between; }
header { padding: 8px var(--apl-sheet-gutter, 20px); }
h2 { font-size: 1.0625rem; font-weight: 600; }
button {
  min-height: 46px;
  padding-block: 8px;
  color: var(--accent);
  text-align: start;
  overflow-wrap: anywhere;
}
header button { flex: none; min-width: 44px; justify-content: end; }
p, small { color: var(--apl-secondary, currentColor); font-size: .8125rem; overflow-wrap: anywhere; }
p { margin-block-end: 14px; }
.v-card-text button {
  width: 100%;
  border-top: 1px solid var(--apl-separator, rgba(var(--v-theme-on-surface), .15));
}
small { max-width: 36%; }
button:active { opacity: .65; }
@media (hover: hover) { .v-card-text button:hover { background-color: var(--apl-fill, #8881); } }
</style>
