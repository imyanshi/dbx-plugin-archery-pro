<script setup lang="ts">
import { computed, ref } from "vue";
import { t } from "../i18n";

const props = defineProps<{ fields: string[]; modelValue: number[]; label: string }>();
defineEmits<{ "update:modelValue": [keys: number[]] }>();
const search = ref("");
const matches = computed(() => props.fields.map((name,i) => ({name,i})).filter(({name,i}) =>
  props.modelValue.includes(i) || name.toLowerCase().includes(search.value.toLowerCase())));
</script>

<template>
  <div>
    <div class="wb-line">
      <strong>{{ label }}</strong>
      <input v-if="fields.length > 10" v-model="search" class="form-control wb-find" type="search" :placeholder="t('wb.find')" />
    </div>
    <div class="wb-keys">
      <label v-for="{ name, i } in matches" :key="i" :class="{ picked: modelValue.includes(i) }">
        <input type="checkbox" :checked="modelValue.includes(i)"
          @change="$emit('update:modelValue', modelValue.includes(i) ? modelValue.filter(k => k !== i) : [...modelValue, i])" />
        {{ name }}
      </label>
    </div>
  </div>
</template>
