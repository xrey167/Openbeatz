import { describe, expect, it } from "vitest";

import {
  isOdooAggregateRequest,
  isOdooBinaryContent,
  isOdooCurrentContext,
  isOdooDomain,
  parseOdooAggregateRequest,
  parseOdooBinaryContent,
  parseOdooCurrentContext,
  parseOdooDomain
} from "./odoo-types.js";

describe("Odoo domain runtime validation", () => {
  it("accepts domain values covered by OdooValue", () => {
    const domain = [
      ["name", "=", "Ada"],
      ["id", "in", [1, 2]],
      ["active", "=", true]
    ];

    expect(isOdooDomain(domain)).toBe(true);
    expect(parseOdooDomain(domain)).toEqual(domain);
  });

  it("rejects domain values outside OdooValue", () => {
    expect(isOdooDomain([["name", "=", undefined]])).toBe(false);
    expect(isOdooDomain([["name", "=", () => "Ada"]])).toBe(false);
    expect(() => parseOdooDomain([["name", "=", undefined]])).toThrow("validation");
  });
});

describe("Odoo AI-facing runtime contracts", () => {
  it("keeps aggregate parser and predicate results aligned at bounds", () => {
    const request = {
      model: "sale.order",
      groupBy: ["partner_id"],
      aggregates: ["amount_total:sum"],
      limit: 1_000
    };
    expect(isOdooAggregateRequest(request)).toBe(true);
    expect(parseOdooAggregateRequest(request)).toEqual(request);
    expect(isOdooAggregateRequest({ ...request, limit: 1_001 })).toBe(false);
    expect(() => parseOdooAggregateRequest({ ...request, limit: 1_001 })).toThrow("validation");
  });

  it("validates current context and bounded binary contracts", () => {
    const context = { userId: 7, language: "en_US", companyIds: [1, 2] };
    const binary = { data: "YQ==", mimeType: "text/plain", size: 1 };
    expect(isOdooCurrentContext(context)).toBe(true);
    expect(parseOdooCurrentContext(context)).toEqual(context);
    expect(isOdooBinaryContent(binary)).toBe(true);
    expect(parseOdooBinaryContent(binary)).toEqual(binary);
    expect(isOdooCurrentContext({ ...context, companyIds: [0] })).toBe(false);
    expect(isOdooBinaryContent({ ...binary, size: -1 })).toBe(false);
  });
});
