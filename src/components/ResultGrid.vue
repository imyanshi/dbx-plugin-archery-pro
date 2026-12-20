<!-- Modified by imyanshi for Archery Pro, based on nixing178/dbx-plugin-archery v0.1.0. -->
<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, toRefs, watch } from "vue";
import { currentLocale, t } from "../i18n";
import { allVisible, matchColumns, pickColumns, toggleVisible } from "../lib/column-picker";
import { resultCell, useResultRange } from "../lib/result-range";
import { useResultPins } from "../lib/result-pins";
import type { CopyBlock } from "../lib/result-sql";
import { excludeValue, filterRows, filterSummary, selectionStats, type ColumnFilter } from "../lib/result-tools";
import type { ResultView } from "../lib/panels";
import { defaultLayout, timestampText } from "../lib/result-insights";
import PivotTable from "./PivotTable.vue";
import { duplicates } from "../lib/result-analysis";
import KeyFields from "./KeyFields.vue";
import ToolDialog from "./ToolDialog.vue";
import ResultFilter from "./ResultFilter.vue";
import ResultInspector from "./ResultInspector.vue";
import { maskText } from "../lib/desk-tools";
import type { RepairInput } from "../lib/repair-preview";
import RepairPreview from "./RepairPreview.vue";
import TraceLink from "./TraceLink.vue";
import ResultMenu from "./ResultMenu.vue";
import ResultPopover from "./ResultPopover.vue";
import { parentDir, saveBinaryFile } from "../lib/download";
import { describeError } from "../lib/errors";
import { logRowRange, pageWindow } from "../lib/history";
import ColumnPickerPanel from "./ColumnPickerPanel.vue";
import QueryStart from "./QueryStart.vue";
import NavIcon from "./NavIcon.vue";
import ResultSearchInput from "./ResultSearchInput.vue";
import {
  defaultPageSize,
  formatCell,
  displayCell,
  numericCell,
  formatElapsed,
  formatNumber,
  highlightSegments,
  matchRowIndexes,
  pageSizeChoices,
  paginate,
  excelTsv, excelCell,
  sortRowIndexes,
  toCsv,
  toMarkdown,
  toTsv,
} from "../lib/result";
import { buildXlsx, exportFilename, XLSX_MIME, XlsxTooLargeError } from "../lib/xlsx";
import type { Cell, QueryLogRow, QueryResult, ResultSource, RowDensity } from "../types";

const showNotes = defineModel<boolean>("showNotes", { required: true });
const showTypes = defineModel<boolean>("showTypes", { required: true });

const props = defineProps<{
  view: ResultView;
  density: RowDensity;
  modifier: string;
  hidden: boolean;
  result: QueryResult | null;
  traceTemplate: string;
  source?: ResultSource;
  targetInstance: string;
  targetDb: string;
  notes?: string[];
  noteStatus?: string;
  snapshotAt?: string;
  loading: boolean;
  error: string;
  info: string;
  /** 查询目标行数上限（-1 表示不限）：每页条数的上限跟着它走。 */
  rowLimit: number;
  /** 上次导出成功后的目录；「另存为」默认打开这里。 */
  exportDir: string;
}>();

const emit = defineEmits<{
  configure: [];
  copy: [text: string, label: string];
  toast: [text: string, error?: boolean];
  /** 导出成功后回填目录，由父级持久化到 uiState。 */
  saveDir: [dir: string];
  related: [field: string, cells: Cell[]];
  layout: [reset: boolean];
  recent: [row: QueryLogRow];
  history: [];
}>();

const {
  page, pageSize, filters, widths, visible, pinned, order, columnSearch, search, sort, duplicateKeys, onlyDuplicates, timestamps,
} = toRefs(props.view);
const checking = ref(false);
const pivot = ref(false);
const limited = computed(() => props.rowLimit > 0 && (props.result?.rows.length ?? 0) >= props.rowLimit);
const columnLabels = computed(() => props.result?.columns.map((_, i) =>
  [props.result?.columnTypes?.[i], props.notes?.[i]].filter(Boolean).join(" · ")) ?? []);

function moveColumn(index: number, delta: number) {
  const moving = pinned.value.includes(index) ? pinned : order;
  const group = moving === pinned ? pinned.value : order.value.filter(i => !pinned.value.includes(i));
  const neighbor = group[group.indexOf(index) + delta];
  if (neighbor == null) return;
  const next = [...moving.value];
  const at = next.indexOf(index);
  next[next.indexOf(neighbor)] = index;
  next[at] = neighbor;
  moving.value = next;
  emit("layout", false);
}

function resetLayout() {
  Object.assign(props.view, defaultLayout(props.result?.columns.length ?? 0));
  columnSearch.value = "";
  emit("layout", true);
}
const draftKeys = ref<number[]>([]);

function checkDuplicates() {
  draftKeys.value = [...duplicateKeys.value];
  checking.value = true;
}

function applyKeys(keys: number[]) {
  duplicateKeys.value = keys;
  onlyDuplicates.value = false;
  page.value = 1;
  checking.value = false;
}
/** 生成 + 落盘期间禁用按钮，避免重复点击把同一个文件写多份。 */
const exporting = ref(false);
/** 分页最大值随查询目标行数上限变化，上限本身也留一档。 */
const sizeChoices = computed(() => pageSizeChoices(props.rowLimit));

