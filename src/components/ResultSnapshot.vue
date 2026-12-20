<script setup lang="ts">
import { ref } from "vue";
import { t } from "../i18n";
import { archeryApi } from "../api";
import { describeError } from "../lib/errors";
import { MAX_SNAPSHOT, readSnapshot, snapshotText } from "../lib/snapshot";
import type { ResultPanelTab } from "../types";
import ToolDialog from "./ToolDialog.vue";

const props = defineProps<{ panel: ResultPanelTab | null; label: string; index: number }>();
const emit = defineEmits<{ close: []; restored: [panel: ResultPanelTab]; saved: [path: string] }>();
const busy = ref(false);
const error = ref("");
const file = ref<HTMLInputElement>();

async function save() {
  const panel = props.panel;
  if (!panel?.result || busy.value) return;
  busy.value = true;
  error.value = "";
  try {
    const content = snapshotText(panel, props.label);
    if (new Blob([content]).size > MAX_SNAPSHOT) {
      error.value = t("ix.size");
      return;
    }
    const filename = "archery-snapshot-" + new Date().toISOString().replace(/\D/g, "").slice(0, 17) + ".json";
    const saved = await archeryApi.saveTextFile({ filename, content, askPath: true });
    if (saved.path) {
      emit("saved", saved.path);
      emit("close");
    }
  } catch (e) {
    error.value = describeError(e);
  } finally {
    busy.value = false;
  }
}

async function restore() {
  const selected = file.value?.files?.[0];
  if (!selected) return;
  busy.value = true;
  error.value = "";
  try {
    if (selected.size > MAX_SNAPSHOT) {
      error.value = t("ix.size");
      return;
    }
    const panel = readSnapshot(await selected.text(), props.index, t("ix.snapshot"));
    if (!panel) {
      error.value = t("ix.badFile");
      return;
    }
    emit("restored", panel);
    emit("close");
  } catch (e) {
    error.value = describeError(e);
  } finally {
    if (file.value) file.value.value = "";
    busy.value = false;
  }
}
</script>

<template>
  <ToolDialog :title="t('ix.snapshot')" @close="!busy && emit('close')">
    <template v-if="panel?.result?.columns.length && !panel.snapshotAt">
      <strong>{{ label }} · {{ t("result.rows", { n: panel.result.rows.length }) }}</strong>
      <div>{{ t("ix.plain") }}</div>
      <span v-if="panel.limitNum > 0 && panel.result.rows.length >= panel.limitNum" class="wb-warn">{{ t("ix.limit") }}</span>
    </template>
    <span class="subtle">{{ t('ix.restoreHint') }}</span>
    <span v-if="error" class="wb-warn">{{ error }}</span>
    <input ref="file" hidden type="file" accept=".json,application/json" @change="restore" />
    <template #actions>
      <button class="btn" :disabled="busy" @click="file?.click()">{{ t("ix.restore") }}</button>
      <button v-if="panel?.result?.columns.length && !panel.snapshotAt" class="btn primary" :disabled="busy" @click="save">{{ t("ix.saveSnapshot") }}</button>
    </template>
  </ToolDialog>
</template>
