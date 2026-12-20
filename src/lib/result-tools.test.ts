import { describe, expect, it, vi } from "vitest";
import { excludeValue, filterRows, prettyJson, selectionStats, validRange, type ColumnFilter } from "./result-tools";
import { blockJson, columnNotes, sourceTable, sqlCopy } from "./result-sql";

vi.mock("../api", () => ({ archeryApi: {} }));

describe("local result filters", () => {
  const rows = [["AB", "9007199254740993"], ["abc", "9007199254740992"], ["c", 0], [null, 5], ["", false]];
  const indexes = [0, 1, 2, 3, 4];
  it("intersects search and filters, skipping the current column in its value picker", () => {
    const filters = new Map<number, ColumnFilter>([
      [0, { mode: "contains", text: "aB" }],
      [1, { mode: "range", min: "9007199254740993", max: "" }],
    ]);
    expect(filterRows(rows, indexes, filters)).toEqual([0]);
    expect(filterRows(rows, [1, 2], filters)).toEqual([]);
    expect(filterRows(rows, indexes, filters, 1)).toEqual([0, 1]);
    expect(validRange("9007199254740993", "9007199254740992")).toBe(false);
    expect(validRange("", "invalid")).toBe(false);
    expect(validRange("", "0")).toBe(true);
  });
  it("distinguishes NULL and empty text and keeps prior constraints on exclude", () => {
    const apply = (filter: ColumnFilter) => filterRows(rows, indexes, new Map([[0, filter]]));
    expect(apply({ mode: "null" })).toEqual([3]);
    expect(apply({ mode: "empty" })).toEqual([3, 4]);
    expect(apply(excludeValue({ mode: "empty" }, null, rows, 0))).toEqual([4]);
    expect(apply(excludeValue(excludeValue(undefined, "AB", rows, 0), "abc", rows, 0))).toEqual([2, 3, 4]);
  });
});

describe("selection and content", () => {
  it("counts only visible nonempty cells and sums decimal text without floating point drift", () => {
    const items = [{ row: [2, ".1", "9007199254740993", null] }, { row: [3, "-2e-1", "text", false] }];
    expect(selectionStats(items, [2, 1, 3], { top: 0, bottom: 1, left: 0, right: 2 })).toEqual({
      count: 5, numeric: 3, sum: "9007199254740992.9", avg: "3002399751580330.96666667",
      min: "-0.2", max: "9007199254740993",
    });
  });
  it("preserves long JSON numbers, escaped text and duplicate keys", () => {
    const raw = '{"id":9007199254740993,"id":"x, \\"y\\": {}"}';
    expect(prettyJson(raw)).toBe('{\n  "id": 9007199254740993,\n  "id": "x, \\"y\\": {}"\n}');
    expect(prettyJson("{broken")).toBeNull();
    const block = { columns: ["id", "id"], rows: [[1, 2]] };
    expect(JSON.parse(blockJson(block))).toEqual(block);
  });
});

describe("SQL clipboard and metadata", () => {
  const mysql = sqlCopy("mysql");
  it("deduplicates IN values and treats null as a separate condition", () => {
    expect(mysql.inCondition("a`b", ["001", "001", null])).toBe("(`a``b` IN ('001') OR `a``b` IS NULL)");
    expect(mysql.inCondition("id", [null])).toBe("`id` IS NULL");
  });
  it("preserves row pairing and quotes SQL text and identifiers", () => {
    const block = { columns: ["id", "key"], rows: [[1, null], [2, "O'Neil\\x"]] };
    expect(mysql.where(block)).toBe("WHERE ((`id` = 1 AND `key` IS NULL)\n   OR (`id` = 2 AND `key` = 'O''Neil\\\\x'))");
    expect(mysql.insert("demo.orders", block)).toBe(
      "INSERT INTO `demo`.`orders` (`id`, `key`) VALUES (1, NULL);\n" +
      "INSERT INTO `demo`.`orders` (`id`, `key`) VALUES (2, 'O''Neil\\\\x');",
    );
  });
  it("only requests comments for unambiguous single-table results", () => {
    const source = (sql: string) => sourceTable({ sql, dbType: "mysql", dbName: "shop", instanceName: "test" });
    expect(source("SELECT * FROM orders;")).toBe("orders");
    expect(source("SELECT o.id, o.amount FROM shop.orders o WHERE o.id=1")).toBe("orders");
    for (const sql of [
      "SELECT * FROM other.orders", "SELECT * FROM orders o JOIN items i ON i.id=o.id",
      "SELECT min(id) AS id FROM orders", "SELECT id AS amount FROM orders",
      "SELECT * FROM orders; SELECT * FROM items", "SELECT * FROM orders, items",
    ]) expect(source(sql), sql).toBeNull();
    expect(columnNotes({ columns: ["列名", "列说明"], rows: [["id", "单号"]] }).get("id")).toBe("单号");
  });
});