/** 工具栏两个下拉：复制格式与列配置。 */
const copyOpen = ref(false);
const copyButton = ref<HTMLButtonElement>();
const copyAt = ref({ x: 0, y: 0 });
function toggleCopy() {
  const rect = copyButton.value!.getBoundingClientRect();
  copyAt.value = { x: rect.right - 196, y: rect.bottom + 4 };
  copyOpen.value = !copyOpen.value;
}
// 选区通常粘贴到已有表格，整表通常粘贴到新表，两者分别保留选择。
const rangeWithHeaders = ref(false);
const excelText = ref(false);
const stale = computed(() => props.source && (props.source.instanceName !== props.targetInstance || props.source.dbName !== props.targetDb));
const tableWithHeaders = ref(true);
const pickerOpen = ref(false);
/** 列配置是 fixed 浮层：横向贴按钮左缘，纵向贴按钮下方，空间不够时翻向另一侧。 */
const pickerAnchor = ref<{
  top?: number;
  bottom?: number;
  left?: number;
  right?: number;
  maxHeight: number;
}>({
  right: 8,
  maxHeight: 380,
});
const pickerButton = ref<HTMLElement | null>(null);
/** 按列名或注释临时缩小范围，清空后仍按「列配置」的显隐和顺序显示。 */
const columnNeedle = computed(() => columnSearch.value.trim());
const unpinnedOrder = computed(() => {
  const columns = order.value.filter(i => visible.value[i]);
  if (!columnNeedle.value) return columns;
  const hits = matchColumns(props.result?.columns ?? [], props.notes, columnNeedle.value, "fuzzy");
  const indexes = new Set(hits.map(item => item.index));
  return columns.filter(i => indexes.has(i));
});
const { table, togglePin } = useResultPins(unpinnedOrder, pinned);
const visibleIdx = computed(() => {
  const columns = unpinnedOrder.value;
  if (!pinned.value.length) return columns;
  return [
    ...pinned.value.filter(i => columns.includes(i)),
    ...columns.filter(i => !pinned.value.includes(i)),
  ];
});
const noColumns = computed(() => visibleIdx.value.length === 0);
const searchInput = ref<HTMLInputElement | null>(null);
const needle = computed(() => search.value.trim());
const searching = computed(() => needle.value.length > 0);
const filtering = computed(() => searching.value || filters.value.size > 0 || onlyDuplicates.value);
const filterPanel = ref<{ column: number; x: number; y: number }>();
const textMatches = computed(() =>
  noColumns.value ? [] : matchRowIndexes(props.result?.rows ?? [], visibleIdx.value, needle.value, props.result?.columnTypes),
);
const filteredIndexes = computed(() =>
  filterRows(props.result?.rows ?? [], textMatches.value, filters.value),
);
const repeated = computed(() => duplicates(props.result?.rows ?? [], filteredIndexes.value, duplicateKeys.value));
const matchedIndexes = computed(() => onlyDuplicates.value
  ? filteredIndexes.value.filter(i => repeated.value.counts.has(i))
  : filteredIndexes.value);
watch(onlyDuplicates, () => page.value = 1);

const filterOptions = computed(() => {
  if (!filterPanel.value || !props.result) return [];
  const { column } = filterPanel.value;
  const rows = props.result.rows;
  return filterRows(rows, textMatches.value, filters.value, column).map(i => rows[i][column] ?? null);
});

function openFilter(column: number, event: MouseEvent) {
  const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
  filterPanel.value = filterPanel.value?.column === column
    ? undefined : { column, x: rect.left, y: rect.bottom + 4 };
}
function setFilter(column: number, filter?: ColumnFilter) {
  if (filter) filters.value.set(column, filter);
  else filters.value.delete(column);
  filterPanel.value = undefined;
}
function pin(column: number) {
  togglePin(column);
  emit("layout", false);
  filterPanel.value = undefined;
}


function toggleSort(column: number): void {
  if (sort.value?.column !== column) {
    sort.value = { column, direction: "ascending" };
  } else if (sort.value.direction === "ascending") {
    sort.value = { column, direction: "descending" };
  } else {
    sort.value = null;
  }
  page.value = 1;
}

function sortHint(column: number): string {
  if (sort.value?.column !== column) return t("result.sortAsc");
  return sort.value.direction === "ascending" ? t("result.sortDesc") : t("result.sortReset");
}

/** 先过滤、排序，再分页。复制和导出使用同一顺序，行号仍指向原始结果。 */
const viewRows = computed(() => {
  const rows = props.result?.rows ?? [];
  const indexes = sort.value
    ? sortRowIndexes(rows, matchedIndexes.value, sort.value, currentLocale())
    : matchedIndexes.value;
  return indexes.map((index) => ({ row: rows[index], index }));
});
const noMatches = computed(() => noColumns.value || (filtering.value && matchedIndexes.value.length === 0));
const canPivot = computed(() => !!props.result?.columns.length && !noMatches.value);
function showPivot() {
  pivot.value = true;
}
defineExpose({ canPivot, showPivot, checkDuplicates });
const exportHint = computed(() =>
  filtering.value
    ? t("result.exportFilteredHint", { n: formatNumber(matchedIndexes.value.length) })
    : t("result.exportExcelHint"),
);

/** 与 style.css 的 .column-picker-panel 宽度保持一致。 */
const PICKER_WIDTH = 300;
const PICKER_EDGE = 8;

/** 计算锚点：左缘对齐按钮正下方；右侧放不下才改成右对齐，纵向同理。 */
function pickerAnchorFor(rect: DOMRect): typeof pickerAnchor.value {
  const width = Math.min(PICKER_WIDTH, window.innerWidth - PICKER_EDGE * 2);
  const horizontal =
    rect.left + width + PICKER_EDGE <= window.innerWidth
      ? { left: Math.max(PICKER_EDGE, rect.left) }
      : { right: Math.max(PICKER_EDGE, window.innerWidth - rect.right) };
  const spaceBelow = window.innerHeight - rect.bottom - 12;
  const spaceAbove = rect.top - 12;
  const below = spaceBelow >= 320 || spaceBelow >= spaceAbove;
  const maxHeight = Math.min(420, Math.max(240, below ? spaceBelow : spaceAbove));
  return below
    ? { ...horizontal, top: rect.bottom + 6, maxHeight }
    : { ...horizontal, bottom: window.innerHeight - rect.top + 6, maxHeight };
}

