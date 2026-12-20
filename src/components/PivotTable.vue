<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { t } from "../i18n";
import type { QueryResult } from "../types";
import { pivotRows } from "../lib/result-insights";
import { formatCell, toTsv } from "../lib/result";
import ToolDialog from "./ToolDialog.vue";
import KeyFields from "./KeyFields.vue";

const props = defineProps<{ result: QueryResult; indexes: number[]; limited: boolean }>();
const emit = defineEmits<{ close: []; copy: [text: string, label: string] }>();
const keys = ref<number[]>([]);
const measure = ref<number | null>(null);
const page = ref(0);
const size = 50;
const groups = computed(() => pivotRows(props.result.rows, props.indexes, keys.value, measure.value));
const labels = computed(() => {
  const names = keys.value.map(i => props.result.columns[i]);
  names.push(t("ix.total"));
  if (measure.value !== null) {
    const field = props.result.columns[measure.value];
    names.push(t("grid.numeric"), field + " · " + t("grid.sum"), field + " · " + t("grid.avg"));
  }
  return names;
});
watch(groups, () => page.value = 0);
function copy() {
  emit("copy", toTsv(labels.value, groups.value.map(row => row.map(formatCell))), t("ix.pivot"));
  emit("close");
}
</script>

<template>
  <ToolDialog class="ix-pivot" :title="t('ix.pivot')" @close="emit('close')">
    <KeyFields :fields="result.columns" :label="t('ix.group')" v-model="keys" />
    <div class="wb-line">
      <label>{{ t('ix.measure') }}
        <select v-model="measure" class="form-control">
          <option :value="null">{{ t("ix.onlyCount") }}</option>
          <option v-for="(col,i) in result.columns" :key="i" :value="i">{{ col }}</option>
        </select>
      </label>
      <span class="subtle">{{ t("ix.groups", {n:indexes.length, g:groups.length}) }}</span>
    </div>
    <span v-if="limited" class="wb-warn">{{ t('ix.limit') }}</span>
    <div class="ix-summary" v-if="groups.length">
      <table class="data-table">
        <thead><tr><th v-for="(label,i) in labels" :key="i">{{ label }}</th></tr></thead>
        <tbody>
          <tr v-for="(row,i) in groups.slice(page * size, (page + 1) * size)" :key="i">
            <td v-for="(value,j) in row" :key="j" :class="{ null: value == null }" :title="formatCell(value)">
              {{ value === '' ? t('grid.blank') : value === 'NULL' ? '"NULL"' : formatCell(value) }}
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <span v-if="measure !== null" class="subtle">{{ t("ix.numbers") }}</span>
    <template #actions>
      <template v-if="groups.length > size">
        <button class="btn" :disabled="!page" @click="page--">{{ t("result.prev") }}</button>
        <span>{{ page+1 }} / {{ Math.ceil(groups.length/size) }}</span>
        <button class="btn" :disabled="(page+1)*size >= groups.length" @click="page++">{{ t("result.next") }}</button>
      </template>
      <span class="spacer" />
      <button class="btn primary" :disabled="!groups.length" @click="copy">{{ t('ix.copyPivot') }}</button>
    </template>
  </ToolDialog>
</template>
