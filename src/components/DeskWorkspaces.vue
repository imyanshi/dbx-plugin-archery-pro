<script setup lang="ts">
import { ref } from "vue";
import { t } from "../i18n";
import type { DeskWorkspace } from "../types";
import ToolDialog from "./ToolDialog.vue";
const props = defineProps<{ items: DeskWorkspace[]; count: number }>();
const emit = defineEmits<{ close: []; save: [name: string]; drop: [name: string]; open: [item: DeskWorkspace] }>();
const name = ref("");
const removing = ref("");
const replacing = ref("");
function save() {
  if (!name.value) return;
  if (props.items.some(item => item.name === name.value) && replacing.value !== name.value) {
    replacing.value = name.value;
    return;
  }
  emit("save",name.value);
}
</script>
<template>
  <ToolDialog :title="t('pro.task')" @close="emit('close')">
    <span class="subtle">{{ t("pro.taskHint") }}</span>
    <div class="pro-row">
      <input autofocus v-model.trim="name" class="form-control" maxlength="80" :placeholder="t('pro.taskName')" @input="replacing=''" @keydown.enter="save" />
      <button class="btn btn-primary" :disabled="!name" @click="save">{{ t(replacing ? 'pro.replace' : 'pro.taskSave') }} · {{ count }}</button>
    </div>
    <div v-for="item in items" :key="item.name" class="wb-line">
      <strong>{{ item.name }}</strong>
      <span class="subtle">{{ item.tabs.length }} {{ t('pro.tabs') }}</span>
      <div class="pro-row">
        <button class="btn btn-default btn-xs" @click="emit('open',item)">{{ t('pro.restoreTask') }}</button>
        <button class="wb-action" @click="removing===item.name ? emit('drop',item.name) : removing=item.name">{{ t(removing===item.name?'pro.remove':'pro.drop') }}</button>
      </div>
    </div>
  </ToolDialog>
</template>