function togglePicker(): void {
  if (pickerOpen.value) {
    pickerOpen.value = false;
    return;
  }
  const rect = pickerButton.value?.getBoundingClientRect();
  if (!rect) return;
  pickerAnchor.value = pickerAnchorFor(rect);
  pickerOpen.value = true;
}

/** 面板要一直贴在按钮下方：窗口缩放或任意容器滚动时重算锚点。 */
function repositionPicker(): void {
  if (!pickerOpen.value) return;
  const rect = pickerButton.value?.getBoundingClientRect();
  if (!rect) return;
  pickerAnchor.value = pickerAnchorFor(rect);
}

/** 切换一列显隐；「最后一列不可隐藏」由 toggleVisible 保证。 */
function toggleColumn(index: number): void {
  visible.value = toggleVisible(visible.value, index);
  emit("layout", false);
}

function showAllColumns(): void {
  visible.value = allVisible(props.result?.columns.length ?? 0);
  emit("layout", false);
}

/** 导出与复制共用：只取可见列与当前匹配行，做到所见即所得。 */
function visibleTable(): { columns: string[]; rows: Cell[][] } {
  const result = props.result;
  if (!result) return { columns: [], rows: [] };
  const indexes = visibleIdx.value;
  return {
    columns: pickColumns(result.columns, indexes),
    rows: viewRows.value.map((entry) => pickColumns(entry.row, indexes)),
  };
}

function pickCopy(kind: "csv" | "tsv" | "markdown"): void {
  copyOpen.value = false;
  copyAll(kind);
}

/** 点空白处收起两个下拉；列配置面板 Teleport 到 body，因此按 class 判断归属。 */
function onDocumentMouseDown(event: MouseEvent): void {
  const target = event.target as HTMLElement | null;
  if (!target) return;
  if (!target.closest(".column-picker-wrap") && !target.closest(".column-picker-panel")) {
    pickerOpen.value = false;
  }
}

/** Ctrl/⌘+F 聚焦结果搜索（编辑器里让给 CodeMirror 自己的查找）；Esc 收起下拉。 */
function onDocumentKeyDown(event: KeyboardEvent): void {
  if (props.hidden || inspector.value || context.value || filterPanel.value) return;
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "f") {
    if (!props.result || props.result.columns.length === 0) return;
    const target = event.target;
    if (
      target instanceof HTMLElement &&
      target.closest(".cm-editor, input, textarea, select, [contenteditable='true']")
    ) {
      return;
    }
    event.preventDefault();
    searchInput.value?.select();
    return;
  }
  if (event.key !== "Escape") return;
  copyOpen.value = false;
  pickerOpen.value = false;
}

onMounted(() => {
  document.addEventListener("mousedown", onDocumentMouseDown);
  document.addEventListener("keydown", onDocumentKeyDown);
  window.addEventListener("resize", repositionPicker);
  // 捕获阶段：结果区的滚动容器不冒泡到 window，但会经过这里。
  window.addEventListener("scroll", repositionPicker, true);
});
onBeforeUnmount(() => {
  document.removeEventListener("mousedown", onDocumentMouseDown);
  document.removeEventListener("keydown", onDocumentKeyDown);
  window.removeEventListener("resize", repositionPicker);
  window.removeEventListener("scroll", repositionPicker, true);
});

const sliced = computed(() => paginate(viewRows.value, page.value, pageSize.value));
const pageItems = computed(() => pageWindow(sliced.value.page, sliced.value.pageCount));
const range = computed(() =>
  logRowRange(sliced.value.page, pageSize.value, sliced.value.total),
);

watch(
  () => props.result,
  () => {
    checking.value = false;
    pivot.value = false;
    filterPanel.value = undefined;
    context.value = undefined;
    inspector.value = undefined;
    copyOpen.value = false;
    pickerOpen.value = false;
  },
);

/** 搜索词或可见列变化会改变结果集大小，页码回到第一页。 */
watch(filters, () => { page.value = 1; }, { deep: true });
watch([needle, unpinnedOrder], () => {
  if (sort.value && !visibleIdx.value.includes(sort.value.column)) sort.value = null;
  page.value = 1;
});

/** 行数上限变了（重新执行或切换查询目标）：每页条数收敛回候选，页码回第一页。 */
watch(sizeChoices, (choices) => {
  page.value = 1;
  if (!choices.includes(pageSize.value)) pageSize.value = defaultPageSize(props.rowLimit);
});

/** 拖拽表头右缘调整列宽，最小 60px；双击不做处理，清空结果后复位。 */
function startResize(index: number, event: MouseEvent): void {
  event.preventDefault();
  event.stopPropagation();
  const header = (event.currentTarget as HTMLElement | null)?.closest("th");
  const startWidth = header?.offsetWidth ?? 0;
  const startX = event.clientX;
  const move = (moveEvent: MouseEvent) => {
    widths.value = {
      ...widths.value,
      [index]: Math.max(60, startWidth + moveEvent.clientX - startX),
    };
  };
  const up = () => {
    window.removeEventListener("mousemove", move);
    window.removeEventListener("mouseup", up);
    emit("layout", false);
    document.body.style.cursor = "";
    document.body.style.userSelect = "";
  };
  document.body.style.cursor = "col-resize";
  document.body.style.userSelect = "none";
  window.addEventListener("mousemove", move);
  window.addEventListener("mouseup", up);
}

