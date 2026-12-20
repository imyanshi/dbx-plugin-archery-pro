import { CompletionContext } from "@codemirror/autocomplete";
import { sql } from "@codemirror/lang-sql";
import { EditorState } from "@codemirror/state";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { editorDialect, listSqlTables, sqlMetadataCompletion } from "./sql-completion";

const { resources } = vi.hoisted(() => ({ resources: vi.fn() }));
vi.mock("../api", () => ({
  archeryApi: { resources },
  getConnectionId: () => "completion-test",
}));

const dialect = editorDialect("mysql");
const target = (dbName: string) => ({ instance: { id: 1, name: "test", dbType: "mysql" }, dbName });

function complete(text: string, dbName: string, explicit = false) {
  const pos = text.indexOf("|");
  const state = EditorState.create({ doc: text.replace("|", ""), extensions: sql({ dialect }) });
  return sqlMetadataCompletion(target(dbName), dialect)(new CompletionContext(state, pos, explicit));
}

beforeEach(() => {
  resources.mockReset();
  resources.mockImplementation(async ({ dbName, resourceType, tbName }) => {
    const names = resourceType === "table"
      ? dbName === "other" ? ["inventory"] : ["orders", "order_items"]
      : tbName === "orders" ? ["order_id", "created_at"] : ["item_id"];
    return names.map((name) => ({ name, values: [] }));
  });
});

describe("SQL metadata completion", () => {
  it("shows tables after FROM and reuses the selected database's table list", async () => {
    const [tables, result] = await Promise.all([
      listSqlTables(target("shop")),
      complete("select * from |", "shop"),
    ]);
    expect(tables).toEqual(["orders", "order_items"]);
    expect(result?.options.map(({ label }) => label)).toEqual(tables);
    expect(resources).toHaveBeenCalledTimes(1);
    expect((await complete("select * from i|", "other"))?.options.map(({ label }) => label)).toEqual(["inventory"]);
  });

  it("shows columns from referenced tables and resolves qualified aliases", async () => {
    const fields = await complete("select crea| from `orders`", "fields");
    expect(fields?.options.map(({ label }) => label)).toEqual(["order_id", "created_at"]);

    const qualified = await complete(
      "select o.| from `orders` o join order_items i on o.order_id = i.item_id",
      "fields",
    );
    expect(qualified?.options.map(({ label }) => label)).toEqual(["order_id", "created_at"]);
    expect(resources.mock.calls.filter(([params]) => params.resourceType === "column").map(([params]) => params.tbName))
      .toEqual(["orders", "order_items"]);
  });

  it("offers same-name JOIN keys with schema-qualified tables and AS aliases", async () => {
    const join = await complete("select * from shop.orders as a join orders as b on |", "shop");
    expect(join?.options.map(o => o.label)).toEqual(["a.order_id = b.order_id"]);
  });

  it("does not suggest metadata in comments or strings", async () => {
    expect(await complete("select 'orders.|' from orders", "ignored", true)).toBeNull();
    expect(await complete("select * from orders -- ord|", "ignored", true)).toBeNull();
    expect(resources).not.toHaveBeenCalled();
  });
});
