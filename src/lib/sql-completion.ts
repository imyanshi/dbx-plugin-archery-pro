import { CompletionContext, ifNotIn, type CompletionSource } from "@codemirror/autocomplete";
import { hoverTooltip } from "@codemirror/view";
import type { EditorState } from "@codemirror/state";
import { syntaxTree } from "@codemirror/language";
import {
  MSSQL, MySQL, PLSQL, PostgreSQL, SQLite, StandardSQL, schemaCompletionSource,
  type SQLDialect,
} from "@codemirror/lang-sql";
import { archeryApi, getConnectionId } from "../api";
import type { InstanceItem } from "../types";
import { dialectFor } from "./sql";

export interface SqlCompletionTarget {
  instance: Pick<InstanceItem, "id" | "name" | "dbType">;
  dbName: string;
}

const dialects: Record<string, SQLDialect> = {
  mysql: MySQL, postgresql: PostgreSQL, sqlserver: MSSQL, sqlite: SQLite, plsql: PLSQL,
};

export function editorDialect(dbType: string): SQLDialect {
  return dialects[dialectFor(dbType) ?? ""] ?? StandardSQL;
}

const namesByResource = new Map<string, Promise<string[]>>();

export function resourceNames(target: SqlCompletionTarget, tbName?: string): Promise<string[]> {
  const { instance, dbName } = target;
  const key = JSON.stringify([getConnectionId(), instance.name, dbName, tbName]);
  const cached = namesByResource.get(key);
  if (cached) return cached;
  const request = archeryApi.resources({
    instanceName: instance.name,
    instanceId: instance.id,
    dbName,
    resourceType: tbName ? "column" : "table",
    tbName,
  }).then(
    (rows) => rows.map((row) => row.name).filter(Boolean),
    (error) => {
      namesByResource.delete(key);
      throw error;
    },
  );
  namesByResource.set(key, request);
  return request;
}

export function listSqlTables(target: SqlCompletionTarget): Promise<string[]> {
  return resourceNames(target);
}

const tableSources = new WeakMap<string[], CompletionSource>();
const relations = /^(from|join|update|into|table)$/i;
const relationPrefix = /\b(?:from|join|update|into|table)\s+[^\s,;]*$/i;

function identifier(text: string): string {
  const quote = text[0];
  const end = quote === "[" ? "]" : quote;
  return quote && '`"['.includes(quote) && text.endsWith(end)
    ? text.slice(1, -1).replaceAll(end + end, end)
    : text;
}

export interface FieldInfo { name: string; type: string; note: string }
const details = new Map<string, Promise<FieldInfo[]>>();

export function fieldDetails(target: SqlCompletionTarget, table: string) {
  const { instance, dbName } = target;
  const key = JSON.stringify([getConnectionId(), instance.name, dbName, table]);
  const old = details.get(key);
  if (old) return old;
  const request = (async () => {
    const [names, grid] = await Promise.all([
      resourceNames(target, table).catch(() => []),
      Promise.resolve().then(() => archeryApi.tableMeta({
        instanceName: instance.name, instanceId: instance.id, dbName, tbName: table, dbType: instance.dbType,
      })).then(meta => meta.desc).catch(() => undefined),
    ]);
    const map = new Map<string, FieldInfo>();
    for (const name of names) map.set(name, { name, type: "", note: "" });
    if (grid) {
      const index = (pattern: RegExp) => grid.columns.findIndex(v => pattern.test(v));
      const field = index(/^(field|name|column_name|列名|字段名|字段)$/i);
      const type = index(/^(type|column_type|data_type|字段类型|数据类型|类型)$/i);
      const length = index(/^(length|character_maximum_length|长度|字段长度)$/i);
      const note = index(/^(comment|column_comment|description|列说明|备注|字段说明|注释|列注释|字段注释)$/i);
      for (const row of grid.rows) {
        const name = String(row[field] ?? "");
        if (!name) continue;
        let kind = String(row[type] ?? "");
        if (row[length] && !kind.includes("(")) kind += "(" + row[length] + ")";
        map.set(name, { name, type: kind, note: String(row[note] ?? "") });
      }
    }
    if (!map.size) details.delete(key);
    return [...map.values()];
  })();
  if (details.size >= 150) details.delete(details.keys().next().value!);
  details.set(key, request);
  return request;
}

function statementAt(state: EditorState, pos: number) {
  let node = syntaxTree(state).resolveInner(pos, -1);
  while (node.parent && node.name !== "Statement") node = node.parent;
  if (node.name === "Script") {
    const previous = node.childBefore(pos);
    if (previous?.name === "Statement" && !state.sliceDoc(previous.to - 1, pos).includes(";")) return previous;
  }
  return node;
}