const { selection, startSelection, clearSelection } = useResultRange();
const inspector = ref<{ row: number; column?: number }>();
const repair = ref<RepairInput>();
const trace = ref<string>();
function openRepair() {
  const selected = context.value;
  if (!props.source || !selected || !props.result) return;
  repair.value = {
    source: props.source, rows: selected.full, column: selected.column,
    columns: props.result.columns, masked: props.result.masked,
  };
  context.value = undefined;
}
function copyMasked(block: CopyBlock, headers: boolean) {
  const rows = block.rows.map(row => row.map(value => maskText(formatCell(value))));
  emit("copy", (excelText.value ? excelTsv : toTsv)(headers ? block.columns : null, rows), t("pro.mask"));
  copyOpen.value = false;
}
const context = ref<{
  full: Cell[][];
  x: number; y: number; column: number; row: number; field: number; value: Cell; block: CopyBlock;
}>();
watch(sliced, () => {
  if (table.value?.parentElement) table.value.parentElement.scrollTop = 0;
  clearSelection();
  context.value = undefined;
});
const stats = computed(() => selection.value
  ? selectionStats(sliced.value.items, visibleIdx.value, selection.value)
  : null);

function openContext(event: MouseEvent) {
  const cell = resultCell(event);
  if (!cell || !props.result) return;
  event.preventDefault();
  const row = Number(cell.parentElement?.dataset.row);
  const column = Number(cell.dataset.column);
  const area = cell.classList.contains("in-range") ? selection.value : null;
  if (!area) {
    clearSelection();
    cell.focus({ preventScroll: true });
  }
  const columns = area ? visibleIdx.value.slice(area.left, area.right + 1) : [column];
  const rows = area
    ? sliced.value.items.slice(area.top, area.bottom + 1).map(entry => entry.row)
    : [props.result.rows[row]];
  context.value = {
    x: event.clientX, y: event.clientY, row, column,
    full: rows,
    field: columns.indexOf(column), value: props.result.rows[row][column] ?? null,
    block: {
      columns: pickColumns(props.result.columns, columns),
      rows: rows.map(values => columns.map(i => values[i] ?? null)),
    },
  };
}

function menuAction(kind: "only" | "exclude" | "pin" | "hide" | "row" | "content") {
  if (!context.value) return;
  const { row, column, value } = context.value;
  context.value = undefined;
  switch (kind) {
    case "only": setFilter(column, { mode: "values", values: new Set([value]) }); break;
    case "exclude": {
      const current = filters.value.get(column);
      setFilter(column, excludeValue(current, value, props.result!.rows, column));
      break;
    }
    case "pin": pin(column); break;
    case "hide": toggleColumn(column); break;
    case "row": inspector.value = { row }; break;
    case "content": inspector.value = { row, column }; break;
  }
}

const selectionLabel = computed(() => {
  const area = selection.value;
  return area ? t("result.selection", {
    rows: area.bottom - area.top + 1,
    cols: area.right - area.left + 1,
  }) : "";
});

function rangeBlock() {
  const rect = selection.value!;
  const cols = visibleIdx.value.slice(rect.left, rect.right + 1);
  return {
    columns: pickColumns(props.result!.columns, cols),
    rows: sliced.value.items.slice(rect.top, rect.bottom + 1).map(entry => pickColumns(entry.row, cols)),
  };
}

function copySelection(event?: KeyboardEvent | ClipboardEvent | MouseEvent): void {
  if (!selection.value) return;
  const { columns, rows } = rangeBlock();
  const header = rangeWithHeaders.value ? columns : null;
  const text = excelText.value ? excelTsv(header, rows) : toTsv(header, rows.map(row => row.map(formatCell)));
  event?.preventDefault();
  if (event instanceof ClipboardEvent) event.clipboardData?.setData("text/plain", text);
  emit("copy", text, selectionLabel.value);
}

function copyCell(cell: HTMLTableCellElement, event: KeyboardEvent | ClipboardEvent | MouseEvent): void {
  const result = props.result;
  if (!result) return;
  if (selection.value && event.type !== "dblclick") return copySelection(event);
  const nativeSelection = window.getSelection();
  const row = result.rows[Number(cell.parentElement?.dataset.row)];
  let text = (excelText.value ? excelCell : formatCell)(row[Number(cell.dataset.column)]);
  if (event.type === "dblclick") {
    // 双击时浏览器可能只选中一个词，仍应复制完整原值。
    nativeSelection?.removeAllRanges();
  } else if (nativeSelection && !nativeSelection.isCollapsed && cell.contains(nativeSelection.anchorNode)) {
    text = nativeSelection.toString();
  }
  event.preventDefault();
  if (event instanceof ClipboardEvent) event.clipboardData?.setData("text/plain", text);
  emit("copy", text, t("result.cell"));
}

function onCellKeydown(event: KeyboardEvent): void {
  const cell = resultCell(event);
  if (!cell) return;
  if (event.metaKey || event.ctrlKey) {
    if (!event.altKey && !event.shiftKey && event.key.toLowerCase() === "c") copyCell(cell, event);
    return;
  }
  if (event.altKey || event.shiftKey) return;
  if (event.key === "Escape") {
    cell.blur();
    return;
  }
  const row = cell.parentElement as HTMLTableRowElement;
  let next: Element | null | undefined;
  switch (event.key) {
    case "ArrowLeft": next = cell.previousElementSibling; break;
    case "ArrowRight": next = cell.nextElementSibling; break;
    case "ArrowUp": next = row.previousElementSibling?.children[cell.cellIndex]; break;
    case "ArrowDown": next = row.nextElementSibling?.children[cell.cellIndex]; break;
    default: return;
  }
  event.preventDefault();
  if (next instanceof HTMLElement && next.classList.contains("result-cell")) {
    next.focus({ preventScroll: true });
    next.scrollIntoView({ block: "nearest", inline: "nearest" });
  }
}

