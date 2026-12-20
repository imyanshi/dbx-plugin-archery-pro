<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from "vue";
import JsonTree from "./JsonTree.vue";
import { t } from "../i18n";
import { formatCell, highlightSegments } from "../lib/result";
import { prettyJson } from "../lib/result-tools";
import { prettyXml } from "../lib/content-view";
import type { QueryResult } from "../types";
import NavIcon from "./NavIcon.vue";

const props = defineProps<{ result: QueryResult; row: number; column?: number; notes?: string[]; status?: string }>();
const emit = defineEmits<{ close: []; copy: [text: string, label: string] }>();
const column = ref(props.column);
const fields = ref("");
const query = ref("");
const active = ref(0);
const view = ref<"raw" | "pretty" | "tree">("pretty");
const wrap = ref(true);
const dialog = ref<HTMLElement>();
const content = ref<HTMLElement>();
const search = ref<HTMLInputElement>();
const row = computed(() => props.result.rows[props.row]);
const raw = computed(() => column.value == null ? "" : formatCell(row.value[column.value]));
const json = computed(() => prettyJson(raw.value));
const formatted = computed(() => json.value ?? prettyXml(raw.value));
const displayed = computed(() => view.value === "raw" ? raw.value : formatted.value ?? raw.value);
const parts = computed(() => highlightSegments(displayed.value, query.value));
const total = computed(() => parts.value.filter(part => part.match).length);
const list = computed(() => {
  const needle = fields.value.trim().toLowerCase();
  return props.result.columns.map((name, i) => ({
    name, i, note: props.notes?.[i], type: props.result.columnTypes?.[i], text: formatCell(row.value[i]),
  })).filter(item => [item.name, item.note, item.text].some(v => v?.toLowerCase().includes(needle)));
});

async function showMatch(delta: number) {
  await nextTick();
  const marks = content.value?.querySelectorAll("mark");
  if (!marks?.length) return;
  marks[active.value]?.classList.remove("current");
  active.value = (active.value + delta + marks.length) % marks.length;
  marks[active.value].classList.add("current");
  marks[active.value].scrollIntoView({ block: "center" });
}

watch(parts, () => {
  content.value?.querySelector("mark.current")?.classList.remove("current");
  active.value = 0;
  void showMatch(0);
});
watch(column, () => {
  query.value = "";
  view.value = "pretty";
});

function key(event: KeyboardEvent) {
  if (event.key === "Escape") emit("close");
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "f") {
    event.preventDefault();
    search.value?.focus();
  }
}
onMounted(() => {
  dialog.value?.focus();
});
</script>

<template>
  <Teleport to="body">
    <div class="modal-mask" @click.self="emit('close')" @keydown.stop="key">
      <section class="modal rg-inspector" ref="dialog" tabindex="-1" role="dialog" aria-modal="true"
        :aria-label="t(column == null ? 'grid.row' : 'grid.content')">
        <div class="modal-head">
          <div>
            <button v-if="column != null && props.column == null" class="rg-link" @click="column = undefined">‹ {{ t("grid.row") }}</button>
            <strong>{{ column == null ? t("grid.row") : result.columns[column] }}</strong>
            <span class="subtle"> · {{ t("result.originalRow", { n: props.row + 1 }) }}</span>
          </div>
          <button class="modal-close" :aria-label="t('app.close')" @click="emit('close')">×</button>
        </div>
        <template v-if="column == null">
          <div class="rg-inspector-tools">
            <input ref="search" v-model="fields" type="search" class="form-control" :placeholder="t('grid.findField')" />
            <span class="subtle">{{ status }}</span>
          </div>
          <div class="rg-fields">
            <div v-for="field in list" :key="field.i" class="rg-field">
              <div><strong>{{ field.name }}</strong> <small>{{ field.type }}</small>
                <div v-if="field.note" class="subtle">{{ field.note }}</div>
              </div>
              <button class="rg-value" :title="t('grid.content')" @click="column = field.i">{{ field.text }}</button>
              <button class="rg-icon" :aria-label="t('app.copy') + ' ' + field.name" @click="emit('copy',field.text,field.name)">
                <NavIcon name="copy" :size="14" />
              </button>
            </div>
            <div v-if="!list.length" class="empty">{{ t("app.empty") }}</div>
          </div>
        </template>
        <template v-else>
          <div class="rg-inspector-tools">
            <input ref="search" v-model="query" type="search" class="form-control" :placeholder="t('grid.findText')" @keydown.enter.prevent="showMatch($event.shiftKey ? -1 : 1)" />
            <template v-if="query">
              <span class="subtle">{{ total ? active + 1 : 0 }} / {{ total }}</span>
              <button class="rg-icon" :disabled="!total" :title="t('result.prev')" @click="showMatch(-1)">↑</button>
              <button class="rg-icon" :disabled="!total" :title="t('result.next')" @click="showMatch(1)">↓</button>
            </template>
            <span class="spacer"></span>
            <div v-if="formatted != null" class="rg-format">
              <button :aria-pressed="view === 'raw'" @click="view = 'raw'">{{ t("grid.raw") }}</button>
              <button :aria-pressed="view === 'pretty' || (view === 'tree' && !!query)" @click="view = 'pretty'">{{ t(json ? "grid.pretty" : "ix.xml") }}</button>
              <button v-if="json" :aria-pressed="view === 'tree' && !query" @click="view = 'tree'; query = ''">{{ t("ix.tree") }}</button>
            </div>
            <label><input type="checkbox" v-model="wrap" /> {{ t("ix.wrap") }}</label>
            <button class="btn primary" @click="emit('copy', displayed, result.columns[column])">
              <NavIcon name="copy" :size="13" />{{ t("app.copy") }}
            </button>
          </div>
          <JsonTree v-if="view === 'tree' && json && !query" :text="json" :wrap="wrap" />
          <pre v-else ref="content" class="rg-content" :class="{ 'ix-nowrap': !wrap }"><template v-for="(part, i) in parts" :key="i"><mark v-if="part.match" class="result-match">{{ part.text }}</mark><template v-else>{{ part.text }}</template></template></pre>
        </template>
      </section>
    </div>
  </Teleport>
</template>
