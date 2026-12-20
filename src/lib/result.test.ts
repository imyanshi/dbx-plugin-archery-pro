// Modified by imyanshi for Archery Pro, based on nixing178/dbx-plugin-archery v0.1.0.
import { describe, expect, it } from "vitest";
import type { Cell } from "../types";
import {
  defaultPageSize,
  escapeDelimited,
  formatCell,
  displayCell,
  numericCell,
  formatElapsed,
  formatNumber,
  highlightSegments,
  matchRowIndexes,
  pageSizeChoices,
  paginate,
  rangeToTsv,
  sortRowIndexes,
  toCsv,
  toMarkdown,
  toTsv,
  truncate,
} from "./result";

describe("formatCell", () => {
  it("renders null as NULL and keeps zero", () => {
    expect(formatCell(null)).toBe("NULL");
    expect(formatCell(undefined)).toBe("NULL");
    expect(formatCell(0)).toBe("0");
    expect(formatCell(false)).toBe("false");
  });
});

describe("grid presentation", () => {
  it("keeps identifiers distinct from numbers without rounding", () => {
    expect(numericCell("00012", "varchar(5)")).toBe(false);
    expect(numericCell("90071992547409931234", "bigint unsigned")).toBe(true);
    expect(numericCell("-2.50", "decimal(10,2)")).toBe(true);
    expect(displayCell("-2.50", "decimal(10,2)")).toBe("-2.50");
    expect(displayCell(null, "date")).toBe("NULL");
  });

  it("normalizes display dates while preserving offsets, search and raw copy", () => {
    const raw = "2026-02-03T09:04:05.120+08:00";
    expect(displayCell(raw, "timestamp(3)")).toBe("2026-02-03 09:04:05.120+08:00");
    expect(displayCell("2026/2/3 9:04", "DATETIME")).toBe("2026-02-03 09:04:00");
    expect(displayCell(raw, "varchar(80)")).toBe(raw);
    expect(matchRowIndexes([[raw]], [0], "03 09:", ["timestamp"])).toEqual([0]);
    expect(matchRowIndexes([[raw]], [0], "03T09:", ["timestamp"])).toEqual([0]);
    expect(formatCell(raw)).toBe(raw);
  });
});

describe("escaped export", () => {
  it("quotes delimiters, quotes and newlines", () => {
    expect(escapeDelimited("a,b", ",")).toBe('"a,b"');
    expect(escapeDelimited('say "hi"', ",")).toBe('"say ""hi"""');
    expect(escapeDelimited("line1\nline2", ",")).toBe('"line1\nline2"');
    expect(escapeDelimited(null, ",")).toBe("");
  });

  it("builds csv with header in column order", () => {
    const csv = toCsv(["id", "name"], [
      [1, "alpha,beta"],
      [2, null],
    ]);
    expect(csv).toBe('id,name\r\n1,"alpha,beta"\r\n2,');
  });

  it("builds tsv without quoting plain values", () => {
    expect(toTsv(["id", "name"], [[1, "alpha"]])).toBe("id\tname\r\n1\talpha");
  });

  it("copies a rectangle of displayed rows and columns without headers", () => {
    const items = [
      { row: ["skip"] },
      { row: ["skip", "B", "hidden", 0] },
      { row: ["skip", "A", "hidden", false] },
    ];
    expect(rangeToTsv(items, [0, 1, 3], { top: 1, bottom: 2, left: 1, right: 2 }))
      .toBe("B\t0\r\nA\tfalse");
  });

  it("includes only the selected visible headers, preserving aliases and escaping", () => {
    const items = [{ row: ["skip", "B", "hidden", 0, "last"] }];
    const names = ["id", '名"称', "hidden", "含\t税", "含\t税"];
    const area = { top: 0, bottom: 0, left: 1, right: 3 };
    expect(rangeToTsv(items, [0, 1, 3, 4], area, names))
      .toBe('"名""称"\t"含\t税"\t"含\t税"\r\nB\t0\tlast');
  });

  it("can omit headers from full table copies without an extra line", () => {
    const rows = [[1, "alpha"], [2, "beta"]];
    expect(toTsv(null, rows)).toBe("1\talpha\r\n2\tbeta");
    expect(toCsv(null, rows)).toBe("1,alpha\r\n2,beta");
  });

  it("preserves NULLs, blanks and quoted multiline values in the selected cells", () => {
    const items = [{ row: [null, "", 'a"b', "x\ty", "a\nb"] }];
    expect(rangeToTsv(items, [0, 1, 2, 3, 4], { top: 0, bottom: 0, left: 0, right: 4 }))
      .toBe('NULL\t\t"a""b"\t"x\ty"\t"a\nb"');
  });

  it("escapes pipes and newlines for markdown", () => {
    const markdown = toMarkdown(["a|b", "c"], [["x|y", null]]);
    expect(markdown.split("\n")[0]).toBe("| a\\|b | c |");
    expect(markdown.split("\n")[2]).toBe("| x\\|y | NULL |");
  });
});

