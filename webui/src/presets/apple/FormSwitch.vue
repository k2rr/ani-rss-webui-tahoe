<script setup lang="ts">
import {useId} from 'vue'

defineProps<{label: string; help?: string}>()
const checked = defineModel<boolean>()
const id = useId()
</script>

<template>
  <div class="switch-row">
    <label :for="id">{{ label }}<small v-if="help" :id="id + '-help'">{{ help }}</small></label>
    <v-switch :id="id" v-model="checked" :aria-label="label" :aria-describedby="help ? id + '-help' : undefined"
              color="primary" hide-details/>
  </div>
</template>

<style scoped>
.switch-row {
  display: flex;
  align-items: center;
  gap: 18px;
  min-width: 0;
  min-height: 46px;
}
label { flex: 1; font-size: var(--apl-body); cursor: pointer; padding-block: 8px; }
small { display: block; margin-top: 2px; font-size: var(--apl-caption); color: var(--apl-secondary); line-height: 1.45; }
.v-switch { flex: none; }
</style>
