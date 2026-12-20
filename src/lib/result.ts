// Modified by imyanshi for Archery Pro, based on nixing178/dbx-plugin-archery v0.1.0.
import type { Cell } from "../types";

export function formatCell(value: Cell | undefined): string {
  if (value === null || value === undefined) return "NULL";
  if (typeof value === "boolean") return value ? "true" : "false";
  return String(value);
}

/** 仅用于网格展示；保留服务器时区和小数秒，不经过 Date 或浮点数转换。 */
export function displayCell(value: Cell | undefined, type = ""): string {
  const text = formatCell(value);
  if (typeof value !== "string" || (value[4] !== "-" && value[4] !== "/")) return text;
  if (type && !/^(?:date|datetime2?|timestamp(?:tz)?|smalldatetime)\b/i.test(type)) {
    return text;
  }
  const match = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?(\.\d+)?(Z|[+-]\d{2}:?\d{2})?)?$/.exec(text);
  if (!match) return text;
  const [, year, month, day, hour, minute, second = "00", fraction = "", zone = ""] = match;
  const date = year + "-" + month.padStart(2, "0") + "-" + day.padStart(2, "0");
  if (!hour) return date;
  return date + " " + hour.padStart(2, "0") + ":" + minute + ":" + second + fraction + zone;
}

export function numericCell(value: Cell | undefined, type = ""): boolean {
  if (typeof value === "number") return true;
  if (typeof value !== "string" || !/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(value)) return false;
  if (!type) return !/^0\d/.test(value);
  return /^(?:u?int(?:eger|8|16|32|64)?|(?:tiny|small|medium|big)int|long(?:long)?|short|tiny|number|numeric|(?:new)?decimal|float(?:32|64)?|double|real|money)\b/i.test(type);
}

export interface ResultSort {
  column: number;
  direction: "ascending" | "descending";
}

/** Archery 可能把金额和长整型 ID 返回为字符串。每行只转换一次排序键。 */
function sortKey(value: Cell | undefined): number | bigint | string | null {
  if (value == null) return null;
  if (typeof value !== "string") return Number(value);
  const text = value.trim();
  if (/^[+-]?\d{16,}$/.test(text)) return BigInt(text);
  if (/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(text)) return Number(text);
  return value;
}

/** 仅排序命中行的索引。相同值保留查询原序，NULL 和缺失值始终排最后。 */
export function sortRowIndexes(
  rows: readonly Cell[][],
  indexes: readonly number[],
  sort: ResultSort,
  locale: string,
): number[] {
  const collator = new Intl.Collator(locale, { numeric: true });
  const direction = sort.direction === "ascending" ? 1 : -1;
  const entries = indexes.map((index) => ({ index, key: sortKey(rows[index][sort.column]) }));
  entries.sort(({ key: a }, { key: b }) => {
    if (a === b) return 0;
    if (a === null) return 1;
    if (b === null) return -1;
    if (typeof a === "string") {
      return typeof b === "string" ? direction * collator.compare(a, b) : direction;
    }
    if (typeof b === "string") return -direction;
    return a < b ? -direction : a > b ? direction : 0;
  });
  return entries.map(({ index }) => index);
}

/** 结果搜索的命中片段：match 为 true 的片段在网格里加高亮。 */
export interface HighlightSegment {
  text: string;
  match: boolean;
}

/**
 * 结果搜索：按渲染文本做大小写不敏感的子串匹配，只扫传入的列下标（可见列）。
 * query 为空时返回全部行下标，与「没搜索」等价。
 */
export function matchRowIndexes(
  rows: readonly Cell[][],
  indexes: readonly number[],
  query: string,
  types?: readonly string[],
): number[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return rows.map((_, index) => index);
  const hits: number[] = [];
  rows.forEach((row, rowIndex) => {
    for (const index of indexes) {
      const raw = formatCell(row[index]);
      const displayed = displayCell(row[index], types?.[index]);
      if (raw.toLowerCase().includes(needle) || (displayed !== raw && displayed.toLowerCase().includes(needle))) {
        hits.push(rowIndex);
        return;
      }
    }
  });
  return hits;
}

/** 把文本切成命中 / 未命中片段，保留原文大小写；query 为空时整段不命中。 */
export function highlightSegments(text: string, query: string): HighlightSegment[] {
  const needle = query.trim();
  if (!needle || !text) return text ? [{ text, match: false }] : [];
  const haystack = text.toLowerCase();
  const lowered = needle.toLowerCase();
  const segments: HighlightSegment[] = [];
  let from = 0;
  let at = haystack.indexOf(lowered, from);
  while (at !== -1) {
    if (at > from) segments.push({ text: text.slice(from, at), match: false });
    segments.push({ text: text.slice(at, at + needle.length), match: true });
    from = at + needle.length;
    at = haystack.indexOf(lowered, from);
  }
  if (from < text.length) segments.push({ text: text.slice(from), match: false });
  return segments;
}

export function escapeDelimited(value: Cell | undefined, delimiter: string): string {
  const text = value === null || value === undefined ? "" : String(value);
  const needsQuote =
    text.includes(delimiter) ||
    text.includes('"') ||
    text.includes("\n") ||
    text.includes("\r");
  if (!needsQuote) return text;
  return `"${text.replace(/"/g, '""')}"`;
}

