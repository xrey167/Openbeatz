import {
  parseOdooJsonValue,
  type OdooJson2Transport,
  type OdooJsonValue
} from "@openbeatz/odoo-client";
import type { OdooMarketingIngestionGateway } from "@openbeatz/marketing-ingestion";

const argumentNames: Readonly<Record<string, readonly string[]>> = {
  "openbeatz.marketing.ingestion.ingest": ["event"],
  "openbeatz.marketing.sync.checkpoint.get_for_scope": ["source", "resource", "scope_key"],
  "openbeatz.marketing.sync.checkpoint.begin_scope": ["source", "resource", "scope_key"],
  "openbeatz.marketing.sync.checkpoint.commit_page": [
    "source",
    "resource",
    "scope_key",
    "cursor",
    "watermark",
    "counts",
    "complete",
    "lease_token"
  ],
  "openbeatz.marketing.sync.checkpoint.record_failure": [
    "source",
    "resource",
    "scope_key",
    "failure_class"
  ],
  "openbeatz.marketing.sync.checkpoint.acquire_scope_lease": [
    "source",
    "resource",
    "scope_key",
    "lease_seconds"
  ],
  "openbeatz.marketing.sync.checkpoint.renew_scope_lease": [
    "source",
    "resource",
    "scope_key",
    "lease_token",
    "lease_seconds"
  ],
  "openbeatz.marketing.sync.checkpoint.release_scope_lease": [
    "source",
    "resource",
    "scope_key",
    "lease_token"
  ]
};

/** Maps the existing positional Odoo marketing ports to Odoo 19 JSON-2 named arguments. */
export class OdooMarketingJson2Gateway implements OdooMarketingIngestionGateway {
  public constructor(private readonly transport: OdooJson2Transport) {
    if (typeof transport?.execute !== "function")
      throw new TypeError("Odoo JSON-2 marketing gateway requires an execute-capable transport");
  }

  public async executeKw(
    model: string,
    method: string,
    args: readonly unknown[] = [],
    kwargs: Readonly<Record<string, unknown>> = {}
  ): Promise<unknown> {
    const names = argumentNames[`${model}.${method}`];
    if (names === undefined) throw new TypeError("Odoo JSON-2 marketing operation is not allowed");
    if (args.length > 0 && Object.keys(kwargs).length > 0)
      throw new TypeError("Use either positional or named Odoo marketing arguments, not both");

    const values: Record<string, OdooJsonValue> = {};
    if (args.length > 0 && args.length !== names.length)
      throw new TypeError("Odoo marketing operation has an incomplete argument list");
    for (const [index, value] of args.entries()) {
      const name = names[index];
      if (name === undefined) throw new TypeError("Odoo marketing argument position is invalid");
      values[name] = parseOdooJsonValue(value);
    }
    for (const [name, value] of Object.entries(kwargs)) {
      if (!names.includes(name)) throw new TypeError("Odoo marketing argument name is not allowed");
      values[name] = parseOdooJsonValue(value);
    }
    if (Object.keys(values).length !== names.length)
      throw new TypeError("Odoo marketing operation is missing required arguments");

    return this.transport.execute({ model, method, kwargs: values });
  }
}
