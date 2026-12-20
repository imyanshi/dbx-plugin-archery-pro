<script setup lang="ts">
import { computed, ref } from "vue";
import { archeryApi } from "../api";
import { t } from "../i18n";
import { describeError } from "../lib/errors";
import { traceDestination } from "../lib/desk-tools";
import ToolDialog from "./ToolDialog.vue";
const props = defineProps<{ template: string; trace: string }>();
const emit = defineEmits<{ close: []; configure: [] }>();
const url = computed(() => traceDestination(props.template,props.trace));
const error = ref("");
const busy = ref(false);
async function open() {
  busy.value = true;
  try {
    await archeryApi.openTrace(props.trace, props.template);
    emit("close");
  } catch (e) {
    error.value = describeError(e);
  } finally { busy.value = false; }
}
</script>
<template>
  <ToolDialog :title="t('pro.trace')" @close="emit('close')">
    <strong v-if="url">{{ url }}</strong>
    <span v-else>{{ t(template ? "pro.badId" : "pro.noLog") }}</span>
    <span v-if="error" class="wb-warn">{{ error }}</span>
    <template #actions>
      <button class="btn btn-default" @click="emit('configure')">{{ t("pro.settings") }}</button>
      <button class="btn btn-primary" :disabled="!url || busy" @click="open">{{ t("pro.openLog") }}</button>
    </template>
  </ToolDialog>
</template>
