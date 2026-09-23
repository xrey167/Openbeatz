import { readFileSync, readdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

const sourceFiles = (directory) =>
  readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = resolve(directory, entry.name);
    return entry.isDirectory() ? sourceFiles(path) : path.endsWith(".ts") ? [path] : [];
  });

const sourceRoot = dirname(fileURLToPath(import.meta.url));

describe("client architecture boundaries", () => {
  it.each(["models", "transport"])("%s does not import the API layer", (layer) => {
    const files = sourceFiles(resolve(sourceRoot, layer));
    const violations = files.filter((path) =>
      /from\s+["'][^"']*(?:\/api(?:\/|["']))/.test(readFileSync(path, "utf8"))
    );

    expect(violations).toEqual([]);
  });

  it("does not depend on source clients or integration workflows", () => {
    const files = sourceFiles(sourceRoot);
    const violations = files.filter((path) =>
      /from\s+["']@openbeatz\/(?:get-client|ticketpay-client|[^"']*(?:-to-odoo|odoo-workflows|odoo-mcp))/.test(
        readFileSync(path, "utf8")
      )
    );

    expect(violations).toEqual([]);
  });
});
