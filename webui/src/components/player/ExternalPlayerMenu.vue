<script setup lang="ts">
import {externalPlayers} from '@shared/externalPlayers'
import {getToken, toApiUrl} from '@shared/http'
import {mediaFileUrl} from '@shared/mediaRoute'

const apple = __PRESET__ === 'apple'
const props = defineProps<{
  src: string
  name?: string
  sub?: string
  iconOnly?: boolean
}>()

const players = externalPlayers('')

// 点击时才读取本次登录，避免把文件地址作为菜单的 href 或标题。
function open(index: number) {
  const native = (url = '') => __LOCAL_APPLE__ ? mediaFileUrl(url, toApiUrl('api/file'), getToken()) : url
  const selected = externalPlayers(native(props.src), props.name, native(props.sub))[index]
  if (selected && props.src) window.open(selected.url, '_self')
}
</script>

<template>
  <v-menu location="bottom end" :max-height="470">
    <template #activator="{props: menuProps}">
      <button v-if="apple" v-bind="menuProps" type="button" class="local-open" :disabled="!src"
              title="用本机播放器打开" aria-label="用本机播放器打开">
        <v-icon icon="mdi-open-in-new" size="19" aria-hidden="true"/>
        <span v-if="!iconOnly">本机播放</span>
      </button>
      <v-btn v-else v-bind="menuProps" :icon="iconOnly ? 'mdi-open-in-app' : undefined"
             :prepend-icon="iconOnly ? undefined : 'mdi-open-in-app'"
             :text="iconOnly ? undefined : '用本机播放器打开'" :variant="iconOnly ? 'text' : 'tonal'"
             :disabled="!src" size="small" title="用本机播放器打开" aria-label="用本机播放器打开"/>
    </template>

    <v-list density="compact" role="menu" aria-label="本机播放器" :class="{'local-players': apple}">
      <div class="local-note">请选择已安装且信任的应用。播放地址包含登录凭据，请勿转发。</div>
      <v-divider class="my-1"/>
      <v-list-item v-for="(p, i) in players" :key="p.label" :prepend-icon="apple ? undefined : p.icon"
                   :title="p.label" role="menuitem" @click="open(i)"/>
    </v-list>
  </v-menu>
</template>

<style scoped>
.local-open {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-width: 44px;
  min-height: 44px;
  border-radius: 10px;
  color: inherit;
  white-space: nowrap;
  font-size: var(--apl-label);
  font-weight: 550;
}
.local-open:active { opacity: .6; }
.local-players.v-list {
  max-width: min(252px, calc(100vw - 32px));
  padding: 5px;
  border: 1px solid var(--apl-separator);
  border-radius: 15px;
  color: var(--apl-text);
  background: var(--apl-surface);
  box-shadow: var(--apl-popover-shadow);
}
.local-players .v-list-item { min-height: 36px; border-radius: 10px; padding-inline: 12px; }
.local-note { width: 226px; max-width: 100%; font-size: .8125rem; line-height: 1.5; padding: 6px 12px; }
.local-players .local-note { color: var(--apl-secondary); }
@media (hover: hover) { .local-open:hover { background: var(--apl-fill); } }
@media (pointer: coarse), (max-width: 760px) { .local-players .v-list-item { min-height: 44px; } }
</style>
