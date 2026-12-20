import { describe, expect, it, vi } from "vitest";
import { templateSlots } from "./sql";
import { createResultPanel } from "./panels";
import { copyLayout, defaultLayout, fillTemplate, layoutKey, pivotRows, timestampText, validLayout } from "./result-insights";
import { readSnapshot, snapshotText } from "./snapshot";
import { jsonLines } from "./content-view";
import { prettyJson } from "./result-tools";

vi.mock("../api", () => ({ archeryApi: {} }));

describe("template values", () => {
  it("does not substitute inside comments, identifiers, or strings", () => {
    const sql = "SELECT '{{keep}}', `{{col}}` FROM t /* {{a}} */ WHERE a={{ 单号 }} -- {{b}}\nAND b={{单号}}";
    expect(templateSlots(sql).map(s => s.name)).toEqual(["单号", "单号"]);
    const params = new Map([["单号", { value: "O'Neil\\x{{other}}", numeric: false }]]);
    expect(fillTemplate(sql, params, "mysql")).toBe(
      "SELECT '{{keep}}', `{{col}}` FROM t /* {{a}} */ WHERE a='O''Neil\\\\x{{other}}' -- {{b}}\nAND b='O''Neil\\\\x{{other}}'",
    );
  });
  it("requires every value and keeps decimal and long integer literals intact", () => {
    const params = new Map([["id", { value: "9007199254740993", numeric: true }]]);
    expect(fillTemplate("select {{id}}", params, "mysql")).toBe("select 9007199254740993");
    expect(fillTemplate("select {{id}}, {{other}}", params, "mysql")).toBeNull();
    for (const value of ["", " ", "1,2", "1 + 1"]) {
      params.set("id", { value, numeric: true });
      expect(fillTemplate("select {{id}}", params, "mysql")).toBeNull();
    }
  });
});

describe("result layout and statistics", () => {
  it("isolates column layouts by database, source table and exact projection", () => {
    const source = { dbType: "mysql", instanceName: "demo", dbName: "shop", sql: "select * from orders" };
    const columns = ["id", "amount"];
    const key = layoutKey(source, columns);
    expect(layoutKey({ ...source, dbName: "other" }, columns)).not.toBe(key);
    expect(layoutKey({ ...source, sql: "select * from items" }, columns)).not.toBe(key);
    expect(layoutKey(source, columns.slice().reverse())).not.toBe(key);
    const layout = { key, ...defaultLayout(2), pinned: [1] };
    expect(validLayout(layout)).toBeTruthy();
    expect(validLayout({ ...layout, order: [1, 1] })).toBeFalsy();
    expect(validLayout({ ...layout, pinned: [9] })).toBeFalsy();
    expect(validLayout({ ...layout, visible: [false, false] })).toBeFalsy();
    copyLayout(layout).pinned.pop();
    expect(layout.pinned).toEqual([1]);
  });
  it("counts all matching rows, excludes nonnumeric measures and avoids decimal drift", () => {
    const rows = [["x", 1, "0.1"], ["x", 1, ".2"], ["x", 1, null], ["x", 2, "text"], ["x", 1, 9]];
    expect(pivotRows(rows, [0, 1, 2, 3], [0, 1], 2)).toEqual([
      ["x", 1, 3, 2, "0.3", "0.15"], ["x", 2, 1, 0, null, null],
    ]);
    expect(pivotRows(rows, [1, 2, 3], [0], null)).toEqual([["x", 3]]);
  });
  it("keeps empty, null and literal NULL groups distinct", () => {
    expect(pivotRows([[null], [""], ["NULL"]], [0, 1, 2], [0], null)).toEqual([[null,1],["",1],["NULL",1]]);
  });
  it("recognizes seconds and milliseconds without converting other numeric strings", () => {
    const seconds = timestampText(1704067200);
    expect(seconds).toMatch(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/);
    expect(timestampText("1704067200123")).toBe(seconds + ".123");
    for (const v of [null, "0000000001", "170406720012", "1704067200.5", "2026-12-03"]) {
      expect(timestampText(v)).toBe("");
    }
  });
  it("maps JSON folds without converting long ids or dropping duplicate keys", () => {
    const lines = jsonLines(prettyJson('{"x":[9007199254740993],"x":"}"}')!);
    expect(lines[0].end).toBe(lines.length - 1);
    expect(lines[1].end).toBe(3);
    expect(lines[2].text).toBe("9007199254740993");
    expect(lines[4].text).toBe('"x": "}"');
  });
});

describe("snapshot files", () => {
  const panel = createResultPanel(1);
  panel.sql = "select id from private_table";
  panel.result = {
    columns: ["id", "value"], rows: [["001", null], ["002", false]], rowCount: 2,
    affectedRows: 0, elapsedMs: 1, masked: true,
  };
  panel.view.visible = [true, false];
  panel.notes = ["单号", "值"];
  const file = snapshotText(panel, "before");
  it("round trips all cells and comments but no SQL, target or filters", () => {
    expect(file).not.toContain("private_table");
    const restored = readSnapshot(file, 3, "快照")!;
    expect(restored.locked).toBe(true);
    expect(restored.result?.rows).toEqual(panel.result?.rows);
    expect(restored.result?.masked).toBe(true);
    expect(restored.notes).toEqual(panel.notes);
    expect(restored.view.visible).toEqual([true, true]);
    expect(restored.source).toBeUndefined();
  });
  it("rejects invalid files before creating a result tab", () => {
    for (const rows of [[["a"]], [[1, {}]], [[true, ["a"]]], "wrong"]) {
      expect(readSnapshot(JSON.stringify({ ...JSON.parse(file), rows }), 2, "snapshot")).toBeNull();
    }
    expect(readSnapshot("not-json", 2, "snapshot")).toBeNull();
  });
});
