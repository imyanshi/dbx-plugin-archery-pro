<script setup lang="ts">
import { computed, ref } from "vue";
import { t } from "../i18n";
import { jsonLines } from "../lib/content-view";

const props = defineProps<{ text: string; wrap: boolean }>();
const folded = ref(new Set<number>());
const max = ref(400);
const lines = computed(() => jsonLines(props.text));
const visible = computed(() => {
  const indexes: number[] = [];
  for (let i = 0; i < lines.value.length && indexes.length <= max.value; i++) {
    indexes.push(i);
    if (folded.value.has(i)) i = lines.value[i].end;
  }
  return indexes;
});
</script>

<template>
  <div class="rg-content ix-tree" :class="{ 'ix-nowrap': !wrap }">
    <div v-for="i in visible.slice(0,max)" :key="i" :style="{ paddingLeft: Math.min(lines[i].depth,40) * 16 + 'px' }">
      <button v-if="lines[i].end >= 0" class="rg-link" :aria-expanded="!folded.has(i)"
        @click="folded.has(i) ? folded.delete(i) : folded.add(i)">{{ folded.has(i) ? '▸' : '▾' }} {{ lines[i].text }}{{ folded.has(i) ? ' … ' + lines[lines[i].end].text : '' }}</button>
      <span v-else>{{ lines[i].text }}</span>
    </div>
    <button v-if="visible.length > max" class="rg-link" @click="max += 400">{{ t('grid.more') }}</button>
  </div>
</template>
