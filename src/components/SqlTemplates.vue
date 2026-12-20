<script setup lang="ts">
import { computed, ref } from "vue";
import { t } from "../i18n";
import type { SqlTemplate } from "../types";
import { templateSlots } from "../lib/sql";
import ToolDialog from "./ToolDialog.vue";

const props = defineProps<{
  current: string; templates: SqlTemplate[]; busy: boolean; error: string;
}>();
const emit = defineEmits<{ close: []; load: [template: SqlTemplate]; save: [items: SqlTemplate[]] }>();
const selected = ref(-1);
const name = ref("");
const sql = ref(props.current);
const deleting = ref(false);
const params = computed(() => [...new Set(templateSlots(sql.value).map(s => s.name))]);
const duplicate = computed(() => props.templates.some((item,i) => i !== selected.value && item.name === name.value.trim()));
const draft = computed(() => ({ name: name.value.trim(), sql: sql.value }));

function choose(index: number) {
  deleting.value = false;
  selected.value = index;
  const item = props.templates[index];
  name.value = item?.name ?? "";
  sql.value = item?.sql ?? props.current;
}
function save() {
  const items = [...props.templates];
  if (deleting.value) items.splice(selected.value, 1);
  else if (selected.value < 0) items.push(draft.value);
  else items[selected.value] = draft.value;
  emit("save", items);
}
</script>

<template>
  <ToolDialog class="ix-templates" :title="t('ix.templates')" @close="!busy && emit('close')">
    <div class="wb-pair">
      <label>{{ t("ix.library") }}
        <select class="form-control" :value="selected" @change="choose(+($event.target as HTMLSelectElement).value)">
          <option :value="-1">{{ t("ix.new") }}</option>
          <option v-for="(item,i) in templates" :key="item.name" :value="i">{{ item.name }}</option>
        </select>
      </label>
      <label>{{ t("ix.name") }}<input class="form-control" maxlength="64" v-model="name" :disabled="deleting" /></label>
    </div>
    <textarea v-model="sql" :disabled="deleting" class="form-control" spellcheck="false" aria-label="SQL" />
    <div class="subtle">{{ t("ix.syntax") }} <code v-pre>WHERE tenant_id = {{tenant_id}} AND order_no = {{单号}}</code></div>
    <div v-if="params.length" class="ix-params"><span v-for="param in params" :key="param">{{ param }}</span></div>
    <div v-if="duplicate" class="wb-warn">{{ t("ix.sameName") }}</div>
    <div v-if="deleting" class="wb-warn">{{ t("ix.deleteConfirm", {name: name.trim()}) }}</div>
    <div v-if="error" class="wb-warn">{{ error }}</div>
    <template #actions>
      <button v-if="selected >= 0" class="rg-link" :disabled="busy" @click="deleting = !deleting">
        {{ t(deleting ? 'app.cancel' : 'ix.delete') }}
      </button>
      <span class="spacer" />
      <button v-if="!deleting" class="btn" :disabled="busy || !sql.trim()" @click="emit('load', draft)">{{ t("wb.open") }}</button>
      <button class="btn" :class="deleting ? 'danger' : 'primary'" :disabled="busy || (!deleting && (!name.trim() || !sql.trim() || duplicate))"
        @click="save">{{ t(deleting ? 'ix.remove' : 'ix.saveTemplate') }}</button>
    </template>
  </ToolDialog>
</template>
