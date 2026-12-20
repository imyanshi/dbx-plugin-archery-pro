import type { Cell, QueryResult, ResultPanelTab } from "../types";
import { createResultPanel } from "./panels";
import { defaultLayout } from "./result-insights";

export const MAX_SNAPSHOT = 5 * 1024 * 1024;
const format = "archery.result.v1";

// 仅保存显式选择的查询结果，不序列化工作台、SQL、连接或鉴权信息。
export function snapshotText(panel: ResultPanelTab, title: string) {
  const result = panel.result!;
  return JSON.stringify({
    format, title, at: panel.snapshotAt ?? new Date().toISOString(), limit: panel.limitNum,
    columns: result.columns, types: result.columnTypes ?? [], rows: result.rows,
    masked: result.masked === true, notes: panel.notes ?? [],
  });
}

function strings(items: unknown): items is string[] {
  return Array.isArray(items) && items.every(item => typeof item === "string");
}

function isCell(value: unknown): value is Cell {
  return value === null || typeof value === "boolean" || typeof value === "string" || Number.isFinite(value);
}

export function readSnapshot(text: string, index: number, prefix: string): ResultPanelTab | null {
  let data;
  try { data = JSON.parse(text); } catch { return null; }
  if (data?.format !== format || typeof data.title !== "string" || typeof data.at !== "string" ||
      !Number.isFinite(Date.parse(data.at)) || !Number.isSafeInteger(data.limit) ||
      !strings(data.columns) || !data.columns.length || !strings(data.types) || !strings(data.notes) ||
      typeof data.masked !== "boolean" || !Array.isArray(data.rows) ||
      !data.rows.every((row: unknown) => Array.isArray(row) && row.length === data.columns.length && row.every(isCell))) {
    return null;
  }
  const result: QueryResult = {
    columns: data.columns, columnTypes: data.types, rows: data.rows,
    rowCount: data.rows.length, masked: data.masked, affectedRows: 0, elapsedMs: 0,
  };
  const panel = createResultPanel(index);
  Object.assign(panel.view, defaultLayout(result.columns.length));
  return {
    ...panel, result, locked: true, limitNum: data.limit, snapshotAt: data.at,
    notes: data.notes, title: prefix + " · " + data.title.slice(0, 80),
  };
}
