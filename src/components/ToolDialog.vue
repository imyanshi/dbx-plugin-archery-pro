<script setup lang="ts">
import { onMounted, ref } from "vue";
import { t } from "../i18n";
import NavIcon from "./NavIcon.vue";

defineOptions({ inheritAttrs: false });
defineProps<{ title: string }>();
defineEmits<{ close: [] }>();
const dialog = ref<HTMLDialogElement>();
onMounted(() => dialog.value?.showModal());
</script>

<template>
  <Teleport to="body">
    <dialog v-bind="$attrs" ref="dialog" class="modal wb-dialog" :aria-label="title" @cancel.prevent="$emit('close')" @keydown.stop>
      <header class="modal-head">
        {{ title }}
        <button class="rg-icon" :aria-label="t('app.close')" @click="$emit('close')"><NavIcon name="close" :size="14" /></button>
      </header>
      <div class="wb-body"><slot /></div>
      <footer v-if="$slots.actions" class="modal-foot"><slot name="actions" /></footer>
    </dialog>
  </Teleport>
</template>