/** columns 为 null 时只复制数据，第一行不留空行。 */
export function toDelimited(
  columns: string[] | null,
  rows: Cell[][],
  delimiter = ",",
): string {
  const lines: string[] = [];
  if (columns) lines.push(columns.map((name) => escapeDelimited(name, delimiter)).join(delimiter));
  for (const row of rows) {
    lines.push(row.map((value) => escapeDelimited(value, delimiter)).join(delimiter));
  }
  return lines.join("\r\n");
}

export const toCsv = (columns: string[] | null, rows: Cell[][]): string =>
  toDelimited(columns, rows, ",");

export const toTsv = (columns: string[] | null, rows: Cell[][]): string =>
  toDelimited(columns, rows, "\t");

/** Only validated integer strings can become Excel text formulas. */
export function excelCell(value: Cell | undefined): string {
  const text = formatCell(value);
  if (/^-?(?:0\d+|\d{16,})$/.test(text)) return '="' + text + '"';
  return /^\s*[=+@-]/.test(text) && !/^[+-]?\d+(\.\d+)?$/.test(text) ? "'" + text : text;
}
export function excelTsv(header: string[] | null, rows: Cell[][]) {
  const lines = header ? [header, ...rows] : rows;
  return lines.map(row => row.map(cell => {
    const text = excelCell(cell);
    return text.startsWith('="') ? text : escapeDelimited(text, "\t");
  }).join("\t")).join("\r\n");
}

export interface CellRange {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

/** Excel 粘贴：列名与数据共用同一组可见列下标，保留屏幕顺序。 */
export function rangeToTsv(
  items: readonly { row: Cell[] }[],
  visibleColumns: readonly number[],
  range: CellRange,
  columnNames?: readonly string[],
): string {
  const columns = visibleColumns.slice(range.left, range.right + 1);
  const header = columnNames ? columns.map((i) => columnNames[i]) : null;
  const rows = items.slice(range.top, range.bottom + 1)
    .map(({ row }) => columns.map((i) => formatCell(row[i])));
  return toTsv(header, rows);
}

export function toMarkdown(columns: string[], rows: Cell[][]): string {
  const escape = (value: Cell | undefined) =>
    formatCell(value).replace(/\|/g, "\\|").replace(/\r?\n/g, "<br>");
  const lines = [
    `| ${columns.map(escape).join(" | ")} |`,
    `| ${columns.map(() => "---").join(" | ")} |`,
  ];
  for (const row of rows) {
    lines.push(`| ${row.map(escape).join(" | ")} |`);
  }
  return lines.join("\n");
}

export interface PageSlice<T> {
  items: T[];
  page: number;
  pageCount: number;
  total: number;
}

/** 结果页每页条数候选；实际可选项再按查询目标行数上限裁剪。 */
export const PAGE_SIZE_PRESETS: readonly number[] = [30, 50, 100, 200, 500, 1000];

/**
 * 结果页可选每页条数：不超过查询目标行数上限，上限本身补成一档（如 300 → 200/300）。
 * limit ≤ 0 表示不限（Archery 的 -1），此时用完整候选。
 */
export function pageSizeChoices(
  limit: number,
  presets: readonly number[] = PAGE_SIZE_PRESETS,
): number[] {
  const cap = Number.isFinite(limit) && limit > 0 ? Math.max(1, Math.floor(limit)) : 0;
  if (cap === 0) return [...presets];
  const sizes = presets.filter((size) => size <= cap);
  if (!sizes.includes(cap)) sizes.push(cap);
  return sizes.sort((a, b) => a - b);
}

/** 默认每页 30 条；上限更小时退到不超过上限的最大一档。 */
export function defaultPageSize(
  limit: number,
  preferred = 30,
  presets: readonly number[] = PAGE_SIZE_PRESETS,
): number {
  const choices = pageSizeChoices(limit, presets);
  const smaller = choices.filter((size) => size <= preferred);
  return smaller.length > 0 ? smaller[smaller.length - 1] : choices[0];
}

export function paginate<T>(items: T[], page: number, pageSize: number): PageSlice<T> {
  const size = Math.max(1, Math.floor(pageSize));
  const total = items.length;
  const pageCount = Math.max(1, Math.ceil(total / size));
  const current = Math.min(Math.max(1, Math.floor(page)), pageCount);
  const start = (current - 1) * size;
  return {
    items: items.slice(start, start + size),
    page: current,
    pageCount,
    total,
  };
}

export function formatNumber(value: number): string {
  if (!Number.isFinite(value)) return String(value);
  const text = String(Math.trunc(value));
  const negative = text.startsWith("-");
  const digits = negative ? text.slice(1) : text;
  const grouped = digits.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return negative ? `-${grouped}` : grouped;
}

export function formatElapsed(milliseconds: number): string {
  if (!Number.isFinite(milliseconds) || milliseconds < 0) return "0 ms";
  if (milliseconds < 1000) return `${Math.round(milliseconds)} ms`;
  return `${(milliseconds / 1000).toFixed(2)} s`;
}

export function truncate(text: string, max = 80): string {
  if (text.length <= max) return text;
  return `${text.slice(0, Math.max(0, max - 1))}…`;
}
