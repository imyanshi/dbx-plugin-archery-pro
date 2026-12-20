<script setup lang="ts">
import { computed, ref } from "vue";
import { t } from "../i18n";
import { readSheet, sheetSql, type SheetMode } from "../lib/sheet-sql";
import ToolDialog from "./ToolDialog.vue";

const props = defineProps<{ dbType: string }>();
defineEmits<{ close: []; copy: [sql: string]; insert: [sql: string] }>();
const input = ref("");
const header = ref(false);
const names = ref("");
const mode = ref<SheetMode>("IN");
const then = ref("");
const single = computed(() => readSheet(input.value)?.[0]?.length === 1);
const preview = computed(() => sheetSql(input.value, header.value, names.value, mode.value, props.dbType, then.value));
const sql = computed(() => typeof preview.value === "string" ? "" : preview.value.sql);
</script>

<template>
  <ToolDialog class="wb-sheet" :title="t('wb.sheet')" @close="$emit('close')">
    <div class="wb-line">
      <div class="wb-switch">
        <button v-for="opt in (['IN','WHERE','CASE WHEN'] as const)" :key="opt"
          :aria-pressed="mode === opt" @click="mode = opt">{{ opt }}</button>
      </div>
      <label><input type="checkbox" v-model="header" />{{ t("wb.header") }}</label>
    </div>
    <textarea v-model="input" autofocus class="form-control" :aria-label="t('wb.data')" :placeholder="t('wb.paste')" spellcheck="false" />
    <div v-if="!header || (mode === 'CASE WHEN' && single)" class="wb-pair">
      <label v-if="!header">{{ t("wb.fields") }}
        <input v-model="names" class="form-control" placeholder="order_no, status" />
      </label>
      <label v-if="mode === 'CASE WHEN' && single">THEN
        <input v-model="then" class="form-control" :placeholder="t('wb.then')" />
      </label>
    </div>
    <span class="subtle">{{ t("wb.asText") }} {{ mode === "CASE WHEN" && !single ? t("wb.case") : "" }}</span>
    <div v-if="typeof preview !== 'string'" class="wb-preview">
      <span>{{ t('wb.sheetCount', { count: preview.count, removed: preview.removed }) }}</span>
      <pre>{{ sql }}</pre>
    </div>
    <span v-else-if="input" class="wb-warn">{{ t("wb." + preview) }}</span>
    <template #actions>
      <button class="btn" :disabled="!sql" @click="$emit('insert', sql)">{{ t('wb.insert') }}</button>
      <button class="btn primary" :disabled="!sql" @click="$emit('copy',sql)">{{ t('wb.copy') }}</button>
    </template>
  </ToolDialog>
</template>
