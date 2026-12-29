<script setup lang="ts">
import {useAniStore} from '@/stores/ani'
import SymbolIcon from './Symbol.vue'

const ani = useAniStore()
function retry() {
  if (!ani.loading) void ani.reload().catch(() => {})
}
</script>

<template>
  <section role="status" :aria-busy="ani.loading" class="failure" :class="{stale: ani.all.length}">
    <SymbolIcon name="warning" :size="ani.all.length ? 18 : 36"/>
    <div>
      <h2>{{ ani.all.length ? '无法更新订阅，显示上次读取的内容' : '暂时无法载入订阅' }}</h2>
      <p v-if="!ani.all.length">请检查与 ANI-RSS 的连接后重试。</p>
    </div>
    <button type="button" :disabled="ani.loading" @click="retry">{{ ani.loading ? '正在重试…' : '重新载入' }}</button>
  </section>
</template>

<style scoped>
.failure {
  display: grid;
  gap: 12px;
  justify-items: center;
  margin-block: clamp(52px, 10vh, 120px);
  font-size: var(--apl-label);
  text-align: center;
  color: var(--apl-secondary);
}
h2 { font-size: var(--apl-section, 21px); color: var(--apl-text); font-weight: 600; }
p { margin-top: 6px; }
button { color: var(--apl-accent); font-weight: 500; min-height: 44px; }
.stale {
  display: flex;
  flex-wrap: wrap;
  row-gap: 0;
  align-items: center;
  text-align: start;
  margin-block: 0 18px;
  background: var(--apl-fill);
  padding: 4px 16px;
  border-radius: 14px;
}
.stale > div { flex: 1 1 10rem; padding-block: 8px; }
.stale h2 { font: inherit; }
.stale button { margin-inline-start: auto; }
button { transition: color 150ms ease, opacity 150ms ease, transform 150ms var(--apl-ease); }
button:disabled { color: var(--apl-secondary); }
button:enabled:active { transform: scale(.97); opacity: .7; }
@media (hover: hover) and (pointer: fine) {
  button:enabled:hover { text-decoration: underline; text-underline-offset: 3px; }
}
</style>
