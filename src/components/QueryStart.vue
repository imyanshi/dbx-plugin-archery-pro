<script setup lang="ts">
import { ref, shallowRef } from "vue";
import { archeryApi } from "../api";
import { t } from "../i18n";
import { describeError } from "../lib/errors";
import { sqlSummary } from "../lib/sql";
import type { QueryLogRow } from "../types";
import NavIcon from "./NavIcon.vue";

defineProps<{ modifier: string }>();
defineEmits<{ recent: [row: QueryLogRow]; history: [] }>();
const expanded = ref(false);
const loading = ref(false);
const error = ref("");
const recent = shallowRef<QueryLogRow[]>([]);

async function load() {
  loading.value = true;
  error.value = "";
  try {
    const page = await archeryApi.queryLogs({ limit: 5, offset: 0 });
    recent.value = page.rows.filter(row => row.sql?.trim()).slice(0, 5);
  } catch (e) {
    error.value = describeError(e);
  } finally {
    loading.value = false;
  }
}

function toggle() {
  expanded.value = !expanded.value;
  if (expanded.value && !loading.value) void load();
}
</script>

<template>
  <div class="empty result-empty" :class="{ expanded }">
    <template v-if="!expanded">
      <strong>{{ t("result.empty") }}</strong>
      <div class="query-keys">
        <span><kbd>{{ modifier }}</kbd><kbd>Enter</kbd>{{ t("desk.execute") }}</span>
        <span><kbd>Ctrl</kbd><kbd>Space</kbd>{{ t("desk.complete") }}</span>
        <span><kbd>{{ modifier }}</kbd><kbd>F</kbd>{{ t("desk.find") }}</span>
      </div>
    </template>
    <div class="recent-bar">
      <button class="rg-link recent-toggle" :aria-expanded="expanded" @click="toggle">
        <NavIcon name="clock" :size="14" />{{ t("desk.recent") }}
        <NavIcon name="chevron" :size="12" />
      </button>
      <button v-if="expanded" class="rg-link" @click="$emit('history')">{{ t("desk.all") }}</button>
    </div>
    <div v-if="expanded" class="recent-list">
      <span v-if="loading" class="spinner"></span>
      <div v-else-if="error" class="error-box">
        {{ error }} <button class="rg-link" @click="load">{{ t("app.retry") }}</button>
      </div>
      <span v-else-if="!recent.length">{{ t("history.empty") }}</span>
      <button v-for="row in recent" :key="row.id" class="recent-row" :title="t('desk.open')" @click="$emit('recent', row)">
        <code>{{ sqlSummary(row.sql, 160) }}</code>
        <span>{{ [row.instanceName, row.dbName].filter(Boolean).join(" / ") }}</span>
        <time>{{ row.createTime }}</time>
        <NavIcon name="plus" :size="14" />
      </button>
    </div>
  </div>
</template>
