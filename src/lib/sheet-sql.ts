import { dialectFor } from "./sql";
import { sqlCopy } from "./result-sql";

export type SheetMode = "IN" | "WHERE" | "CASE WHEN";

// Excel 剪贴板是 TSV。带换行或制表符的值由双引号包裹，内部双引号写两次。
export function readSheet(text: string): string[][] | null {
  const input = text.replace(/\r\n?/g, "\n");
  const rows: string[][] = [];
  let row: string[] = [];
  let value = "";
  let quoted = false;
  let closed = false;
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (quoted) {
      if (ch !== '"') value += ch;
      else if (input[i + 1] === '"') { value += '"'; i++; }
      else { quoted = false; closed = true; }
    } else if (ch === "\t" || ch === "\n") {
      row.push(value);
      if (ch === "\n") {
        rows.push(row);
        row = [];
      }
      value = "";
      closed = false;
    } else if (closed) return null;
    else if (ch === '"' && !value) quoted = true;
    else value += ch;
  }
  if (quoted) return null;
  if (row.length || value || closed) rows.push([...row, value]);
  return rows;
}

export function sheetSql(input: string, header: boolean, names: string, mode: SheetMode, dbType: string, then: string) {
  const parsed = readSheet(input);
  if (!parsed) return "badQuotes";
  const columns = (header ? parsed.shift() ?? [] : names.split(/[,，]/)).map(name => name.trim());
  if (!parsed.length) return "emptySheet";
  const width = parsed[0].length;
  if (parsed.some(row => row.length !== width)) return "ragged";
  if (columns.length !== width || columns.some(name => !name) || new Set(columns).size !== width) return "badNames";
  const rows = [...new Map(parsed.map(row => [JSON.stringify(row), row])).values()];
  const { identifier, literal, where, inCondition } = sqlCopy(dbType);
  let sql: string;
  if (mode === "WHERE") sql = where({ columns, rows });
  else if (mode === "CASE WHEN") {
    const keys = width === 1 ? columns : columns.slice(0, -1);
    const seen = new Set<string>();
    const lines = ["CASE"];
    for (const row of rows) {
      const key = JSON.stringify(row.slice(0, keys.length));
      if (seen.has(key)) return "conflict";
      seen.add(key);
      const match = keys.map((name, i) => identifier(name) + " = " + literal(row[i])).join(" AND ");
      lines.push("  WHEN " + match + " THEN " + literal(width === 1 ? then : row[width - 1]));
    }
    lines.push("  ELSE NULL", "END");
    sql = lines.join("\n");
  } else if (width === 1) sql = inCondition(columns[0], rows.map(row => row[0]));
  else {
    if (["sqlserver", "sqlite"].includes(dialectFor(dbType) ?? "")) return "tuple";
    const tuple = (cells: string[]) => "(" + cells.join(", ") + ")";
    sql = tuple(columns.map(identifier)) + " IN (\n  " + rows.map(row => tuple(row.map(literal))).join(",\n  ") + "\n)";
  }
  return { sql, count: rows.length, removed: parsed.length - rows.length };
}
