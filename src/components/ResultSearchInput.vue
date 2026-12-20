<script setup lang="ts">
import { ref } from "vue";
import NavIcon from "./NavIcon.vue";
import { t } from "../i18n";

defineProps<{ column?: boolean }>();
const query = defineModel<string>({ required: true });
const input = ref<HTMLInputElement | null>(null);

function clear(): void {
  if (!query.value) {
    input.value?.blur();
    return;
  }
  query.value = "";
  input.value?.focus();
}

defineExpose({
  select() {
    input.value?.focus();
    input.value?.select();
  },
});
</script>

<template>
  <div class="result-search-wrap">
    <NavIcon :name="column ? 'columns' : 'search'" :size="13" class="result-search-icon" />
    <input
      ref="input"
      v-model="query"
      type="search"
      :class="column ? 'result-column-search' : 'result-search'"
      spellcheck="false"
      :placeholder="t(column ? 'result.columnFilter' : 'result.searchPlaceholder')"
      :aria-label="t(column ? 'result.columnFilter' : 'result.searchPlaceholder')"
      :title="t(column ? 'result.columnFilterHint' : 'result.searchHint')"
      @keydown.esc.prevent="clear"
    />
    <button
      v-if="query"
      type="button"
      class="result-search-clear"
      :title="t(column ? 'result.clearColumnFilter' : 'result.searchClear')"
      :aria-label="t(column ? 'result.clearColumnFilter' : 'result.searchClear')"
      @click="clear"
    >
      <NavIcon name="close" :size="10" />
    </button>
  </div>
</template>
