import { sqlCopy, sourceTable } from "./result-sql";
import type { Cell, ResultSource, TableGrid } from "../types";

export interface RepairInput extends TableGrid {
  source: ResultSource;
  column: number;
  masked?: boolean;
}

export function repairPreview(input: RepairInput, keys: number[], column: number, value: Cell | undefined) {
  const { columns, rows, source } = input;
  const table = sourceTable(source);
  if (input.masked || !table || !source.dbName || !/^(mysql|mariadb|tidb)$/i.test(source.dbType)
      || new Set(columns.map(c => c.toLowerCase())).size !== columns.length) return "badSource";
  const tenant = columns.findIndex(c => c.toLowerCase() === "tenant_id");
  if (!keys.length || keys.includes(column) || (tenant !== -1 && !keys.includes(tenant))) return "badKeys";
  const seen = new Set<string>();
  for (const row of rows) {
    const tuple = keys.map(i => row[i]);
    const key = JSON.stringify(tuple.map(String));
    if (tuple.some(v => v == null || v === "") || seen.has(key)) return "badKeys";
    seen.add(key);
    if ([...tuple, row[column], value].some(v =>
      (typeof v === "number" && Number.isInteger(v) && !Number.isSafeInteger(v)) ||
      (typeof v === "string" && /[\0\x1a]/.test(v))) || row[column] === undefined) return "badNumber";
  }
  if (value === undefined) return "same";
  const changed = rows.filter(row => row[column] !== value &&
    !(row[column] != null && value != null && String(row[column]) === String(value)));
  if (!changed.length) return "same";
  const { identifier, literal } = sqlCopy(source.dbType);
  const target = identifier(source.dbName) + "." + identifier(table);
  const field = identifier(columns[column]);
  const match = (row: Cell[]) => keys.map(k => identifier(columns[k]) + " = " + literal(row[k])).join(" AND ");
  const change = (row: Cell[], old: Cell, next: Cell) =>
    "UPDATE " + target + " SET " + field + " = " + literal(next) + "\nWHERE " +
    match(row) + " AND " + field + " <=> " + literal(old) + ";";
  const fields = [...keys, column].map(i => identifier(columns[i])).join(", ");
  return {
    count: changed.length,
    verify: "SELECT " + fields + " FROM " + target + "\nWHERE " + changed.map(r => "(" + match(r) + ")").join("\n   OR ") + ";",
    update: changed.map(r => change(r, r[column], value)).join("\n\n"),
    rollback: changed.map(r => change(r, value, r[column])).join("\n\n"),
  };
}