describe("result sorting", () => {
  const rows: Cell[][] = [[10], ["2.25"], [null], ["-1.3"], [2.25], [], ["2.1"]];
  const indexes = [0, 1, 2, 3, 4, 5, 6];

  it("sorts numbers and decimal strings, preserving ties and putting NULLs last", () => {
    const sorted = sortRowIndexes(rows, indexes, { column: 0, direction: "ascending" }, "zh-CN");
    expect(sorted).toEqual([3, 6, 1, 4, 0, 2, 5]);
    expect(indexes).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(rows[0]).toEqual([10]);
  });

  it("keeps only matching indexes and does not reverse ties on descending", () => {
    const sorted = sortRowIndexes(rows, [1, 2, 3, 4, 5, 6], { column: 0, direction: "descending" }, "en");
    expect(sorted).toEqual([1, 4, 6, 3, 2, 5]);
  });

  it("uses natural text order and preserves large integer strings", () => {
    const data = [["item10", "9007199254740993"], ["item2", "9007199254740992"]];
    for (const column of [0, 1]) {
      expect(sortRowIndexes(data, [0, 1], { column, direction: "ascending" }, "en")).toEqual([1, 0]);
    }
  });
});

describe("pagination", () => {
  const rows = Array.from({ length: 95 }, (_, index) => index);

  it("clamps page and reports page count", () => {
    const first = paginate(rows, 1, 50);
    expect(first.items).toHaveLength(50);
    expect(first.pageCount).toBe(2);

    const last = paginate(rows, 9, 50);
    expect(last.page).toBe(2);
    expect(last.items).toHaveLength(45);
  });

  it("handles empty result", () => {
    const empty = paginate([], 3, 50);
    expect(empty.page).toBe(1);
    expect(empty.pageCount).toBe(1);
    expect(empty.items).toHaveLength(0);
  });
});

describe("page size choices", () => {
  it("caps the options at the query row limit", () => {
    expect(pageSizeChoices(100)).toEqual([30, 50, 100]);
    expect(pageSizeChoices(500)).toEqual([30, 50, 100, 200, 500]);
    expect(pageSizeChoices(1000)).toEqual([30, 50, 100, 200, 500, 1000]);
  });

  it("keeps a custom row limit as its own step", () => {
    expect(pageSizeChoices(300)).toEqual([30, 50, 100, 200, 300]);
    expect(pageSizeChoices(20)).toEqual([20]);
    expect(pageSizeChoices(25)).toEqual([25]);
  });

  it("offers every preset when the row limit is unlimited", () => {
    expect(pageSizeChoices(-1)).toEqual([30, 50, 100, 200, 500, 1000]);
    expect(pageSizeChoices(0)).toEqual([30, 50, 100, 200, 500, 1000]);
  });

  it("defaults to 30 rows and falls back to the closest fit", () => {
    expect(defaultPageSize(1000)).toBe(30);
    expect(defaultPageSize(100)).toBe(30);
    expect(defaultPageSize(50)).toBe(30);
    expect(defaultPageSize(30)).toBe(30);
    expect(defaultPageSize(20)).toBe(20);
    expect(defaultPageSize(-1)).toBe(30);
  });
});

describe("number formatting", () => {
  it("groups thousands", () => {
    expect(formatNumber(1234567)).toBe("1,234,567");
    expect(formatNumber(-1234)).toBe("-1,234");
    expect(formatNumber(0)).toBe("0");
  });

  it("formats elapsed time", () => {
    expect(formatElapsed(31)).toBe("31 ms");
    expect(formatElapsed(1240)).toBe("1.24 s");
    expect(formatElapsed(-1)).toBe("0 ms");
  });

  it("truncates long text", () => {
    expect(truncate("abcdef", 4)).toBe("abc…");
    expect(truncate("abc", 10)).toBe("abc");
  });
});

describe("result search", () => {
  const rows: Cell[][] = [
    [1, "Alice", "paid"],
    [2, "bob", null],
    [3, "ALICE", "refunded"],
  ];

  it("matches substrings case-insensitively in the given columns", () => {
    expect(matchRowIndexes(rows, [0, 1, 2], "alice")).toEqual([0, 2]);
    expect(matchRowIndexes(rows, [2], "alice")).toEqual([]);
    expect(matchRowIndexes(rows, [0], "2")).toEqual([1]);
    expect(matchRowIndexes(rows, [2], " refund ")).toEqual([2]);
  });

  it("searches the rendered text, so NULL is findable", () => {
    expect(matchRowIndexes(rows, [2], "null")).toEqual([1]);
  });

  it("keeps every row when the query is blank", () => {
    expect(matchRowIndexes(rows, [0], "   ")).toEqual([0, 1, 2]);
  });

  it("splits text into matched and plain segments", () => {
    expect(highlightSegments("Alice and ALICE", "alice")).toEqual([
      { text: "Alice", match: true },
      { text: " and ", match: false },
      { text: "ALICE", match: true },
    ]);
  });

  it("leaves text whole without a hit and skips empty text", () => {
    expect(highlightSegments("abc", " ")).toEqual([{ text: "abc", match: false }]);
    expect(highlightSegments("abc", "z")).toEqual([{ text: "abc", match: false }]);
    expect(highlightSegments("", "z")).toEqual([]);
    expect(highlightSegments("aaa", "aa")).toEqual([
      { text: "aa", match: true },
      { text: "a", match: false },
    ]);
  });
});
