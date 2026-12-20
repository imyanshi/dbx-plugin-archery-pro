import type { Cell, TableGrid } from "../types";

function keyOf(row: Cell[], indexes: number[]) {
  // 元组保留类型、空字符串、NULL 和字段边界，不拼接分隔符。
  return JSON.stringify(indexes.map(i => row[i] ?? null));
}

export function duplicates(rows: Cell[][], indexes: number[], keys: number[]) {
  const counts = new Map<number, number>();
  let groups = 0;
  if (keys.length) {
    const byKey = new Map<string, number[]>();
    for (const i of indexes) {
      const key = keyOf(rows[i], keys);
      const group = byKey.get(key);
      if (group) group.push(i);
      else byKey.set(key, [i]);
    }
    for (const group of byKey.values()) {
      if (group.length < 2) continue;
      groups++;
      for (const i of group) counts.set(i, group.length);
    }
  }
  return { counts, groups };
}

export type Change = "added" | "removed" | "changed" | "same";
export interface RowDiff {
  kind: Change;
  key: Cell[];
  before?: Cell[];
  after?: Cell[];
}

function indexRows(grid: TableGrid, keys: string[]) {
  const indexes = keys.map(key => grid.columns.indexOf(key));
  const rows = new Map<string, Cell[]>();
  for (const row of grid.rows) {
    if (indexes.some(i => row[i] == null || row[i] === "")) return "blankKey";
    const key = keyOf(row, indexes);
    if (rows.has(key)) return "duplicateKey";
    rows.set(key, row);
  }
  return rows;
}

export function compareResults(a: TableGrid, b: TableGrid, keys: string[]) {
  if ([a, b].some(grid => new Set(grid.columns).size !== grid.columns.length)) return "duplicateColumn";
  if (!keys.length || keys.some(key => !a.columns.includes(key) || !b.columns.includes(key))) return "needKey";
  const before = indexRows(a, keys);
  if (typeof before === "string") return before;
  const after = indexRows(b, keys);
  if (typeof after === "string") return after;
  const fields = Array.from(new Set([...a.columns, ...b.columns]))
    .filter(name => !keys.includes(name))
    .map(name => ({ name, left: a.columns.indexOf(name), right: b.columns.indexOf(name) }));
  const rows: RowDiff[] = [];
  const counts = { added: 0, removed: 0, changed: 0, same: 0 };
  for (const [id, left] of before) {
    const right = after.get(id);
    const kind = !right ? "removed" : fields.some(f =>
      f.left < 0 || f.right < 0 || left[f.left] !== right[f.right]) ? "changed" : "same";
    rows.push({ kind, key: JSON.parse(id), before: left, after: right });
    counts[kind]++;
  }
  for (const [id, right] of after) {
    if (before.has(id)) continue;
    rows.push({ kind: "added", key: JSON.parse(id), after: right });
    counts.added++;
  }
  return { fields, rows, counts };
}