function onCellCopy(event: MouseEvent | ClipboardEvent): void {
  const cell = resultCell(event);
  if (cell) copyCell(cell, event);
}

function cellClass(value: Cell, row: number, col: number): string {
  const area = selection.value;
  const type = props.result?.columnTypes?.[visibleIdx.value[col]];
  let classes = value == null ? "null" : numericCell(value, type) ? "numeric" : "";
  if (area && row >= area.top && row <= area.bottom && col >= area.left && col <= area.right) {
    classes += " in-range";
    if (row === area.top) classes += " range-top";
    if (row === area.bottom) classes += " range-bottom";
    if (col === area.left) classes += " range-left";
    if (col === area.right) classes += " range-right";
  }
  return classes;
}

function copyAll(kind: "csv" | "tsv" | "markdown"): void {
  const result = props.result;
  if (!result) return;
  const table = visibleTable();
  const header = tableWithHeaders.value ? table.columns : null;
  const text =
    kind === "csv"
      ? toCsv(header, table.rows)
      : kind === "tsv"
        ? (excelText.value ? excelTsv : toTsv)(header, table.rows)
        : toMarkdown(table.columns, table.rows);
  const label = t(
    kind === "csv" ? "result.copyCsv" : kind === "tsv" ? "result.copyTsv" : "result.copyMarkdown",
  );
  emit("copy", text, label);
}

/**
 * 导出当前结果页签的全部行（忽略前端分页），落盘交给 sidecar。
 * 每次弹系统「另存为」，默认目录用上次保存位置；
 * 结果过大时 sidecar 的 8MB 消息上限会撑爆，因此构建后先按 5MB 拦截。
 */
async function exportExcel(selected = false): Promise<void> {
  const result = props.result;
  const table = selected ? { ...rangeBlock(), headers: rangeWithHeaders.value } : visibleTable();
  if (!result || table.columns.length === 0 || exporting.value) return;
  exporting.value = true;
  try {
    const bytes = buildXlsx(table);
    const saved = await saveBinaryFile(bytes, exportFilename(), {
      mime: XLSX_MIME,
      askPath: true,
      initialDir: props.exportDir,
    });
    if (saved.status === "saved") {
      const dir = parentDir(saved.path);
      if (dir) emit("saveDir", dir);
      emit("toast", t("result.exported", { path: saved.path }));
    } else if (saved.status === "browser") {
      emit("toast", t("result.exportStarted"));
    }
  } catch (issue) {
    if (issue instanceof XlsxTooLargeError) {
      emit(
        "toast",
        t("result.exportTooLarge", {
          size: (issue.bytes / (1024 * 1024)).toFixed(1),
          rows: formatNumber(table.rows.length),
          cols: table.columns.length,
        }),
        true,
      );
      return;
    }
    emit("toast", `${t("result.exportFailed")}：${describeError(issue)}`, true);
  } finally {
    exporting.value = false;
  }
}

/** 页码只在客户端切片内跳转，不重新查询。 */
function goTo(target: number): void {
  if (target < 1 || target > sliced.value.pageCount || target === page.value) return;
  page.value = target;
}

function changePageSize(): void {
  page.value = 1;
}
</script>

