<script setup lang="ts">
import {symbolHref} from './icons'

withDefaults(defineProps<{name: string; size?: number | string; filled?: boolean}>(), {size: 20})
</script>

<template>
  <svg :width="size" :height="size" viewBox="0 0 24 24" fill="currentColor"
       aria-hidden="true" focusable="false" class="apl-symbol">
    <use :href="symbolHref(name, filled)"/>
  </svg>
</template>

<style scoped>
.apl-symbol { display: inline-block; flex: none; vertical-align: middle; }
</style>
