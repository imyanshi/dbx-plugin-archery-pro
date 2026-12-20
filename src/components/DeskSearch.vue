<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from "vue";
import { archeryApi } from "../api";
import { t } from "../i18n";
import { describeError } from "../lib/errors";
import { fieldDetails, listSqlTables, type FieldInfo } from "../lib/sql-completion";
import { sqlCopy } from "../lib/result-sql";
import type { InstanceItem, QueryLogRow } from "../types";
import ToolDialog from "./ToolDialog.vue";

const props = defineProps<{ instances: InstanceItem[]; instance?: InstanceItem; db: string; table?: string }>();
const emit = defineEmits<{ close: []; history: [row: QueryLogRow]; open: [instance: InstanceItem, db: string, sql: string] }>();
const instance = ref(props.instance);
const db = ref(props.db);
const table = ref(props.table);
const term = ref("");
const matches = (value: string) => value.toLowerCase().includes(term.value.trim().toLowerCase());
const databases = ref<string[]>([]);
const tables = ref<string[]>([]);
const fields = ref<FieldInfo[]>([]);
const history = ref<QueryLogRow[]>([]);
const hits = ref<{ table: string; field: FieldInfo }[]>([]);
const chosen = ref<string[]>([]);
const count = ref(false);
const error = ref("");
const busy = ref(false);
const scanning = ref(false);
const scanned = ref(0);
let version = 0;
let timer: ReturnType<typeof setTimeout>;
function stop() { version++; scanning.value = false; clearTimeout(timer); }
onBeforeUnmount(stop);

watch([instance, db, table], async () => {
  stop();
  const id = version;
  const current = instance.value;
  error.value = "";
  fields.value = [];
  hits.value = [];
  count.value = false;
  busy.value = true;
  try {
    if (!current) return;
    const target = { instance: current, dbName: db.value };
    if (db.value && !table.value && !databases.value.length) {
      void archeryApi.resources({ instanceName: current.name, instanceId: current.id, resourceType: "database" })
        .then(rows => { if (id === version) databases.value = rows.map(row => row.name); })
        .catch(e => { if (id === version) error.value = describeError(e); });
    }
    if (table.value) {
      const rows = await fieldDetails(target, table.value);
      if (id === version) fields.value = rows;
    } else if (db.value) {
      const rows = await listSqlTables(target);
      if (id === version) tables.value = rows;
    } else {
      const rows = await archeryApi.resources({ instanceName: current.name, instanceId: current.id, resourceType: "database" });
      if (id === version) databases.value = rows.map(row => row.name);
    }
  } catch (e) {
    if (id === version) error.value = describeError(e);
  } finally {
    if (id === version) busy.value = false;
  }
}, { immediate: true });

watch([term, table], () => {
  clearTimeout(timer);
  if (scanning.value) stop();
  hits.value = [];
  scanned.value = 0;
  history.value = [];
  const search = term.value.trim();
  if (!search || table.value) return;
  timer = setTimeout(async () => {
    try {
      const page = await archeryApi.queryLogs({ limit: 15, search });
      if (term.value.trim() === search) history.value = page.rows;
    } catch (e) {
      if (term.value.trim() === search) error.value = describeError(e);
    }
  }, 300);
}, { immediate: true });

async function scan() {
  if (!instance.value || !db.value) return;
  const target = { instance: instance.value, dbName: db.value };
  const id = ++version;
  hits.value = [];
  scanned.value = 0;
  scanning.value = true;
  error.value = "";
  for (const name of tables.value) {
    const columns = await fieldDetails(target, name);
    if (id !== version) return;
    if (!columns.length) error.value = t("pro.partial");
    for (const field of columns) {
      if (matches(field.name + " " + field.note)) hits.value.push({ table: name, field });
    }
    scanned.value++;
  }
  scanning.value = false;
}

