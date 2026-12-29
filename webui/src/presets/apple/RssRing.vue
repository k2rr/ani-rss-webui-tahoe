<script setup lang="ts">
defineProps<{summary: string; progress: number; indeterminate: boolean}>()
</script>

<template>
  <svg viewBox="0 0 24 24" width="23" height="23" role="img" :aria-label="summary"
       fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
    <title>{{ summary }}</title>
    <circle cx="12" cy="12" r="9" opacity=".22"/>
    <circle cx="12" cy="12" r="9" transform="rotate(-90 12 12)" pathLength="100"
            :stroke-dasharray="(indeterminate ? 26 : 100 * progress) + ' 100'" :class="{spinning: indeterminate}"/>
    <rect x="9" y="8" width="2" height="8" rx="1" fill="currentColor" stroke="none"/>
    <path d="M13.5 9l1.6 6"/>
  </svg>
</template>

<style scoped>
svg { color: var(--apl-accent); flex-shrink: 0; }
@keyframes rss-turn { to { transform: rotate(270deg); } }
@media (prefers-reduced-motion: no-preference) {
  circle { transition: stroke-dasharray 300ms var(--apl-ease); }
  .spinning { transform-origin: center; animation: rss-turn 1.1s linear infinite; }
}
</style>
