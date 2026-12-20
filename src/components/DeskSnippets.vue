<script setup lang="ts">
import { computed, ref } from "vue";
import { t } from "../i18n";
import ToolDialog from "./ToolDialog.vue";
const props = defineProps<{ snippets: Record<string, string> }>();
defineEmits<{ close: []; save: [value: Record<string, string>] }>();
const rows = ref(Object.entries(props.snippets));
const valid = computed(() => rows.value.every(([key, sql]) => /^[a-z]\w*$/i.test(key) && sql.trim())
  && new Set(rows.value.map(([key]) => key)).size === rows.value.length);
</script>
<template>
  <ToolDialog :title="t('pro.snippets')" @close="$emit('close')">
    <span>{{ t("pro.expand") }}</span>
    <div v-for="(row, i) in rows" :key="i" class="pro-row">
      <input v-model.trim="row[0]" class="form-control" style="width:92px" :placeholder="t('pro.shortcut')" />
      <textarea v-model="row[1]" class="form-control" rows="2" placeholder="SQL"></textarea>
      <button class="wb-action" @click="rows.splice(i,1)">{{ t("pro.drop") }}</button>
    </div>
    <span v-if="!valid" class="subtle">{{ t("pro.invalid") }}</span>
    <template #actions>
      <button class="btn btn-default" @click="rows.push(['',''])">＋ {{ t("pro.add") }}</button>
      <button class="btn btn-primary" :disabled="!valid" @click="$emit('save', Object.fromEntries(rows))">{{ t("app.save") }}</button>
    </template>
  </ToolDialog>
</template>