function choose(item?: InstanceItem, database = "", name = "", field = "") {
  chosen.value = field ? [field] : [];
  instance.value = item;
  db.value = database;
  table.value = name;
  if (!database) databases.value = [];
  if (!name) tables.value = [];
  term.value = "";
}
const sql = computed(() => {
  if (!table.value || !instance.value) return "";
  const { identifier } = sqlCopy(instance.value.dbType);
  const list = count.value ? "COUNT(*)" : chosen.value.map(identifier).join(", ") || "*";
  return "SELECT " + list + " FROM " + identifier(table.value) + ";";
});
const options = computed(() => [
  ...props.instances.filter(i => matches(i.name) && (term.value || !instance.value))
    .map(i => ({ type: "app.instances", name: i.name, pick: () => choose(i) })),
  ...databases.value.filter(n => matches(n) && (term.value || !db.value))
    .map(n => ({ type: "pro.db", name: n, pick: () => choose(instance.value,n) })),
  ...tables.value.filter(matches).map(n => ({ type: "pro.table", name: n, pick: () => choose(instance.value,db.value,n) })),
  ...hits.value.map(h => ({ type: "pro.field", name: h.table + "." + h.field.name + " " + h.field.note,
    pick: () => { choose(instance.value,db.value,h.table,h.field.name); } })),
]);
</script>
<template>
  <ToolDialog class="pro-search" :title="t(table ? 'pro.generate' : 'pro.search')" @close="emit('close')">
    <div class="pro-row">
      <button class="wb-action" @click="choose()">{{ t('app.instances') }}</button>
      <template v-if="instance">/ <button class="wb-action" @click="choose(instance)">{{ instance.name }}</button></template>
      <template v-if="db">/ <button class="wb-action" @click="choose(instance,db)">{{ db }}</button></template>
      <strong v-if="table">/ {{ table }}</strong>
    </div>
    <input v-model="term" class="form-control" autofocus :placeholder="t(table ? 'pro.columns' : 'pro.scope')"
      @keydown.enter="!table && options[0]?.pick()" />
    <span v-if="busy" class="subtle">{{ t('app.loading') }}</span>
    <span v-if="error" style="color:var(--warn)">{{ error }}</span>
    <template v-if="table">
      <div class="pro-row">
        <button class="wb-action" :aria-pressed="!count && !chosen.length" @click="count=false;chosen=[]">SELECT *</button>
        <button class="wb-action" :aria-pressed="count" @click="count=true">COUNT(*)</button>
        <span class="subtle">{{ t("pro.columns") }} · {{ chosen.length }}</span>
      </div>
      <div class="pro-list">
        <label v-for="f in fields.filter(f => matches(f.name + ' ' + f.note))" :key="f.name">
          <input type="checkbox" v-model="chosen" :value="f.name" @change="count=false" /> {{ f.name }}
          <span class="subtle">{{ f.type }} {{ f.note }}</span>
        </label>
        <span v-if="!fields.length && !busy">{{ t('pro.noFields') }}</span>
      </div>
      <pre>{{ sql }}</pre>
    </template>
    <template v-else>
      <div class="pro-row" v-if="term.trim() && db && !busy">
        <button class="btn btn-default btn-xs" @click="scanning ? stop() : scan()">{{ t(scanning ? "pro.cancel" : "pro.scan") }}</button>
        <span class="subtle">{{ scanned }} / {{ tables.length }}</span>
      </div>
      <div class="pro-list">
        <button v-for="item in options" :key="item.type+item.name" @click="item.pick()">
          <small>{{ t(item.type) }}</small>{{ item.name }}
        </button>
        <button v-for="row in history" :key="row.id" @click="emit('history', row)">
          <small>{{ t("pro.history") }}</small><span>{{ row.instanceName }}/{{ row.dbName }} · {{ row.sql }}</span>
        </button>
        <span v-if="!options.length && !history.length && !busy" class="subtle">{{ t("pro.none") }}</span>
      </div>
    </template>
    <template #actions v-if="instance && table">
      <button class="btn btn-primary" @click="emit('open',instance,db,sql)">{{ t('pro.open') }}</button>
    </template>
  </ToolDialog>
</template>
