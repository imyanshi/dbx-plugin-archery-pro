import type { DeskTools } from "../types";
import { fillTemplate } from "./result-insights";
import { templateSlots } from "./sql";

export const defaults: DeskTools = { tenant: "", chain: "", trace: "" };

export function validTemplate(sql: string, kind: "tenant" | "chain") {
  if (!sql.trim()) return true;
  const names = templateSlots(sql).map(slot => slot.name);
  const required = kind === "tenant" ? "tenant_num" : "request_num";
  return names.includes(required) && names.every(key => key === required || key === "tenant_num");
}

// Import the two SQL templates only. Log destinations require manual configuration.
export function readTools(text: string): Pick<DeskTools, "tenant" | "chain"> | null {
  let data: unknown;
  try { data = JSON.parse(text); } catch { return null; }
  if (!data || typeof data !== "object" || !("tenant" in data) || !("chain" in data)) return null;
  const { tenant, chain } = data;
  if (typeof tenant !== "string" || typeof chain !== "string" || !(tenant.trim() || chain.trim())
    || !validTemplate(tenant,"tenant") || !validTemplate(chain,"chain")) return null;
  return { tenant, chain };
}

export function lookup(template: string, tenant: string, request: string, dbType: string) {
  const params = new Map([
    ["tenant_num", { value: tenant, numeric: false }],
    ["request_num", { value: request, numeric: false }],
  ]);
  return templateSlots(template).length ? fillTemplate(template, params, dbType) : null;
}

export function traceDestination(template: string, id: string) {
  if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{2,127}$/.test(id) || template.split("{traceId}").length !== 2 ||
      !/^https:\/\/[^/?#{}\\\s]+[/?#]/.test(template) || /[\s\\]/.test(template)) return "";
  try {
    const url = new URL(template.replace("{traceId}", id));
    return url.username || url.password ? "" : url.href;
  } catch { return ""; }
}

// Only transform an explicit clipboard copy. Never mutate result cells or SQL.
export function maskText(text: string): string {
  return text
    .replace(/(?<!\d)([1-9]\d{5})\d{8}(\d{3}[\dXx])(?!\d)/g, "$1********$2")
    .replace(/(?<!\d)(?:\+?86[ -]?)?(1[3-9]\d)[ -]?\d{4}[ -]?(\d{4})(?!\d)/g, "$1****$2")
    .replace(/([A-Z0-9._%+-])[A-Z0-9._%+-]*(@[A-Z0-9.-]+\.[A-Z]{2,})/gi, "$1***$2");
}
