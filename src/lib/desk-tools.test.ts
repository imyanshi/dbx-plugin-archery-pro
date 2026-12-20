import { describe, expect, it } from "vitest";
import { readTools, lookup, maskText, traceDestination } from "./desk-tools";
import { repairPreview, type RepairInput } from "./repair-preview";
import { excelTsv } from "./result";

describe("desk queries", () => {
  it("loads local templates as data without accepting a log redirect", () => {
    const template = { tenant: "SELECT {{tenant_num}}", chain: "SELECT {{tenant_num}}, {{request_num}}" };
    expect(readTools(JSON.stringify({ ...template, trace: "https://example.com" }))).toEqual(template);
    expect(lookup(template.chain, "A'B", "X-7", "mysql")).toBe("SELECT 'A''B', 'X-7'");
    expect(lookup(template.chain, "A", "", "mysql")).toBeNull();
    for (const body of ["{", "null", "{}", '{"tenant":1,"chain":""}', '{"tenant":"","chain":"SELECT {{unknown}}"}']) {
      expect(readTools(body)).toBeNull();
    }
  });

  it("formats only integer strings as Excel text formulas", () => {
    const copy = excelTsv(null, [["012", "90071992547409931234", "=A1+1", "-12.3"]]);
    expect(copy).toBe('="012"\t="90071992547409931234"\t\'=A1+1\t-12.3');
  });

  it("masks common contacts without losing sheet delimiters", () => {
    expect(maskText("13812345678\t11010119900101001X\na@example.com")).toBe("138****5678\t110101********001X\na***@example.com");
  });

  it("never places trace data in the authority", () => {
    expect(traceDestination("https://{traceId}.example.org/", "abc")).toBe("");
    expect(traceDestination("https://example.org/?q={traceId}", "abc&x=1")).toBe("");
    expect(traceDestination("https://example.org/#q={traceId}", "ab-123")).toBe("https://example.org/#q=ab-123");
  });
});

describe("repair preview", () => {
  const input: RepairInput = {
    source: { sql: "select * from orders", dbName: "shop", instanceName: "demo", dbType: "mysql" },
    column: 2, columns: ["id","tenant_id","note"], rows: [["00001",1,null],["00002",1,"can't"]],
  };
  it("rejects missing tenant keys, duplicate rows, joins, and masked results", () => {
    expect(repairPreview(input,[0],2,"x")).toBe("badKeys");
    expect(repairPreview(input,[1],2,"x")).toBe("badKeys");
    expect(repairPreview({ ...input, masked: true },[0,1],2,"x")).toBe("badSource");
    expect(repairPreview({ ...input, source: { ...input.source, sql:"SELECT * FROM orders JOIN x ON x.id = orders.id" } },[0,1],2,"x")).toBe("badSource");
  });

  it("guards both directions with the current value and preserves NULLs", () => {
    const result = repairPreview(input,[0,1],2,"new");
    if (typeof result === "string") throw new Error(result);
    expect(result.count).toBe(2);
    expect(result.update).toContain("<=> NULL");
    expect(result.update).toContain("<=> 'can''t'");
    expect(result.rollback).toContain("= NULL");
    expect(result.rollback).toContain("<=> 'new'");
    expect(result.verify).toContain("'00001'");
  });
});
