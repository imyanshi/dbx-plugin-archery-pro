import { ref, watch, type Ref } from "vue";

/** 从渲染后的表头读取真实宽度，数据变化、列宽拖拽和窗口缩放都会触发更新。 */
export function useResultPins(columns: Ref<number[]>, pinned: Ref<number[]>) {
  const table = ref<HTMLTableElement>();

  function togglePin(index: number) {
    pinned.value = pinned.value.includes(index)
      ? pinned.value.filter(i => i !== index)
      : [...pinned.value, index];
    if (table.value?.parentElement) table.value.parentElement.scrollLeft = 0;
  }

  watch([table, pinned, columns], ([el], _, cleanup) => {
    if (!el || !pinned.value.length) return;
    const headers = [...el.querySelectorAll<HTMLElement>("th.rg-frozen")];
    const measure = () => {
      let left = 0;
      for (const header of headers) {
        el.style.setProperty("--pin-" + header.dataset.column, left + "px");
        left += header.getBoundingClientRect().width;
      }
    };
    const observer = new ResizeObserver(measure);
    headers.forEach(header => observer.observe(header));
    measure();
    cleanup(() => {
      observer.disconnect();
      for (const header of headers) el.style.removeProperty("--pin-" + header.dataset.column);
    });
  }, { flush: "post" });

  return { table, togglePin };
}
