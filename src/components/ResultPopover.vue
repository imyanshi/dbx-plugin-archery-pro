<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from "vue";

const props = defineProps<{ x: number; y: number; label: string; menu?: boolean; anchor?: HTMLElement }>();
const emit = defineEmits<{ close: [] }>();
const popup = ref<HTMLElement>();

function position(): void {
  const el = popup.value!;
  const x = Math.max(8, Math.min(props.x, window.innerWidth - el.offsetWidth - 8));
  const y = Math.max(8, Math.min(props.y, window.innerHeight - el.offsetHeight - 8));
  el.style.left = x + "px";
  el.style.top = y + "px";
}
function outside(event: Event): void {
  const target = event.target;
  if (target instanceof Node && (popup.value?.contains(target) || props.anchor?.contains(target))) return;
  if (target instanceof Element && target.closest(".rg-filter-trigger") && !props.menu) return;
  emit("close");
}
function key(event: KeyboardEvent): void {
  if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
    event.preventDefault();
    event.stopPropagation();
  }
  if (event.key === "Escape") {
    event.stopPropagation();
    emit("close");
  }
}

const observer = new ResizeObserver(position);
onMounted(() => {
  position();
  observer.observe(popup.value!);
  document.addEventListener("pointerdown", outside, true);
  document.addEventListener("keydown", key, true);
  window.addEventListener("wheel", outside, true);
  window.addEventListener("resize", position);
});
onBeforeUnmount(() => {
  observer.disconnect();
  document.removeEventListener("pointerdown", outside, true);
  document.removeEventListener("keydown", key, true);
  window.removeEventListener("wheel", outside, true);
  window.removeEventListener("resize", position);
});
</script>

<template>
  <Teleport to="body">
    <div ref="popup" class="rg-popup" :role="menu ? 'menu' : 'dialog'" :aria-label="label"
      @contextmenu.prevent @keydown.stop>
      <slot />
    </div>
  </Teleport>
</template>
