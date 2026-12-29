<script lang="ts">
export interface MenuAction {
  title: string
  icon: string
  run: () => void
  disabled?: boolean
  danger?: boolean
  divider?: boolean
  detail?: string
}
</script>

<script setup lang="ts">
import GlassLayer from './glass/GlassLayer.vue'
import {computed, ref, watch} from 'vue'
import SymbolIcon from './Symbol.vue'

// 画廊中只在首次展开菜单时为该订阅生成动作列表。
const {actions, target} = defineProps<{actions: MenuAction[] | (() => MenuAction[]); target?: string}>()
const open = ref(false)
const menu = ref<{activatorEl?: HTMLElement}>()
const items = computed(() => typeof actions === 'function' ? actions() : actions)

// 上一层菜单会卸载。先交还焦点，让下一层对话框记住真正的入口。
function close() {
  open.value = false
  menu.value?.activatorEl?.focus({preventScroll: true})
}
function choose(action: MenuAction) {
  if (!open.value || action.disabled) return
  close()
  action.run()
}
watch(() => target, () => { if (open.value) close() })
</script>

<template>
  <v-menu ref="menu" v-model="open" location="bottom end" :offset="6" :max-height="540"
          :max-width="320" content-class="lg-popover" transition="apl-library-menu">
    <template #activator="{props}"><slot :trigger="props"/></template>
    <v-list class="library-menu" role="menu" density="compact"
            :aria-label="menu?.activatorEl?.getAttribute('aria-label') || '可用操作'">
      <template v-for="(action, i) in items" :key="action.title">
        <hr v-if="i && action.divider" role="separator"/>
        <v-list-item :disabled="action.disabled" class="menu-action" :class="{danger: action.danger}"
                     role="menuitem" :ripple="false" :title="action.title" :subtitle="action.detail"
                     @click="choose(action)">
          <template #append><SymbolIcon :name="action.icon" :size="17"/></template>
        </v-list-item>
      </template>
    </v-list>
    <GlassLayer kind="menu" :radius="18"/>
  </v-menu>
</template>

<style scoped>
.library-menu.v-list {
  min-width: min(218px, calc(100vw - 32px));
  overscroll-behavior: contain;
  scroll-padding-block: 5px;
  padding: 5px;
  color: var(--apl-text);
  background: var(--apl-surface);
  border: 1px solid var(--apl-separator);
  border-radius: 15px;
  box-shadow: var(--apl-popover-shadow);
}
.library-menu .menu-action {
  min-height: 36px;
  padding: 7px 11px;
  border-radius: 9px;
  transition: background-color 120ms ease;
}
.library-menu .menu-action:not(.v-list-item--disabled):active {
  background: var(--apl-fill);
}
.library-menu .menu-action:focus-visible {
  outline: 2px solid var(--apl-accent);
  outline-offset: -2px;
}
.menu-action :deep(.v-list-item-title) {
  font-size: var(--apl-label);
  line-height: 1.4;
  font-weight: 450;
}
.menu-action :deep(.v-list-item-subtitle) {
  font-size: var(--apl-footnote);
  color: var(--apl-secondary);
  opacity: 1;
  line-height: 1.45;
  margin-top: 2px;
  white-space: normal;
  overflow-wrap: anywhere;
  -webkit-line-clamp: unset;
}
.menu-action :deep(.v-list-item__append) { margin-left: 16px; }
.menu-action.danger { color: var(--apl-danger); }
.library-menu hr {
  margin: 4px 6px;
  height: 1px;
  border: 0;
  background: var(--apl-separator);
}
@media (pointer: coarse), (max-width: 760px) {
  .library-menu .menu-action { min-height: 44px; }
}
</style>

<style>
@media (prefers-reduced-motion: no-preference) {
  .apl-library-menu-enter-active {
    transition: opacity 135ms ease-out, transform 200ms var(--apl-settle);
  }
  .apl-library-menu-leave-active {
    transition: opacity 105ms ease-in, transform 125ms var(--apl-exit);
    pointer-events: none;
  }
  .apl-library-menu-enter-from, .apl-library-menu-leave-to {
    opacity: 0;
    transform: scale(.975);
  }
}
</style>
