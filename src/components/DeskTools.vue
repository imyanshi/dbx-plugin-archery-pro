<script setup lang="ts">
import { computed, ref } from "vue";
import { t } from "../i18n";
import { defaults, lookup, readTools, validTemplate, traceDestination } from "../lib/desk-tools";
import { templateSlots } from "../lib/sql";
import type { DeskTools, InstanceItem } from "../types";
import ToolDialog from "./ToolDialog.vue";
const props = defineProps<{ config: DeskTools; instance?: InstanceItem; db: string; settings: boolean }>();
const emit = defineEmits<{ close: []; save: [config: DeskTools]; open: [instance: InstanceItem, db: string, sql: string] }>();
const modes = ["tenant","chain","settings"] as const;
const mode = ref<typeof modes[number]>(props.settings ? "settings" : "tenant");
const draft = ref({ ...props.config });
const tenant = ref("");
const request = ref("");
const valid = computed(() => validTemplate(draft.value.tenant,"tenant") && validTemplate(draft.value.chain,"chain"));
const feedback = ref("");
const loading = ref(false);
async function importFile(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  if (!file) return;
  input.value = "";
  loading.value = true;
  feedback.value = t("pro.badTools");
  try {
    if (file.size > 128 * 1024) return;
    const templates = readTools(await file.text());
    if (!templates) return;
    draft.value = { ...draft.value, ...templates };
    feedback.value = t("pro.imported");
  } catch {
    feedback.value = t("pro.badTools");
  } finally { loading.value = false; }
}
const validLink = computed(() => !draft.value.trace || !!traceDestination(draft.value.trace,"demo"));
const sql = computed(() => mode.value === "settings" ? null :
  lookup(props.config[mode.value], tenant.value, request.value, props.instance?.dbType ?? ""));
const needsTenant = computed(() => mode.value !== "chain" || templateSlots(props.config.chain).some(p => p.name === "tenant_num"));
</script>
<template>
  <ToolDialog class="pro-diagnostics" :title="t('pro.diagnostics')" @close="emit('close')">
    <div class="pro-row">
      <button class="wb-action" v-for="kind in modes" :key="kind" :aria-pressed="mode===kind" @click="mode=kind">{{ t('pro.'+kind) }}</button>
    </div>
    <template v-if="mode==='settings'">
      <div class="pro-row">
        <label class="btn btn-default">{{ t("pro.importTools") }}<input type="file" hidden accept=".json" :disabled="loading" @change="importFile" /></label>
        <span class="subtle" role="status">{{ feedback || t("pro.localOnly") }}</span>
      </div>
      <label>{{ t("pro.tenant") }} · tenant_num<textarea class="form-control" rows="3" v-model="draft.tenant" /></label>
      <label>{{ t("pro.chain") }} · request_num / tenant_num<textarea class="form-control" rows="7" v-model="draft.chain" /></label>
      <span class="wb-warn" v-if="!valid">{{ t("pro.invalidSql") }}</span>
      <label>{{ t("pro.link") }}<input class="form-control" v-model.trim="draft.trace" placeholder="https://logs.example.com/search?q={traceId}" /></label>
      <span :class="validLink ? 'subtle':'wb-warn'">{{ t('pro.hint') }}</span>
    </template>
    <template v-else>
      <strong v-if="instance && db">{{ instance.name }} / {{ db }}</strong>
      <span class="wb-warn" v-else>{{ t("pro.target") }}</span>
      <div v-if="!config[mode].trim()" class="wb-line">
        <span>{{ t("pro.direct") }}</span>
        <button class="btn btn-primary" @click="mode='settings'">{{ t("pro.settings") }}</button>
      </div>
      <div v-else class="wb-pair">
        <label v-if="needsTenant">{{ t("pro.tenantNum") }}<input autofocus class="form-control" v-model.trim="tenant" placeholder="DEMO" /></label>
        <label v-if="mode==='chain'">{{ t("pro.request") }}<input class="form-control" v-model.trim="request" placeholder="DOC-001" /></label>
      </div>
      <template v-if="sql"><span class="subtle">{{ t("pro.preview") }}</span><pre>{{ sql }}</pre></template>
    </template>
    <template #actions>
      <template v-if="mode==='settings'">
        <button class="btn btn-default" @click="draft={...defaults};feedback=''" >{{ t("pro.reset") }}</button>
        <button class="btn btn-primary" :disabled="loading || !valid || !validLink" @click="emit('save',{...draft})">{{ t('app.save') }}</button>
      </template>
      <button v-else-if="config[mode].trim()" class="btn btn-primary" :disabled="!sql || !instance || !db" @click="instance && sql && emit('open',instance,db,sql)">{{ t("pro.open") }}</button>
    </template>
  </ToolDialog>
</template>
