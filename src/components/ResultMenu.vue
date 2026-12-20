<script setup lang="ts">
import { computed, nextTick, ref } from "vue";
import { t } from "../i18n";
import { formatCell, toTsv, excelCell, excelTsv } from "../lib/result";
import { blockJson, sourceTable, sqlCopy, type CopyBlock } from "../lib/result-sql";
import type { Cell, ResultSource } from "../types";
import ResultPopover from "./ResultPopover.vue";
import NavIcon from "./NavIcon.vue";

const props = defineProps<{
  excelText: boolean;
  x: number; y: number; block: CopyBlock; field: number; value: Cell;
  pinned: boolean; canHide: boolean; source?: ResultSource;
}>();
const emit = defineEmits<{
  close: [];
  repair: []; trace: [id: string]; mask: [];
  copy: [text: string, label: string];
  related: [field: string, cells: Cell[]];
  action: [kind: "only" | "exclude" | "pin" | "hide" | "row" | "content"];
}>();
const sql = sqlCopy(props.source?.dbType ?? "");
const inserting = ref(false);
const table = ref("");
const target = ref<HTMLInputElement>();
const col = computed(() => props.block.columns[props.field]);
const ambiguous = computed(() => new Set(props.block.columns).size !== props.block.columns.length);
const validTable = computed(() => table.value.trim().split(".").every(name => /^[\p{L}\p{N}_$]+$/u.test(name.trim())));
const insert = computed(() => validTable.value ? sql.insert(table.value.trim(), props.block) : "");

function copy(text: string, label: string) {
  emit("copy", text, t("grid." + label));
  emit("close");
}
function range(header: boolean) {
  const { columns, rows } = props.block;
  copy((props.excelText ? excelTsv : toTsv)(header ? columns : null, rows.map(row => row.map(formatCell))), header ? "copyNames" : "copyRange");
}
function requestTable() {
  table.value = (props.source && sourceTable(props.source)) || "";
  inserting.value = true;
  nextTick(() => target.value?.focus());
}
</script>

<template>
  <ResultPopover v-if="!inserting" :x="x" :y="y" :label="col" menu @close="emit('close')">
    <div class="rg-context" @mousedown.prevent>
      <div class="rg-context-label"><strong>{{ col }}</strong><span>{{ block.rows.length }} × {{ block.columns.length }}</span></div>
      <button role="menuitem" @click="copy(excelText ? excelCell(value) : formatCell(value),'cell')"><NavIcon name="copy" :size="14" />{{ t("grid.cell") }}</button>
      <button role="menuitem" @click="range(false)">{{ t("grid.copyRange") }}</button>
      <button role="menuitem" @click="range(true)">{{ t("grid.copyNames") }}</button>
      <button role="menuitem" :title="t('pro.maskHint')" @click="emit('mask');emit('close')">{{ t("pro.mask") }}</button>
      <hr />
      <button v-if="source" role="menuitem" @click="emit('repair')">{{ t("pro.repair") }}…</button>
      <button v-if="value!=null" role="menuitem" @click="emit('trace',String(value).trim());emit('close')">{{ t("pro.trace") }}…</button>
      <button v-if="source" role="menuitem" @click="emit('related',col,block.rows.map(row => row[field])); emit('close')">
        <NavIcon name="search" :size="14" />{{ t("wb.related") }}…
      </button>
      <button role="menuitem" @click="copy(sql.inCondition(col, block.rows.map(row => row[field])),'in')">{{ t("grid.in") }}</button>
      <button role="menuitem" :disabled="ambiguous" :title="ambiguous ? t('grid.duplicate') : ''" @click="copy(sql.where(block),'where')">{{ t("grid.where") }}</button>
      <button role="menuitem" @click="copy(blockJson(block),'json')">{{ t("grid.json") }}</button>
      <button role="menuitem" :disabled="ambiguous" :title="ambiguous ? t('grid.duplicate') : ''" @click="requestTable">{{ t("grid.insert") }}…</button>
      <hr />
      <button role="menuitem" @click="emit('action','only')"><NavIcon name="filter" :size="14" />{{ t("grid.only") }}</button>
      <button role="menuitem" @click="emit('action','exclude')">{{ t("grid.excludeValue") }}</button>
      <button role="menuitem" @click="emit('action','pin')"><NavIcon name="pin" :size="14" />{{ t(pinned ? 'grid.unpin' : 'grid.pin') }}</button>
      <button role="menuitem" :disabled="!canHide" @click="emit('action','hide')">{{ t("grid.hide") }}</button>
      <hr />
      <button role="menuitem" @click="emit('action','row')"><NavIcon name="table" :size="14" />{{ t("grid.row") }}</button>
      <button role="menuitem" @click="emit('action','content')">{{ t("grid.content") }}</button>
    </div>
  </ResultPopover>
  <Teleport v-else to="body">
    <div class="modal-mask" @click.self="emit('close')" @keydown.stop @keydown.esc="emit('close')">
      <form class="modal rg-insert" role="dialog" :aria-label="t('grid.insert')" @submit.prevent="validTable && copy(insert,'insert')">
        <header class="modal-head">{{ t("grid.insert") }}
          <button type="button" class="modal-close" :aria-label="t('app.close')" @click="emit('close')">×</button>
        </header>
        <div class="modal-body">
          <label>{{ t("grid.target") }}<input ref="target" v-model="table" placeholder="schema.table" /></label>
          <pre class="rg-content">{{ insert || t("grid.tableHint") }}</pre>
          <button class="btn primary" type="submit" :disabled="!validTable">{{ t("grid.insert") }}</button>
        </div>
      </form>
    </div>
  </Teleport>
</template>