function references(state: EditorState, pos: number, tables: string[], db: string) {
  const known = new Set(tables);
  const refs = new Map<string, string>();
  const text = (token: { from: number; to: number }) => state.sliceDoc(token.from, token.to);
  for (let token = statementAt(state, pos).firstChild; token; token = token.nextSibling) {
    if (token.name !== "Keyword" || !relations.test(text(token))) continue;
    const table = token.nextSibling;
    if (!table || !table.name.endsWith("Identifier")) continue;
    const parts = text(table).split(".").map(identifier);
    const name = parts.pop()!;
    if (!known.has(name) || (parts.length && parts.join(".") !== db)) continue;
    let alias = table.nextSibling;
    if (alias && /^as$/i.test(text(alias))) alias = alias.nextSibling;
    refs.set(alias?.name.endsWith("Identifier") ? identifier(text(alias)) : name, name);
  }
  return refs;
}

export function fieldHover(target: SqlCompletionTarget) {
  return hoverTooltip(async ({ state }, pos) => {
    const word = state.wordAt(pos);
    if (!word || !syntaxTree(state).resolveInner(word.to, -1).name.endsWith("Identifier")) return null;
    const name = state.sliceDoc(word.from, word.to);
    const owner = state.sliceDoc(Math.max(0, word.from - 128), word.from).match(/([\p{L}\w$]+)\.$/u)?.[1];
    const refs = references(state, pos, await listSqlTables(target).catch(() => []), target.dbName);
    const lines = await Promise.all([...refs].map(async ([alias, table]) => {
      if (owner && owner !== alias && owner !== table) return "";
      const field = (await fieldDetails(target, table)).find(f => f.name.toLowerCase() === name.toLowerCase());
      return field ? [table + "." + name, field.type, field.note].filter(Boolean).join("   ·   ") : "";
    }));
    if (!lines.some(Boolean)) return null;
    return { pos: word.from, end: word.to, above: true, create() {
      const dom = document.createElement("div");
      dom.className = "field-tip";
      dom.textContent = lines.filter(Boolean).join("\n");
      return { dom };
    } };
  }, { hoverTime: 350 });
}

export function sqlMetadataCompletion(target: SqlCompletionTarget, dialect: SQLDialect): CompletionSource {
  return ifNotIn(["String", "LineComment", "BlockComment"], async (context) => {
    const { state, pos } = context;
    const statement = statementAt(state, pos);
    const before = state.sliceDoc(Math.max(statement.from, pos - 200), pos);
    const tablePosition = relationPrefix.test(before);
    const join = /\b(?:on|and)\s+$/i.test(before);
    if (!join && !tablePosition && !context.explicit && !/[\p{L}\p{N}_.$`"\[\]]$/u.test(before)) return null;

    const tables: string[] = await listSqlTables(target).catch(() => []);
    if (context.aborted || tables.length === 0) return null;
    let tableSource = tableSources.get(tables);
    if (!tableSource) {
      tableSource = schemaCompletionSource({
        dialect,
        schema: Object.fromEntries(tables.map((name) => [name.replaceAll(".", "\\."), []])),
      });
      tableSources.set(tables, tableSource);
    }
    if (tablePosition) {
      return /\s$/.test(before) && !context.explicit
        ? tableSource(new CompletionContext(state, pos, true))
        : tableSource(context);
    }

    const refs = references(state, pos, tables, target.dbName);
    const prefix = before.match(/([\p{L}\w$]+)\.[\p{L}\w$]*$/u)?.[1];
    if (prefix && tables.includes(prefix) && !refs.has(prefix)) refs.set(prefix, prefix);
    if (!refs.size) return tableSource(context);
    const groups = await Promise.all([...refs].map(async ([alias, table]) => ({
      alias, table, fields: await fieldDetails(target, table),
    })));
    if (context.aborted) return null;
    if (join && groups.length > 1) {
      const last = groups[groups.length - 1];
      const options = groups.slice(0, -1).flatMap(group => group.fields
        .filter(f => /_(id|num|code|no|key)$/i.test(f.name) && last.fields.some(other => other.name === f.name))
        .map(f => ({ label: group.alias + "." + f.name + " = " + last.alias + "." + f.name, type: "property", detail: f.note })));
      if (options.length) return { from: pos, options };
    }
    const visible = groups.filter(g => !prefix || g.alias === prefix || g.table === prefix);
    const fields = visible.flatMap(g => g.fields.map(f => ({ ...f, table: g.table })));
    const descriptions = new Map<string, string[]>();
    for (const f of fields) {
      const found = descriptions.get(f.name) ?? [];
      found.push([f.table, f.type, f.note].filter(Boolean).join(" · "));
      descriptions.set(f.name, found);
    }
    const names = [...descriptions.keys()];
    const result = prefix
      ? { from: pos - before.slice(before.lastIndexOf(".") + 1).length, options: names.map(label => ({ label, type: "property" })) }
      : await schemaCompletionSource({ dialect, schema: names })(context);
    if (!result) return null;
    return { ...result, options: result.options.map(option => {
      const detail = descriptions.get(identifier(option.label))?.join(" / ");
      return { ...option, detail, info: detail || undefined };
    }) };
  });
}
