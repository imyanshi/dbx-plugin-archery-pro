<script setup lang="ts">
import { MAX_SNAPSHOT, readSnapshot } from "../lib/snapshot";
import { computed, ref, shallowRef, watch } from "vue";
import { t } from "../i18n";
import { compareResults, type RowDiff } from "../lib/result-analysis";
import type { Cell, QueryResult } from "../types";
import ToolDialog from "./ToolDialog.vue";
import KeyFields from "./KeyFields.vue";

interface Choice {
  label: string; result: QueryResult; limit: number; environment: string; sql: string; at?: string;
}
const props = defineProps<{ options: Choice[]; selected: number }>();
defineEmits<{ close: [] }>();
const options = shallowRef(props.options);
const to = ref(props.selected < 0 ? props.options.length - 1 : props.selected);
const current = options.value[to.value];
const other = options.value.findIndex(item => item.environment && item.environment !== current.environment && item.sql === current.sql);
const from = ref(other >= 0 ? other : to.value ? to.value - 1 : Math.min(1, options.value.length - 1));
const left = computed(() => options.value[from.value]);
const right = computed(() => options.value[to.value]);
const error = ref("");
async function importFile(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  if (!file) return;
  input.value = "";
  error.value = "";
  if (file.size > MAX_SNAPSHOT) { error.value = t("ix.size"); return; }
  try {
    const panel = readSnapshot(await file.text(), 1, t("ix.snapshot"));
    if (!panel?.result) throw new Error();
    options.value = [...options.value, {
      label: panel.title + " · " + file.name, result: panel.result, limit: panel.limitNum,
      environment: file.name, at: panel.snapshotAt, sql: "",
    }];
    from.value = options.value.length - 1;
  } catch { error.value = t("ix.badFile"); }
}
const common = computed(() => left.value.result.columns.filter(c => right.value.result.columns.includes(c)));
const keys = ref<number[]>([]);
const only = ref(true);
const page = ref(0);
const size = 30;
watch(common, fields => {
  const id = fields.findIndex(name => name.toLowerCase() === "id");
  keys.value = id === -1 || !left.value.sql || !right.value.sql || left.value.environment !== right.value.environment ? [] : [id];
}, { immediate: true });
const result = computed(() => from.value === to.value ? "pickTwo" :
  compareResults(left.value.result, right.value.result, keys.value.map(i => common.value[i])));
const data = computed(() => typeof result.value === "string" ? null : result.value);
const limited = computed(() => [left.value, right.value].some(opt => opt.limit > 0 && opt.result.rows.length >= opt.limit));
const rows = computed(() => data.value?.rows.filter(row => !only.value || row.kind !== "same") ?? []);
watch(rows, () => page.value = 0);
function values(row: RowDiff) {
  if (row.kind === "same") return [];
  return data.value!.fields.map(f => ({
    name: f.name, a: row.before?.[f.left], b: row.after?.[f.right],
  })).filter(f => f.a !== f.b);
}
function display(value: Cell | undefined) {
  if (value === undefined) return "—";
  if (value === null) return "NULL";
  return typeof value === "string" ? JSON.stringify(value) : String(value);
}
</script>

<template>
  <ToolDialog class="wb-compare" :title="t('wb.compare')" @close="$emit('close')">
    <div class="wb-line">
      <span class="subtle">{{ t("pro.envHint") }}</span>
      <label class="btn btn-default btn-xs">{{ t("pro.load") }}<input type="file" hidden accept=".json" @change="importFile" /></label>
      <span class="wb-warn" v-if="error">{{ error }}</span>
    </div>
    <div class="wb-pair">
      <label>{{ t('wb.before') }}
        <select v-model="from" class="form-control">
          <option v-for="(opt,i) in options" :key="i" :value="i">{{ opt.label }}</option>
        </select>
        <span>{{ left.environment || t("pro.snapshot") }} · {{ left.at ? new Date(left.at).toLocaleString() : "—" }}</span>
      </label>
      <label>{{ t('wb.after') }}
        <select v-model="to" class="form-control">
          <option v-for="(opt,i) in options" :key="i" :value="i">{{ opt.label }}</option>
        </select>
        <span>{{ right.environment || t("pro.snapshot") }} · {{ right.at ? new Date(right.at).toLocaleString() : "—" }}</span>
      </label>
    </div>
    <span class="subtle">{{ t("wb.scope") }} <span v-if="limited" class="wb-warn">{{ t("wb.limit") }}</span></span>
    <span v-if="!keys.length && left.environment !== right.environment" class="subtle">{{ t("pro.useKey") }}</span>
    <KeyFields :key="from + ':' + to" v-model="keys" :fields="common" :label="t('wb.keys')" />
    <span v-if="!data" class="wb-warn">{{ t('wb.' + result) }}</span>
    <template v-else>
      <div class="wb-line">
        <div class="wb-totals">
          <span v-for="(n, kind) in data.counts" :key="kind" :class="kind">{{ t('wb.' + kind) }} <b>{{ n }}</b></span>
        </div>
        <label><input type="checkbox" v-model="only" />{{ t("wb.diffOnly") }}</label>
      </div>
      <div class="wb-diffs" :key="page">
        <article v-for="(row, i) in rows.slice(page * size, (page + 1) * size)" :key="i">
          <div class="wb-key">
            <strong :class="row.kind">{{ t('wb.' + row.kind) }}</strong>
            <code v-for="(v,j) in row.key" :key="j">{{ common[keys[j]] }} = {{ display(v) }}</code>
          </div>
          <div v-for="field in values(row)" :key="field.name" class="wb-diff">
            <code>{{ field.name }}</code>
            <code class="removed">{{ display(field.a) }}</code>
            <span>→</span>
            <code class="added">{{ display(field.b) }}</code>
          </div>
        </article>
        <div v-if="!rows.length" class="subtle">{{ t("wb.noDiff") }}</div>
      </div>
    </template>
    <template #actions v-if="rows.length > size">
      <button class="btn" :disabled="!page" @click="page--">{{ t("result.prev") }}</button>
      <span>{{ page+1 }} / {{ Math.ceil(rows.length / size) }}</span>
      <button class="btn" :disabled="(page+1)*size >= rows.length" @click="page++">{{ t("result.next") }}</button>
    </template>
  </ToolDialog>
</template>
