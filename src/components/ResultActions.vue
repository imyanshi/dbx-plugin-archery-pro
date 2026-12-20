<script setup lang="ts">
import { computed, ref, shallowRef } from "vue";
import { rowDensities, type QueryTab, type ResultPanelTab, type RowDensity } from "../types";
import { t } from "../i18n";
import NavIcon from "./NavIcon.vue";
import ResultPopover from "./ResultPopover.vue";
import ToolDialog from "./ToolDialog.vue";
import ResultSnapshot from "./ResultSnapshot.vue";
import SheetSql from "./SheetSql.vue";
import CompareResults from "./CompareResults.vue";

const props = defineProps<{
  tabs: QueryTab[];
  density: RowDensity;
  canPivot: boolean;
  active: ResultPanelTab | null;
  dbType: string;
  nextIndex: number;
  tabLabel: (tab: QueryTab) => string;
  panelLabel: (panel: ResultPanelTab) => string;
}>();
const emit = defineEmits<{
  "update:density": [value: RowDensity];
  pivot: [];
  duplicates: [];
  restored: [panel: ResultPanelTab]; saved: [path: string];
  insert: [sql: string]; copy: [sql: string, label: string]; duplicate: [panel: ResultPanelTab];
}>();
const moreButton = ref<HTMLButtonElement>();
const mode = ref<"tools" | "menu" | "rename" | "sql" | "sheet" | "compare" | "snapshot">();
const focus = shallowRef<ResultPanelTab>();
const name = ref("");
const x = ref(0);
const y = ref(0);
const options = computed(() => props.tabs.flatMap((tab, at) => tab.panels.flatMap(panel => {
  if (panel.kind !== "result" || !panel.result?.columns.length) return [];
  const source = panel.source;
  const db = source ? source.instanceName + "/" + source.dbName : "";
  return [{
    label: (at + 1) + ". " + props.tabLabel(tab) + " / " + props.panelLabel(panel) + (panel.title ? " · #" + panel.index : "") + " · " + db,
    environment: db, sql: panel.sql, at: source?.executedAt ?? panel.snapshotAt,
    result: panel.result, limit: panel.limitNum, panel,
  }];
})));
const canCompare = computed(() => options.value.length > 0);
// 其他编辑器的异步查询返回时，不改变已经打开的对比双方。
const snapshot = shallowRef<typeof options.value>([]);

function menu(panel: ResultPanelTab, event: MouseEvent) {
  event.preventDefault();
  x.value = event.clientX;
  y.value = event.clientY;
  focus.value = panel;
  mode.value = "menu";
}
function toggleTools() {
  if (mode.value === "tools") return close();
  const rect = moreButton.value!.getBoundingClientRect();
  x.value = rect.right - 222;
  y.value = rect.bottom + 4;
  focus.value = props.active ?? undefined;
  mode.value = "tools";
}
function rename(panel: ResultPanelTab) {
  focus.value = panel;
  name.value = props.panelLabel(panel);
  mode.value = "rename";
}
function save() {
  if (focus.value) focus.value.title = name.value.trim();
  close();
}
function compare(panel: ResultPanelTab | null) {
  focus.value = panel ?? undefined;
  snapshot.value = options.value;
  mode.value = "compare";
}
function close() {
  snapshot.value = [];
  mode.value = undefined;
  focus.value = undefined;
}
function copy(sql: string) {
  emit("copy", sql, "SQL");
  close();
}
defineExpose({ menu, rename });
</script>

<template>
  <button ref="moreButton" class="wb-action wb-more" aria-haspopup="menu"
    :aria-expanded="mode === 'tools'" @click="toggleTools">
    {{ t("layout.more") }} <NavIcon name="chevron" class="menu-caret" :size="12" />
  </button>
  <ResultPopover v-if="mode === 'tools' || mode === 'menu'" :anchor="mode === 'tools' ? moreButton : undefined"
    :x="x" :y="y" :label="t(mode === 'tools' ? 'layout.tools' : 'wb.more')" menu @close="close">
    <div class="rg-context">
      <template v-if="mode === 'tools'">
        <div class="density-choice" role="group" :aria-label="t('layout.density')">
          <span>{{ t("layout.density") }}</span>
          <button v-for="value in rowDensities" :key="value" :aria-pressed="density === value"
            @click="emit('update:density', value); close()">{{ t('layout.' + value) }}</button>
        </div>
        <hr />
        <button role="menuitem" @click="mode = 'sheet'">{{ t('wb.sheet') }}</button>
        <button role="menuitem" @click="mode = 'snapshot'">{{ t("ix.snapshot") }}</button>
        <button role="menuitem" :disabled="!canCompare" :title="t(canCompare ? 'wb.compare' : 'wb.needTwo')"
          @click="compare(active)">{{ t('wb.compare') }} · {{ t('pro.env') }}</button>
        <button role="menuitem" :disabled="!canPivot" @click="close(); emit('pivot')">{{ t("ix.pivot") }}</button>
        <button role="menuitem" :disabled="!active?.result?.columns.length" @click="close(); emit('duplicates')">{{ t("wb.duplicates") }}</button>
        <hr v-if="focus" />
      </template>
      <div v-else-if="focus" class="rg-context-label"><strong>{{ panelLabel(focus) }}</strong></div>
      <template v-if="focus">
        <button role="menuitem" @click="rename(focus)">{{ t("wb.rename") }}</button>
        <button role="menuitem" :disabled="focus.running" @click="focus.locked = !focus.locked; close()">
          {{ t(focus.locked ? 'wb.unlock' : 'wb.lock') }}
        </button>
        <button role="menuitem" :disabled="focus.running" @click="emit('duplicate',focus); close()">{{ t("wb.clone") }}</button>
        <button role="menuitem" :disabled="!focus.sql" @click="mode = 'sql'">{{ t("wb.sql") }}</button>
        <template v-if="mode === 'menu'">
          <hr />
          <button role="menuitem" :disabled="!canCompare || !focus.result?.columns.length" @click="compare(focus)">{{ t("wb.compare") }}</button>
        </template>
      </template>
    </div>
  </ResultPopover>
  <ToolDialog v-if="mode === 'rename'" :title="t('wb.rename')" @close="close">
    <input v-model="name" class="form-control" autofocus maxlength="60" :aria-label="t('wb.rename')"
      @focus="($event.target as HTMLInputElement).select()" @keydown.enter.prevent="save" />
    <template #actions><button class="btn primary" @click="save">{{ t("app.save") }}</button></template>
  </ToolDialog>
  <ToolDialog v-if="mode === 'sql' && focus" :title="t('wb.sql') + ' · ' + panelLabel(focus)" @close="close">
    <div v-if="focus.source">{{ focus.source.instanceName }} / {{ focus.source.dbName }}</div>
    <pre>{{ focus.sql }}</pre>
    <template #actions><button class="btn primary" @click="copy(focus.sql)">{{ t("wb.copy") }}</button></template>
  </ToolDialog>
  <ResultSnapshot v-if="mode === 'snapshot'" :panel="active" :label="active ? panelLabel(active) : ''"
    :index="nextIndex" @close="close" @restored="panel => emit('restored',panel)" @saved="path => emit('saved',path)" />
  <SheetSql v-if="mode === 'sheet'" :db-type="dbType" @close="close" @insert="sql => { close(); emit('insert',sql) }" @copy="copy" />
  <CompareResults v-if="mode === 'compare'" :options="snapshot" :selected="snapshot.findIndex(opt => opt.panel === focus)" @close="close" />
</template>
