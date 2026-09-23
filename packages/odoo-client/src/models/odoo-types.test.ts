import { describe, expect, it } from "vitest";

import { isOdooDomain, parseOdooDomain } from "./odoo-types.js";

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
