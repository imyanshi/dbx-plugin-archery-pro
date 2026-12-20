import type { Cell } from "../types";
import { formatCell, type CellRange } from "./result";

export type ColumnFilter =
  | { mode: "values" | "exclude"; values: Set<Cell> }
  | { mode: "contains" | "equals"; text: string }
  | { mode: "empty" | "filled" | "null" }
  | { mode: "range"; min: string; max: string };

interface Decimal {
  units: bigint;
  scale: number;
}

// 金额和长 ID 可能是字符串。转为十进制定点数，避免先经 Number 丢失精度。
function decimal(value: Cell | undefined): Decimal | null {
  if (value == null || typeof value === "boolean") return null;
  const match = /^([+-]?)(\d*)(?:\.(\d*))?(?:e([+-]?\d+))?$/i.exec(String(value).trim());
  if (!match || (!match[2] && !match[3])) return null;
  const exp = Number(match[4] ?? 0);
  if (Math.abs(exp) > 1000) return null;
  const fraction = match[3] ?? "";
  const units = BigInt(match[1] + match[2] + fraction);
  const scale = fraction.length - exp;
  return scale < 0 ? { units: units * 10n ** BigInt(-scale), scale: 0 } : { units, scale };
}

function atScale(n: Decimal, scale: number): bigint {
  return n.units * 10n ** BigInt(scale - n.scale);
}

function compare(a: Decimal, b: Decimal): bigint {
  const scale = Math.max(a.scale, b.scale);
  return atScale(a, scale) - atScale(b, scale);
}

function display(units: bigint, scale: number): string {
  if (!scale) return String(units);
  const digits = (units < 0n ? -units : units).toString().padStart(scale + 1, "0");
  const frac = digits.slice(-scale).replace(/0+$/, "");
  return (units < 0n ? "-" : "") + digits.slice(0, -scale) + (frac ? "." + frac : "");
}

export function validRange(min: string, max: string): boolean {
  const low = decimal(min);
  const high = decimal(max);
  if ((!low && !high) || (min && !low) || (max && !high)) return false;
  return !low || !high || compare(low, high) <= 0n;
}

function matches(filter: ColumnFilter): (v: Cell) => boolean {
  switch (filter.mode) {
    case "values": return v => filter.values.has(v);
    case "exclude": return v => !filter.values.has(v);
    case "empty": return v => v === null || v === "";
    case "filled": return v => v !== null && v !== "";
    case "null": return v => v === null;
    case "equals": return v => v !== null && String(v) === filter.text;
    case "contains": {
      const needle = filter.text.toLowerCase();
      return v => v !== null && String(v).toLowerCase().includes(needle);
    }
    case "range": {
      const min = decimal(filter.min);
      const max = decimal(filter.max);
      return v => {
        const n = decimal(v);
        return !!n && (!min || compare(n, min) >= 0n) && (!max || compare(n, max) <= 0n);
      };
    }
  }
}

/** 右键排除在本列原条件上收窄，不把其他列筛掉的行固化进当前列。 */
export function excludeValue(current: ColumnFilter | undefined, value: Cell, rows: Cell[][], col: number): ColumnFilter {
  if (!current || current.mode === "exclude") {
    return { mode: "exclude", values: new Set(current?.values).add(value) };
  }
  const test = matches(current);
  const values = new Set<Cell>();
  for (const row of rows) {
    const cell = row[col] ?? null;
    if (cell !== value && test(cell)) values.add(cell);
  }
  return { mode: "values", values };
}

export function filterRows(
  rows: Cell[][], indexes: number[], filters: ReadonlyMap<number, ColumnFilter>, except?: number,
): number[] {
  const tests = Array.from(filters, ([col, filter]) => ({ col, test: matches(filter) }))
    .filter(({ col }) => col !== except);
  return tests.length ? indexes.filter(i => tests.every(({ col, test }) => test(rows[i][col] ?? null))) : indexes;
}

export function selectionStats(items: {row: Cell[]}[], columns: number[], area: CellRange) {
  let count = 0;
  let numeric = 0;
  let sum = 0n;
  let min = 0n;
  let max = 0n;
  let scale = 0;
  for (let r = area.top; r <= area.bottom; r++) {
    for (let c = area.left; c <= area.right; c++) {
      const cell = items[r].row[columns[c]];
      if (cell == null || cell === "") continue;
      count++;
      const value = decimal(cell);
      if (!value) continue;
      if (value.scale > scale) {
        const factor = 10n ** BigInt(value.scale - scale);
        sum *= factor;
        min *= factor;
        max *= factor;
        scale = value.scale;
      }
      const units = atScale(value, scale);
      if (!numeric || min > units) min = units;
      if (!numeric || max < units) max = units;
      sum += units;
      numeric++;
    }
  }
  if (!numeric) return { count, numeric };
  const precision = Math.max(8, scale);
  const scaled = atScale({ units: sum, scale }, precision);
  const half = BigInt(numeric) / 2n;
  const mean = (scaled + (sum < 0n ? -half : half)) / BigInt(numeric);
  return { count, numeric, sum: display(sum, scale), avg: display(mean, precision),
    min: display(min, scale), max: display(max, scale) };
}

/** 校验 JSON 后只重排空白，避免丢失长整数、重复键和原始转义。 */
export function prettyJson(text: string): string | null {
  if (!/^\s*[\[{]/.test(text)) return null;
  try { JSON.parse(text); } catch { return null; }
  let depth = 0;
  const newline = () => "\n" + "  ".repeat(Math.min(depth, 80));
  return text.replace(/"(?:\\.|[^"\\])*"|\{\s*\}|\[\s*\]|[{}\[\],:]|\s+/g, token => {
    if (token.startsWith('"')) return token;
    if (token === "{" || token === "[") { depth++; return token + newline(); }
    if (token === "}" || token === "]") { depth--; return newline() + token; }
    if (token === ",") return "," + newline();
    if (token === ":") return ": ";
    return token.trim();
  });
}

export function filterSummary(filter: ColumnFilter): string {
  if ("text" in filter) return filter.text;
  if ("values" in filter) {
    const first = [...filter.values].slice(0, 3).map(v => v === "" || v === "NULL" ? JSON.stringify(v) : formatCell(v));
    return first.length ? first.join(", ") + (filter.values.size > 3 ? " …" : "") : "∅";
  }
  return filter.mode === "range" ? (filter.min || "−∞") + " … " + (filter.max || "∞") : "";
}
