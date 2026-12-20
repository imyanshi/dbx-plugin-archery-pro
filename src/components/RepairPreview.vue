<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { t } from "../i18n";
import { repairPreview, type RepairInput } from "../lib/repair-preview";
import { sourceTable } from "../lib/result-sql";
import ToolDialog from "./ToolDialog.vue";
import KeyFields from "./KeyFields.vue";
const props = defineProps<{ input: RepairInput }>();
defineEmits<{ close: []; copy: [text: string, label: string] }>();
const keys = ref(props.input.columns.flatMap((field,i) => /^tenant_id$/i.test(field) ? [i] : []));
const column = ref(props.input.column);
const text = ref("");
const kind = ref("value");
const confirmed = ref(false);
const modes = ["verify","update","rollback"] as const;
const mode = ref<typeof modes[number]>("verify");
const preview = computed(() => repairPreview(props.input, keys.value, column.value,
  kind.value === "null" ? null : kind.value === "blank" ? "" : text.value || undefined));
watch([keys, column, text, kind], () => { confirmed.value = false; mode.value = "verify"; });
</script>
<template>
  <ToolDialog class="pro-repair" :title="t('pro.repair')" @close="$emit('close')">
    <strong>{{ input.source.instanceName }} / {{ input.source.dbName }} / {{ sourceTable(input.source) }} · {{ input.rows.length }} {{ t("pro.rows") }}</strong>
    <span class="subtle">{{ t("pro.guard") }}</span>
    <template v-if="preview !== 'badSource'">
      <KeyFields :fields="input.columns" v-model="keys" :label="t('pro.key')" />
      <div class="wb-pair">
        <label>{{ t("pro.change") }}
          <select class="form-control" v-model="column"><option v-for="(c,i) in input.columns" :key="i" :value="i">{{ c }}</option></select>
        </label>
        <label>{{ t("pro.newValue") }}
          <div class="pro-row">
            <input v-if="kind==='value'" class="form-control" v-model="text" />
            <select class="form-control" style="max-width:135px" v-model="kind">
              <option value="value">{{ t("pro.literal") }}</option><option value="null">NULL</option><option value="blank">{{ t("pro.blank") }}</option>
            </select>
          </div>
        </label>
      </div>
    </template>
    <span v-if="typeof preview==='string'" class="wb-warn">{{ t("pro."+preview) }}</span>
    <template v-else>
      <div class="pro-row">
        <button class="wb-action" v-for="m in modes" :key="m" :aria-pressed="mode===m" @click="mode=m">{{ t('pro.'+m) }}</button>
        <span>{{ preview.count }} {{ t("pro.rows") }}</span>
      </div>
      <pre>{{ preview[mode] }}</pre>
      <label><input type="checkbox" v-model="confirmed" /> {{ t("pro.confirmKey") }}</label>
    </template>
    <template #actions v-if="typeof preview!=='string'">
      <button class="btn btn-primary" :disabled="mode!=='verify' && !confirmed" @click="$emit('copy',preview[mode],t('pro.'+mode))">{{ t('pro.copy') }}</button>
    </template>
  </ToolDialog>
</template>
