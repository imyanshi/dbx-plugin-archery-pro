import { describe, expect, it, vi } from "vitest";
import { compareResults, duplicates } from "./result-analysis";
import { readSheet, sheetSql } from "./sheet-sql";
import { createResultPanel, duplicatePanel, targetResultPanel } from "./panels";

vi.mock("../api", () => ({ archeryApi: {} }));

describe("result keys", () => {
  const a = { columns: ["tenant", "id", "amount"], rows: [[2, 5, null], [1, 5, "10"], [2, 7, 100]] };
  const b = { columns: ["amount", "id", "tenant"], rows: [["10", 5, 1], ["", 5, 2], [100, 4, 2]] };

  it("aligns rows and columns by name, not position", () => {
    const diff = compareResults(a, b, ["tenant", "id"]);
    expect(diff).toMatchObject({
      counts: { changed: 1, same: 1, added: 1, removed: 1 },
      fields: [{ name: "amount", left: 2, right: 0 }],
      rows: [
        { kind: "changed", key: [2, 5] }, { kind: "same", key: [1, 5] },
        { kind: "removed", key: [2, 7] }, { kind: "added", key: [2, 4] },
      ],
    });
  });

  it("flags a field present on one side even if the value is null", () => {
    const left = { columns: ["id"], rows: [[1]] };
    const right = { columns: ["id", "name"], rows: [[1, null]] };
    expect(compareResults(left, right, ["id"])).toMatchObject({ counts: { changed: 1 } });
  });

  it("rejects ambiguous, missing, null, or nonunique keys", () => {
    expect(compareResults(a, b, ["id"])).toBe("duplicateKey");
    expect(compareResults(a, b, ["amount"])).toBe("blankKey");
    expect(compareResults(a, b, ["bad"])).toBe("needKey");
    expect(compareResults({ columns: ["id", "id"], rows: [] }, b, ["id"])).toBe("duplicateColumn");
  });

  it("counts repeats within the filtered set without joining strings or coercing types", () => {
    const rows = [[1, null], ["1", null], [1, ""], [1, null], ["a,b", "c"], ["a", "b,c"], [1, null]];
    const found = duplicates(rows, [0, 1, 2, 3, 4, 5], [0, 1]);
    expect(found.groups).toBe(1);
    expect([...found.counts]).toEqual([[0, 2], [3, 2]]);
  });
});

describe("spreadsheet SQL", () => {
  it("handles multiline Excel quoting, tabs and trailing empty fields", () => {
    expect(readSheet('a\t"b\t""c""\r\nd"\t\r\n')).toEqual([["a", 'b\t"c"\nd', ""]]);
    expect(readSheet('a\t"b')).toBeNull();
  });

  it("keeps leading zeros, quotes literals and deduplicates complete tuples", () => {
    const sheet = "id\tname\r\n00001\tO'Neil\r\n00001\tO'Neil\r\n00001\tother\r\n";
    expect(sheetSql(sheet, true, "", "IN", "mysql", "")).toEqual({
      count: 2, removed: 1,
      sql: "(`id`, `name`) IN (\n  ('00001', 'O''Neil'),\n  ('00001', 'other')\n)",
    });
    expect(sheetSql(sheet, true, "", "CASE WHEN", "mysql", "")).toBe("conflict");
  });

  it("uses paired WHERE expressions and multiple key fields for CASE", () => {
    expect(sheetSql("1\t2\n3\t4", false, "a,b", "WHERE", "postgres", "")).toMatchObject({
      sql: 'WHERE (("a" = \'1\' AND "b" = \'2\')\n   OR ("a" = \'3\' AND "b" = \'4\'))',
    });
    expect(sheetSql("1\t2\tx", false, "a,b,c", "CASE WHEN", "mysql", "")).toMatchObject({
      sql: "CASE\n  WHEN `a` = '1' AND `b` = '2' THEN 'x'\n  ELSE NULL\nEND",
    });
    expect(sheetSql("98000000000000001", false, "id", "CASE WHEN", "mysql", "O'Neil")).toMatchObject({
      sql: "CASE\n  WHEN `id` = '98000000000000001' THEN 'O''Neil'\n  ELSE NULL\nEND",
    });
  });

  it("does not produce SQL from missing columns or incomplete input", () => {
    expect(sheetSql("1\t2\n3", false, "a,b", "WHERE", "mysql", "")).toBe("ragged");
    expect(sheetSql("1\t2", false, "id", "WHERE", "mysql", "")).toBe("badNames");
    expect(sheetSql("a\tb\n", true, "", "WHERE", "mysql", "")).toBe("emptySheet");
    expect(sheetSql("1\t2", false, "a,b", "IN", "sqlserver", "")).toBe("tuple");
  });
});

describe("result protection", () => {
  it("does not overwrite locked results through a fallback from History", () => {
    const a = createResultPanel(1);
    const b = createResultPanel(2);
    b.locked = true;
    expect(targetResultPanel([a, b], b.id)).toBeUndefined();
    expect(targetResultPanel([a, b], "panel-history")).toBeUndefined();
    expect(targetResultPanel([a, b], a.id)).toBe(a);
  });
  it("copies independent view state including multi-value filters", () => {
    const panel = createResultPanel(1);
    panel.view.filters.set(0, { mode: "values", values: new Set(["a", "b"]) });
    panel.view.pinned.push(2);
    panel.locked = true;
    const clone = duplicatePanel(panel, 2, "copy");
    const filter = clone.view.filters.get(0)!;
    if ("values" in filter) filter.values.delete("a");
    clone.view.pinned.pop();
    expect(panel.view.filters.get(0)).toEqual({ mode: "values", values: new Set(["a", "b"]) });
    expect(panel.view.pinned).toEqual([2]);
    expect(clone.locked).toBe(false);
  });
});
