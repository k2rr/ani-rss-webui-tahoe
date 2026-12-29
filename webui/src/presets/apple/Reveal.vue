<script setup lang="ts">
defineProps<{show?: boolean}>()
defineEmits<{revealed: []}>()

// 折叠中的内容仍在 DOM 里，立即从按键顺序和辅助功能树中移除。
function leave(el: Element) { el.setAttribute('inert', '') }
function enter(el: Element) { el.removeAttribute('inert') }
</script>

<template>
  <Transition name="apl-reveal" @before-leave="leave" @before-enter="enter"
              @leave-cancelled="enter" @after-enter="$emit('revealed')">
    <div v-if="show" class="apl-reveal"><div><slot/></div></div>
  </Transition>
</template>
