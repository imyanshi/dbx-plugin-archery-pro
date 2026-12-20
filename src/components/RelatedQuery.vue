<script setup lang="ts">
import { computed, onMounted, ref, watch } from "vue";
import { t } from "../i18n";
import { sourceTable, sqlCopy } from "../lib/result-sql";
import { resourceNames } from "../lib/sql-completion";
import type { Cell, RelationRule, ResultSource } from "../types";
import ToolDialog from "./ToolDialog.vue";
import PickerSelect from "./PickerSelect.vue";

const props = defineProps<{ source: ResultSource; sourceField: string; cells: Cell[]; rules: RelationRule[]; error: string }>();
const emit = defineEmits<{
  close: []; copy: [sql: string]; open: [sql: string]; rules: [rules: RelationRule[]];
}>();
const { instanceName, instanceId, dbName, dbType } = props.source;
const origin = sourceTable(props.source) ?? "";
const target = instanceId == null ? null : { instance: { name: instanceName, id: instanceId, dbType }, dbName };
const saved = computed(() => props.rules.filter(rule => rule.instanceName === instanceName && rule.dbName === dbName &&
  rule.sourceTable === origin && rule.sourceField === props.sourceField));
const tables = ref<string[]>([]);
const fields = ref<string[]>([]);
const table = ref(saved.value[0]?.table ?? "");
const field = ref(saved.value[0]?.field ?? props.sourceField);
const loadingTables = ref(!!target);
const loadingFields = ref(false);
const ids = [...new Set(props.cells.filter(v => v != null && v !== ""))];
const { identifier, inCondition } = sqlCopy(dbType);
const valid = (value: string, options: string[]) => options.length ? options.includes(value) : /^[\p{L}\p{N}_$]+$/u.test(value);
const sql = computed(() => {
  if (loadingTables.value || loadingFields.value || !ids.length ||
    !valid(table.value, tables.value) || !valid(field.value, fields.value)) return "";
  return "SELECT *\nFROM " + identifier(table.value) + "\nWHERE " + inCondition(field.value, ids) + ";";
});
const exists = computed(() => saved.value.some(r => r.table === table.value && r.field === field.value));

function save() {
  emit("rules", [...props.rules, {
    instanceName, dbName, sourceTable: origin, sourceField: props.sourceField, table: table.value, field: field.value,
  }]);
}
function pick(name: string, column = props.sourceField) {
  table.value = name;
  field.value = column;
}
onMounted(async () => {
  if (!target) return;
  tables.value = await resourceNames(target).catch(() => []);
  loadingTables.value = false;
});
watch([table, loadingTables], async ([name, busy], _, invalidate) => {
  fields.value = [];
  loadingFields.value = false;
  if (!target || busy || !tables.value.includes(name)) return;
  let current = true;
  invalidate(() => current = false);
  loadingFields.value = true;
  const options: string[] = await resourceNames(target, name).catch(() => []);
  if (!current) return;
  fields.value = options;
  if (options.length && !options.includes(field.value)) field.value = "";
  loadingFields.value = false;
}, { immediate: true });
</script>

<template>
  <ToolDialog class="wb-related" :title="t('wb.related')" @close="$emit('close')">
    <div class="wb-line">
      <strong>{{ instanceName }} / {{ dbName }} / {{ origin ? origin + '.' : '' }}{{ props.sourceField }}</strong>
      <span class="subtle">{{ t("wb.validIds", { n: ids.length }) }}</span>
    </div>
    <div class="wb-rules" v-if="saved.length">
      <div v-for="rule in saved" :key="JSON.stringify([rule.table,rule.field])">
        <button class="rg-link" @click="pick(rule.table,rule.field)">{{ rule.table }}.{{ rule.field }}</button>
        <button class="rg-icon" :title="t('wb.remove')" @click="emit('rules',rules.filter(r => r !== rule))">×</button>
      </div>
    </div>
    <div class="wb-pair">
      <div>{{ t('wb.targetTable') }}
        <PickerSelect v-if="tables.length || loadingTables" :model-value="table" :options="tables"
          :loading="loadingTables" :placeholder="t('wb.targetTable')" @update:model-value="pick($event)" />
        <input v-else v-model.trim="table" class="form-control" />
      </div>
      <div>{{ t('wb.targetField') }}
        <PickerSelect v-if="fields.length || loadingFields" v-model="field" :options="fields"
          :loading="loadingFields" :placeholder="t('wb.targetField')" />
        <input v-else v-model.trim="field" class="form-control" :disabled="!table" />
      </div>
    </div>
    <div class="wb-line">
      <span v-if="!ids.length" class="wb-warn">{{ t('wb.noIds') }}</span>
      <span v-else-if="loadingTables || loadingFields">{{ t('app.loading') }}</span>
      <span v-else-if="!tables.length || (table && !fields.length)" class="subtle">{{ t("wb.manual") }}</span>
      <span v-else class="subtle">{{ t('wb.preview') }}</span>
      <button class="rg-link" :disabled="!sql || exists" @click="save">{{ t(exists ? 'wb.saved' : 'wb.save') }}</button>
    </div>
    <span v-if="error" class="wb-warn">{{ error }}</span>
    <pre v-if="sql">{{ sql }}</pre>
    <template #actions>
      <button class="btn" :disabled="!sql" @click="emit('copy',sql)">{{ t('wb.copy') }}</button>
      <button class="btn primary" :disabled="!sql" @click="emit('open',sql)">{{ t('wb.open') }}</button>
    </template>
  </ToolDialog>
</template>
