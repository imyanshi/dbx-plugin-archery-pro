import type { Cell, ResultSource, TableGrid } from "../types";
import { dialectFor } from "./sql";
import { editorDialect } from "./sql-completion";

/** 只推断能确认来源的单表、直接字段查询，不把联表/计算列的别名当作表字段。 */
export function sourceTable(source: ResultSource): string | null {
  const { sql, dbType, dbName } = source;
  const tree = editorDialect(dbType).language.parser.parse(sql);
  const statement = tree.topNode.getChild("Statement");
  if (!statement || tree.topNode.getChildren("Statement").length !== 1) return null;
  const tokens: string[] = [];
  for (let child = statement.firstChild; child; child = child.nextSibling) {
    if (!child.name.endsWith("Comment")) tokens.push(sql.slice(child.from, child.to));
  }
  const from = tokens.findIndex(v => /^from$/i.test(v));
  if (!/^select$/i.test(tokens[0]) || from < 2 || !tokens[from + 1]) return null;
  if (tokens.some(v => /^(join|union|except|intersect|apply)$/i.test(v))) return null;
  const name = /^[\p{L}\p{N}_$]+$/u;
  const unquote = (v: string) => v.replace(/^(?:`([^`]+)`|"([^"]+)"|\[([^\]]+)\])$/, "$1$2$3");
  const parts = tokens[from + 1].split(".").map(unquote);
  if (parts.length > 2 || !parts.every(v => name.test(v))) return null;
  if (parts.length === 2 && parts[0] !== dbName) return null;
  const tail = tokens.slice(from + 2);
  const clause = tail.findIndex(v => /^(where|group|order|limit|having|offset|fetch|for|;)$/i.test(v));
  const alias = tail.slice(0, clause < 0 ? tail.length : clause);
  if (/^as$/i.test(alias[0])) alias.shift();
  if (alias.length > 1 || (alias.length && !name.test(unquote(alias[0])))) return null;
  const fields = tokens.slice(1, from).join(" ").replace(/^distinct\s+/i, "").replace(/\.\s+\*/g, ".*");
  if (!fields.split(",").every(field => field.trim().split(".").every(v => v === "*" || name.test(unquote(v))))) return null;
  return parts[parts.length - 1];
}

export function columnNotes(grid: TableGrid): Map<string, string> {
  const name = grid.columns.findIndex(v => /^(field|name|column_name|列名|字段名|字段)$/i.test(v));
  const note = grid.columns.findIndex(v => /^(comment|column_comment|description|列说明|备注|字段说明|注释|列注释|字段注释)$/i.test(v));
  const map = new Map<string, string>();
  if (name >= 0 && note >= 0) {
    for (const row of grid.rows) {
      if (row[name] != null && row[note]) map.set(String(row[name]), String(row[note]));
    }
  }
  return map;
}

export interface CopyBlock {
  columns: string[];
  rows: Cell[][];
}

export function blockJson({ columns, rows }: CopyBlock): string {
  const unique = new Set(columns).size === columns.length;
  const data = unique ? rows.map(row => Object.fromEntries(columns.map((name, i) => [name, row[i]]))) : { columns, rows };
  return JSON.stringify(data, null, 2);
}

export function sqlCopy(dbType: string) {
  const dialect = dialectFor(dbType);
  const mysql = dialect === "mysql" || dialect === "hive" || dialect === "spark" || dialect === "bigquery";
  const open = mysql ? "`" : dialect === "sqlserver" ? "[" : '"';
  const close = open === "[" ? "]" : open;
  const identifier = (name: string) => open + name.replaceAll(close, close + close) + close;
  function literal(value: Cell): string {
    if (value == null) return "NULL";
    if (typeof value === "boolean") {
      if (dialect === "sqlserver" || dialect === "plsql") return value ? "1" : "0";
      return value ? "TRUE" : "FALSE";
    }
    if (typeof value === "number") return String(value);
    const text = mysql ? value.replaceAll("\\", "\\\\") : value;
    return (dialect === "sqlserver" ? "N'" : "'") + text.replaceAll("'", "''") + "'";
  }

  function inCondition(name: string, cells: Cell[]): string {
    const values = new Set(cells);
    const hasNull = values.delete(null);
    const field = identifier(name);
    const isNull = field + " IS NULL";
    if (!values.size) return isNull;
    const list = field + " IN (" + [...values].map(literal).join(", ") + ")";
    return hasNull ? "(" + list + " OR " + isNull + ")" : list;
  }

  function where({ columns, rows }: CopyBlock): string {
    if (columns.length === 1 && rows.length > 1) {
      return "WHERE " + inCondition(columns[0], rows.map(row => row[0]));
    }
    const clauses = new Set(rows.map(row => columns.map((column, i) =>
      identifier(column) + (row[i] == null ? " IS NULL" : " = " + literal(row[i])),
    ).join(" AND ")));
    const conditions = [...clauses];
    return "WHERE " + (conditions.length === 1 ? conditions[0] : "((" + conditions.join(")\n   OR (") + "))");
  }

  function insert(table: string, { columns, rows }: CopyBlock): string {
    const target = table.split(".").map(part => identifier(part.trim())).join(".");
    const prefix = "INSERT INTO " + target + " (" + columns.map(identifier).join(", ") + ") VALUES ";
    return rows.map(row => prefix + "(" + row.map(literal).join(", ") + ");").join("\n");
  }
  return { identifier, literal, inCondition, where, insert };
}