<template>
  <div class="panel-body rg-body" :data-density="density" :lang="currentLocale()">
    <div v-if="stale || snapshotAt" class="ix-limit" role="status">
      {{ stale ? t('pro.old') + ' · ' + source?.instanceName + ' / ' + source?.dbName : t('pro.snapshot') }}
    </div>
    <div v-if="result || loading || error || info" class="panel-toolbar">
      <template v-if="result">
        <div v-if="selection" class="range-actions" @mousedown.prevent>
          <button
            type="button"
            class="btn result-copy-selection"
            :title="t('result.copySelectionHint')"
            @click="copySelection()"
          >
            <NavIcon name="copy" :size="13" />
            {{ t("result.copySelection") }} · {{ selectionLabel }}
          </button>
          <button
            type="button"
            class="copy-headers"
            role="checkbox"
            :aria-checked="rangeWithHeaders"
            @click="rangeWithHeaders = !rangeWithHeaders"
          >
            <span class="column-picker-check" :class="{ on: rangeWithHeaders }">
              <NavIcon v-if="rangeWithHeaders" name="check" :size="10" />
            </span>
            {{ t("result.includeHeaders") }}
          </button>
        </div>
        <div v-else class="result-stats">
          <span>{{ t("result.rows", { n: formatNumber(result.rowCount) }) }}</span>
          <span class="subtle">·</span>
          <span v-if="snapshotAt" class="ix-date">{{ new Date(snapshotAt).toLocaleString() }}</span>
          <span v-else>{{ t("result.elapsed", { time: formatElapsed(result.elapsedMs) }) }}</span>
        </div>
        <span v-if="result.affectedRows > 0" class="subtle">
          · {{ t("result.affected", { n: formatNumber(result.affectedRows) }) }}
        </span>
        <span v-if="result.masked" class="badge warn">{{ t("result.masked") }}</span>
        <span v-if="result.secondsBehindMaster" class="badge">
          {{ t("result.replicaDelay", { value: result.secondsBehindMaster }) }}
        </span>
        <span v-if="result.warning" class="badge warn" :title="result.warning">
          {{ t("result.warning") }}
        </span>
        <span v-if="info" class="subtle" :title="info">{{ info }}</span>
      </template>
      <span class="spacer"></span>
      <template v-if="result && result.columns.length > 0">
        <div class="result-search-group">
          <ResultSearchInput v-model="columnSearch" column />
          <ResultSearchInput ref="searchInput" v-model="search" />
          <span
            v-if="filtering && !noColumns"
            class="result-search-count"
            :class="{ 'is-empty': noMatches }"
            role="status"
            aria-live="polite"
          >
            {{
              t("result.searchMatches", {
                n: formatNumber(matchedIndexes.length),
                total: formatNumber(result.rows.length),
              })
            }}
          </span>
        </div>
        <div class="wb-commands">
          <button
            class="btn ghost"
            :disabled="exporting || noMatches"
            :title="selection ? t('pro.excel') : exportHint"
            @mousedown.prevent
            @click="exportExcel(!!selection)"
          >
            {{ t(selection ? "pro.excel" : "result.exportExcel") }}
          </button>
          <div class="copy-menu-wrap" @mousedown.prevent>
            <button
              class="btn ghost"
              :disabled="noMatches"
              ref="copyButton" :aria-expanded="copyOpen"
              :title="t('result.copyMenuHint')"
              @click="toggleCopy"
            >
              {{ excelText ? t("pro.text") : t("result.copy") }}
              <NavIcon name="chevron" :size="11" class="menu-caret" />
            </button>
            <ResultPopover v-if="copyOpen" :anchor="copyButton" v-bind="copyAt" :label="t('result.copy')" menu @close="copyOpen = false">
            <div class="copy-menu" @mousedown.prevent>
              <button type="button" class="copy-headers" role="menuitemcheckbox" :aria-checked="excelText"
                :title="t('pro.textHint')" @click="excelText = !excelText">
                <span class="column-picker-check" :class="{ on: excelText }">
                  <NavIcon v-if="excelText" name="check" :size="10" />
                </span>{{ t('pro.text') }}
              </button>
              <button v-if="selection" type="button" role="menuitem" :title="t('pro.maskHint')" @click="copyMasked(rangeBlock(), rangeWithHeaders)">{{ t("pro.maskRange") }}</button>
              <button type="button" role="menuitem" :title="t('pro.maskHint')" @click="copyMasked(visibleTable(), tableWithHeaders)">{{ t("pro.maskTable") }}</button>
              <button type="button" role="menuitem" @click="pickCopy('csv')">
                {{ t("result.copyCsv") }}
              </button>
              <button type="button" role="menuitem" @click="pickCopy('tsv')">
                {{ t("result.copyTsv") }}
              </button>
              <button type="button" role="menuitem" @click="pickCopy('markdown')">
                {{ t("result.copyMarkdown") }}
              </button>
              <button
                type="button"
                class="copy-headers"
                role="menuitemcheckbox"
                :aria-checked="tableWithHeaders"
                @click="tableWithHeaders = !tableWithHeaders"
              >
                <span class="column-picker-check" :class="{ on: tableWithHeaders }">
                  <NavIcon v-if="tableWithHeaders" name="check" :size="10" />
                </span>
                {{ t("result.tableHeaders") }}
              </button>
            </div>
            </ResultPopover>
          </div>
          <div class="column-picker-wrap">
            <button
              ref="pickerButton"
              class="btn ghost"
              :aria-expanded="pickerOpen"
              :title="t('result.columnPickerHint')"
              @click="togglePicker"
            >
              <NavIcon name="columns" :size="12" />
              {{ t("result.columnPicker") }}
            </button>
          </div>
        </div>
      </template>
    </div>

    <div v-if="limited" class="ix-limit" role="status">
      {{ t("ix.atLimit", {n: rowLimit}) }}
    </div>
    <PivotTable v-if="pivot && result" :result="result" :indexes="viewRows.map(entry => entry.index)" :limited="limited"
      @close="pivot = false" @copy="(text, label) => emit('copy', text, label)" />
    <div v-if="result && duplicateKeys.length" class="rg-active wb-duplicate">
      <button @click="checkDuplicates">{{ t("wb.duplicates") }} · <span>{{ duplicateKeys.map(i => result!.columns[i]).join(" + ") }}</span></button>
      <strong>{{ t('wb.counts', { groups: repeated.groups, rows: repeated.counts.size }) }}</strong>
      <label><input type="checkbox" v-model="onlyDuplicates" />{{ t('wb.onlyDuplicates') }}</label>
      <button class="rg-link" @click="applyKeys([])">{{ t("wb.stop") }}</button>
    </div>
    <ToolDialog v-if="checking && result" :title="t('wb.duplicates')" @close="checking = false">
      <KeyFields v-model="draftKeys" :fields="result.columns" :label="t('wb.groupBy')" />
      <span class="subtle">{{ t('wb.groupScope', { n: filteredIndexes.length }) }}</span>
      <template #actions>
        <button class="btn primary" :disabled="!draftKeys.length" @click="applyKeys(draftKeys)">{{ t('wb.check') }}</button>
      </template>
    </ToolDialog>
    <div v-if="result && (filters.size || pinned.length)" class="rg-active">
      <button v-for="i in pinned" :key="'pin' + i" :title="t('grid.unpin')" @click="pin(i)">
        <NavIcon name="pin" :size="13" />{{ result.columns[i] }}<NavIcon name="close" :size="10" />
      </button>
      <button v-for="[i, rule] in filters" :key="'filter' + i" :title="t('grid.clearFilter')" @click="setFilter(i)">
        <NavIcon name="filter" :size="13" />
        <span>{{ result.columns[i] }} · {{ t('grid.' + rule.mode) }} {{ filterSummary(rule) }}</span>
        <NavIcon name="close" :size="10" />
      </button>
      <button v-if="filters.size" class="rg-link" @click="filters.clear()">{{ t("grid.clearAll") }}</button>
    </div>

    <div v-if="loading" class="empty">
      <span class="spinner"></span>
      <span>{{ t("app.loading") }}</span>
    </div>
    <div v-else-if="error" class="error-box">{{ error }}</div>
    <QueryStart v-else-if="!result" :modifier="modifier" @recent="emit('recent', $event)" @history="emit('history')" />
    <div v-else-if="result.columns.length === 0" class="empty">
      <strong>{{ t("result.noColumns") }}</strong>
      <span>{{ info }}</span>
    </div>

    <div v-else-if="noColumns" class="result-no-match" role="status">
      {{ t("result.noVisibleColumns") }}
    </div>
    <template v-else>
      <div class="grid-wrap">
        <table ref="table" class="data-table rg-table">
          <thead>
            <tr>
              <th class="row-index">#</th>
              <th
                v-for="(index, colIndex) in visibleIdx"
                :key="`${result.columns[index]}-${index}`"
                class="result-sort-header"
                :data-column="index"
                :class="{ 'rg-frozen': pinned.includes(index), 'range-axis': selection && colIndex >= selection.left && colIndex <= selection.right }"
                @contextmenu.prevent="openFilter(index, $event)"
                scope="col"
                :aria-sort="sort?.column === index ? sort.direction : undefined"
                :style="{ width: widths[index] ? widths[index] + 'px' : undefined, left: pinned.includes(index) ? 'var(--pin-' + index + ')' : undefined }"
              >
                <div class="rg-head">
                <button
                  type="button"
                  class="result-sort-button"
                  :title="[result.columns[index], columnLabels[index], sortHint(index)].filter(Boolean).join(' · ')"
                  @click="toggleSort(index)"
                >
                  <span class="field-heading">
                    <template
                      v-for="(piece, at) in highlightSegments(result.columns[index], columnNeedle)"
                      :key="at"
                    >
                      <mark v-if="piece.match" class="result-match">{{ piece.text }}</mark>
                      <template v-else>{{ piece.text }}</template>
                    </template>
                    <span v-if="showNotes && props.notes?.[index]" class="ix-comment" :title="props.notes[index]">
                      <template v-for="(piece, at) in highlightSegments(props.notes[index], columnNeedle)" :key="at">
                        <mark v-if="piece.match" class="result-match">{{ piece.text }}</mark>
                        <template v-else>{{ piece.text }}</template>
                      </template>
                    </span>
                    <span v-if="showTypes && result.columnTypes?.[index]" class="col-type">
                      {{ result.columnTypes[index] }}
                    </span>
                  </span>
                  <svg width="10" height="14" viewBox="0 0 10 14" fill="currentColor" aria-hidden="true">
                    <path class="sort-up" d="M1 6 5 1 9 6Z" />
                    <path class="sort-down" d="M1 8 5 13 9 8Z" />
                  </svg>
                </button>
                <button type="button" class="rg-filter-trigger rg-icon"
                  :class="{ active: filters.has(index) || pinned.includes(index) }"
                  :title="t('grid.filter') + ' · ' + result.columns[index]"
                  :aria-label="t('grid.filter') + ' · ' + result.columns[index]"
                  :aria-expanded="filterPanel?.column === index" @click="openFilter(index, $event)">
                  <NavIcon :name="pinned.includes(index) && !filters.has(index) ? 'pin' : 'filter'" :size="13" />
                </button>
                </div>
                <span class="col-resize" @mousedown="startResize(index, $event)"></span>
              </th>
            </tr>
          </thead>
          <tbody
            @pointerdown="startSelection"
            @mousedown.right.prevent
            @contextmenu="openContext"
            @focusout="clearSelection"
            @keydown="onCellKeydown"
            @copy="onCellCopy"
            @dblclick="onCellCopy"
          >
            <tr v-for="(entry, rowIndex) in sliced.items" :key="entry.index" :data-row="entry.index"
              :class="{ 'wb-repeated': repeated.counts.has(entry.index) }">
              <td
                class="row-index"
                :class="{ 'range-axis': selection && rowIndex >= selection.top && rowIndex <= selection.bottom }"
                :title="filtering || sort ? t('result.originalRow', { n: entry.index + 1 }) : undefined"
              >
                {{ entry.index + 1 }}
                <b v-if="repeated.counts.has(entry.index)" class="wb-times">×{{ repeated.counts.get(entry.index) }}</b>
              </td>
              <td
                v-for="(index, colIndex) in visibleIdx"
                :key="index"
                class="result-cell"
                :data-column="index"
                :tabindex="rowIndex === 0 && colIndex === 0 ? 0 : -1"
                :class="[cellClass(entry.row[index], rowIndex, colIndex), { 'rg-frozen': pinned.includes(index) }]"
                :style="pinned.includes(index) ? { left: 'var(--pin-' + index + ')' } : undefined"
                :title="formatCell(entry.row[index]) + '\n' + t('result.cellCopyHint')"
                aria-keyshortcuts="Control+C Meta+C"
              >
                <template v-if="searching">
                  <template
                    v-for="(piece, at) in highlightSegments(displayCell(entry.row[index], result.columnTypes?.[index]), needle)"
                    :key="at"
                  >
                    <mark v-if="piece.match" class="result-match">{{ piece.text }}</mark>
                    <template v-else>{{ piece.text }}</template>
                  </template>
                </template>
                <template v-else>{{ displayCell(entry.row[index], result.columnTypes?.[index]) }}</template>
                <span v-if="timestamps && timestampText(entry.row[index])" class="ix-time" :title="t('ix.timestamps')">
                  {{ timestampText(entry.row[index]) }}
                </span>
              </td>
            </tr>
            <tr v-if="noMatches">
              <td class="result-no-match" :colspan="visibleIdx.length + 1">
                {{ t("result.searchNoMatch") }}
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <div v-if="stats" class="rg-stats" role="status">
        <span>{{ t("grid.count") }} <b>{{ stats.count }}</b></span>
        <template v-if="stats.numeric">
          <span>{{ t("grid.numeric") }} <b>{{ stats.numeric }}</b></span>
          <span>{{ t("grid.sum") }} <b>{{ stats.sum }}</b></span>
          <span>{{ t("grid.avg") }} <b>{{ stats.avg }}</b></span>
          <span>{{ t("grid.min") }} <b>{{ stats.min }}</b></span>
          <span>{{ t("grid.max") }} <b>{{ stats.max }}</b></span>
        </template>
      </div>

      <!-- 分页沿用查询历史页签的版式：记录区间 + 每页条数 + 页码窗口 -->
      <div class="pager history-pager result-pager">
        <span class="history-pager-info">
          {{
            filtering
              ? t("result.searchRange", { from: range.from, to: range.to, total: sliced.total })
              : t("result.recordsRange", { from: range.from, to: range.to, total: sliced.total })
          }}
        </span>
        <label class="history-pager-size">
          <span>{{ t("result.pageSizePrefix") }}</span>
          <span class="select-shell">
            <select
              v-model.number="pageSize"
              :aria-label="t('result.pageSize')"
              @change="changePageSize"
            >
              <option v-for="size in sizeChoices" :key="size" :value="size">{{ size }}</option>
            </select>
            <NavIcon name="chevron" :size="12" class="select-caret" />
          </span>
          <span>{{ t("result.pageSizeSuffix") }}</span>
        </label>
        <span class="spacer"></span>
        <div class="history-pages">
          <button
            class="history-page-step"
            :disabled="sliced.page <= 1"
            :title="t('result.prev')"
            :aria-label="t('result.prev')"
            @click="goTo(sliced.page - 1)"
          >
            <NavIcon name="chevron" :size="12" class="history-page-prev" />
          </button>
          <template v-for="(item, index) in pageItems" :key="`${item}-${index}`">
            <span v-if="item === 'gap'" class="history-page-gap" aria-hidden="true">…</span>
            <button
              v-else
              class="history-page-num"
              :class="{ 'is-active': Number(item) === sliced.page }"
              :aria-current="Number(item) === sliced.page ? 'page' : undefined"
              :aria-label="t('result.pageAria', { page: Number(item) })"
              @click="goTo(Number(item))"
            >
              {{ item }}
            </button>
          </template>
          <button
            class="history-page-step"
            :disabled="sliced.page >= sliced.pageCount"
            :title="t('result.next')"
            :aria-label="t('result.next')"
            @click="goTo(sliced.page + 1)"
          >
            <NavIcon name="chevron" :size="12" />
          </button>
        </div>
      </div>
    </template>

    <ResultPopover v-if="filterPanel && result" :key="filterPanel.column"
      :x="filterPanel.x" :y="filterPanel.y" :label="result.columns[filterPanel.column]"
      @close="filterPanel = undefined">
      <ResultFilter :name="result.columns[filterPanel.column]" :values="filterOptions"
        :filter="filters.get(filterPanel.column)" :pinned="pinned.includes(filterPanel.column)"
        @apply="setFilter(filterPanel.column, $event)" @close="filterPanel = undefined"
        @pin="pin(filterPanel.column)" />
    </ResultPopover>
    <RepairPreview v-if="repair" :input="repair" @close="repair=undefined" @copy="(text,label) => emit('copy',text,label)" />
    <TraceLink v-if="trace!==undefined" :trace="trace" :template="traceTemplate" @close="trace=undefined" @configure="trace=undefined; emit('configure')" />
    <ResultMenu v-if="context" @repair="openRepair" @trace="trace=$event" @mask="copyMasked(context.block, rangeWithHeaders)" :excel-text="excelText" :x="context.x" :y="context.y" :block="context.block"
      :value="context.value" :field="context.field" :source="source"
      :pinned="pinned.includes(context.column)" :can-hide="visibleIdx.length > 1"
      @related="(field,cells) => emit('related',field,cells)"
      @action="menuAction" @close="context = undefined" @copy="(text, label) => emit('copy', text, label)" />
    <ResultInspector v-if="inspector && result" :result="result" :row="inspector.row"
      :column="inspector.column" :notes="props.notes" :status="noteStatus" @close="inspector = undefined"
      @copy="(text, label) => emit('copy', text, label)" />

    <ColumnPickerPanel
      v-if="pickerOpen && result && result.columns.length > 0"
      :columns="result?.columns ?? []"
      v-model:show-notes="showNotes" v-model:show-types="showTypes"
      :column-types="columnLabels" :order="order" :pinned="pinned" :remember="!!source" :timestamps="timestamps"
      @move="moveColumn" @reset="resetLayout" @times="timestamps = !timestamps"
      :visible="visible"
      :anchor="pickerAnchor"
      @toggle="toggleColumn"
      @show-all="showAllColumns"
      @close="pickerOpen = false"
    />
  </div>
</template>
