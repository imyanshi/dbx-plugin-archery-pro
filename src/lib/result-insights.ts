import type { Cell, ColumnLayout, ResultSource } from "../types";
import type { ResultView } from "./panels";
import { allVisible } from "./column-picker";
import { selectionStats } from "./result-tools";
import { sourceTable, sqlCopy } from "./result-sql";
import { templateSlots } from "./sql";

export interface ParamValue { value: string; numeric: boolean }

export function fillTemplate(sql: string, params: Map<string, ParamValue>, dbType: string) {
  const { literal } = sqlCopy(dbType);
  let output = "";
  let pos = 0;
  for (const { start, end, name } of templateSlots(sql)) {
    const item = params.get(name);
    if (!item || !item.value.length) return null;
    if (item.numeric && !/^[+-]?\d+(\.\d+)?$/.test(item.value)) return null;
    output += sql.slice(pos, start) + (item.numeric ? item.value : literal(item.value));
    pos = end;
  }
  return output + sql.slice(pos);
}

export function layoutKey(source: ResultSource, columns: string[]) {
  return JSON.stringify([source.instanceName, source.dbName, sourceTable(source), columns]);
}

export function defaultLayout(size: number) {
  return {
    order: Array.from({ length: size }, (_, i) => i),
    visible: allVisible(size), pinned: [] as number[], widths: {} as Record<number, number>,
  };
}

export function copyLayout(view: ColumnLayout | ResultView) {
  return { order: [...view.order], visible: [...view.visible], pinned: [...view.pinned], widths: { ...view.widths } };
}

export function validLayout(layout: ColumnLayout) {
  if (!layout || typeof layout.key !== "string" || !Array.isArray(layout.visible)) return false;
  const n = layout.visible.length;
  const indexes = (list: number[]) => Array.isArray(list) && new Set(list).size === list.length &&
    list.every(i => Number.isInteger(i) && i >= 0 && i < n);
  return layout.visible.every(v => typeof v === "boolean") && layout.visible.some(Boolean) &&
    indexes(layout.order) && layout.order.length === n && indexes(layout.pinned) &&
    layout.widths && typeof layout.widths === "object" &&
    Object.entries(layout.widths).every(([key, value]) => /^\d+$/.test(key) && +key < n && Number.isFinite(value) && value >= 60);
}

export function timestampText(value: Cell | undefined): string {
  if (value == null) return "";
  const digits = String(value);
  if (!/^[1-9]\d{9}(\d{3})?$/.test(digits)) return "";
  const stamp = new Date(Number(digits) * (digits.length === 10 ? 1000 : 1));
  const pad = (n: number) => String(n).padStart(2, "0");
  const day = [stamp.getFullYear(), pad(stamp.getMonth() + 1), pad(stamp.getDate())].join("-");
  const clock = [stamp.getHours(), stamp.getMinutes(), stamp.getSeconds()].map(pad).join(":");
  return day + " " + clock + (digits.length === 13 ? "." + digits.slice(-3) : "");
}

export function pivotRows(rows: Cell[][], indexes: number[], keys: number[], measure: number | null): Cell[][] {
  if (!keys.length) return [];
  const groups = new Map<string, { fields: Cell[]; items: { row: Cell[] }[] }>();
  for (const i of indexes) {
    const row = rows[i];
    const fields = keys.map(c => row[c] ?? null);
    const key = JSON.stringify(fields);
    let group = groups.get(key);
    if (!group) {
      group = { fields, items: [] };
      groups.set(key, group);
    }
    group.items.push({ row });
  }
  return Array.from(groups.values(), ({ fields, items }) => {
    if (measure === null) return [...fields, items.length];
    const stats = selectionStats(items, [measure], { top: 0, bottom: items.length - 1, left: 0, right: 0 });
    return [...fields, items.length, stats.numeric, stats.sum ?? null, stats.avg ?? null];
  });
}
