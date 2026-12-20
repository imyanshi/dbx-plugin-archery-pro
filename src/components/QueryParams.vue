<script setup lang="ts">
import { computed, ref } from "vue";
import { t } from "../i18n";
import { templateSlots, type RunStep } from "../lib/sql";
import { fillTemplate } from "../lib/result-insights";
import ToolDialog from "./ToolDialog.vue";

const props = defineProps<{ steps: RunStep[]; target: string; dbType: string; plan: boolean }>();
defineEmits<{ close: []; confirm: [steps: RunStep[]] }>();
const names = [...new Set(props.steps.flatMap(step => templateSlots(step.text).map(s => s.name)))];
const fields = ref(names.map(name => ({ name, value: "", numeric: false })));
const preview = computed(() => {
  const params = new Map(fields.value.map(field => [field.name, field]));
  const steps: RunStep[] = [];
  for (const step of props.steps) {
    const text = fillTemplate(step.text, params, props.dbType);
    if (!text) return null;
    steps.push({ ...step, text });
  }
  return steps;
});
</script>

<template>
  <ToolDialog class="ix-fill" :title="t('ix.fill')" @close="$emit('close')">
    <strong>{{ target }}</strong>
    <div v-for="(field,i) in fields" :key="field.name" class="ix-entry">
      <label :for="'param-' + i">{{ field.name }}</label>
      <input v-model="field.value" :id="'param-' + i" class="form-control" :autofocus="!i" autocomplete="off" />
      <label><input v-model="field.numeric" type="checkbox" /> {{ t("ix.numeric") }}</label>
    </div>
    <span class="subtle">{{ t("ix.valueHint") }}</span>
    <pre>{{ (preview ?? steps).map(step => step.text).join(";\n") }}</pre>
    <template #actions>
      <button class="btn" @click="$emit('close')">{{ t("app.cancel") }}</button>
      <button class="btn primary" :disabled="!preview" @click="preview && $emit('confirm', preview)">
        {{ t(plan ? "editor.explain" : "ix.confirmRun") }}
      </button>
    </template>
  </ToolDialog>
</template>
