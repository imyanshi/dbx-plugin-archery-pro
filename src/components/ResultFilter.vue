<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { t } from "../i18n";
import { formatCell } from "../lib/result";
import { validRange, type ColumnFilter } from "../lib/result-tools";
import type { Cell } from "../types";
import NavIcon from "./NavIcon.vue";

const props = defineProps<{
  name: string;
  values: Cell[];
  filter?: ColumnFilter;
  pinned: boolean;
}>();
const emit = defineEmits<{ apply: [filter?: ColumnFilter]; pin: []; close: [] }>();
const initial = props.filter;
const mode = ref<ColumnFilter["mode"]>(initial?.mode ?? "values");
const text = ref(initial && "text" in initial ? initial.text : "");
const min = ref(initial?.mode === "range" ? initial.min : "");
const max = ref(initial?.mode === "range" ? initial.max : "");
const query = ref("");
const options = new Set(props.values);
const selected = ref(new Set<Cell>(initial && "values" in initial ? initial.values : options));
for (const v of selected.value) options.add(v);
const limit = ref(150);
watch(query, () => limit.value = 150);
const matches = computed(() => {
  const needle = query.value.toLowerCase();
  return [...options].filter(v => formatCell(v).toLowerCase().includes(needle));
});
const valid = computed(() => {
  if (mode.value === "range") return validRange(min.value, max.value);
  if (mode.value === "values" || mode.value === "exclude") return selected.value.size > 0;
  if (mode.value === "contains" || mode.value === "equals") return text.value.length > 0;
  return true;
});

function apply(): void {
  if (!valid.value) return;
  const kind = mode.value;
  switch (kind) {
    case "values":
    case "exclude":
      if (kind === "values" && selected.value.size === options.size && !initial) emit("apply");
      else emit("apply", { mode: kind, values: new Set(selected.value) });
      break;
    case "range":
      emit("apply", { mode: kind, min: min.value.trim(), max: max.value.trim() });
      break;
    case "contains":
    case "equals":
      emit("apply", { mode: kind, text: text.value });
      break;
    default:
      emit("apply", { mode: kind });
  }
}
</script>

<template>
  <form class="rg-filter" @submit.prevent="apply">
    <header><strong :title="name">{{ name }}</strong>
      <button type="button" class="rg-icon" :aria-label="t('app.close')" @click="emit('close')"><NavIcon name="close" :size="13" /></button>
    </header>
    <button type="button" class="rg-link rg-pin" @click="emit('pin')">
      <NavIcon name="pin" :size="14" />{{ t(pinned ? 'grid.unpin' : 'grid.pin') }}
    </button>
    <select v-model="mode" class="form-control" :aria-label="t('grid.mode')">
      <option v-for="key in ['values', 'exclude', 'contains', 'equals', 'empty', 'filled', 'null', 'range']"
        :key="key" :value="key">{{ t('grid.' + key) }}</option>
    </select>
    <template v-if="mode === 'values' || mode === 'exclude'">
      <input v-model="query" class="form-control" type="search" :placeholder="t('grid.findValue')" />
      <div class="rg-checks">
        <button type="button" class="rg-link" @click="selected = new Set(matches)">{{ t(query ? 'grid.onlyMatches' : 'grid.all') }}</button>
        <button type="button" class="rg-link" @click="selected.clear()">{{ t('grid.none') }}</button>
        <span>{{ selected.size }} / {{ options.size }}</span>
      </div>
      <div class="rg-values">
        <label v-for="(value, i) in matches.slice(0,limit)" :key="i" :title="formatCell(value)">
          <input type="checkbox" :checked="selected.has(value)"
            @change="selected.has(value) ? selected.delete(value) : selected.add(value)" />
          <span :class="{ subtle: value == null || value === '' }">{{ value === '' ? t('grid.blank') : value === 'NULL' ? '"NULL"' : formatCell(value) }}</span>
        </label>
        <button v-if="matches.length > limit" type="button" class="rg-link" @click="limit += 150">{{ t("grid.more") }}</button>
        <span v-if="!matches.length" class="subtle">{{ t("app.empty") }}</span>
      </div>
    </template>
    <template v-else-if="mode === 'range'">
      <div class="rg-bounds">
        <input v-model.trim="min" class="form-control" :placeholder="t('grid.min')" />
        <span>≤ x ≤</span>
        <input v-model.trim="max" class="form-control" :placeholder="t('grid.max')" />
      </div>
      <small v-if="!valid">{{ t("grid.rangeHint") }}</small>
    </template>
    <input v-else-if="mode === 'contains' || mode === 'equals'" v-model="text" class="form-control" :placeholder="t('grid.input')" />
    <footer>
      <button type="button" class="rg-link" @click="emit('apply')">{{ t("grid.clearFilter") }}</button>
      <button class="btn primary" type="submit" :disabled="!valid">{{ t("grid.apply") }}</button>
    </footer>
  </form>
</template>
