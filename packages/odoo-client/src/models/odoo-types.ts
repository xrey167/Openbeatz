import { isWithSchema, parseWithSchema } from "@openbeatz/integration-core";
import { z } from "zod";

export type OdooId = number;
export const odooIdSchema = z.number().int().positive();
export const parseOdooId = (input: unknown): OdooId =>
  parseWithSchema(odooIdSchema, input, "Odoo ID");
export const isOdooId = isWithSchema<OdooId>(odooIdSchema);
export type OdooScalar = boolean | number | string | null;
export type OdooValue = OdooScalar | readonly OdooScalar[] | OdooFields;
export const odooScalarSchema = z.union([z.boolean(), z.number(), z.string(), z.null()]);

export interface OdooFields {
  readonly [key: string]: OdooValue | readonly OdooFields[];
}
export const odooValueSchema: z.ZodType<OdooValue> = z.lazy(() =>
  z.union([odooScalarSchema, z.array(odooScalarSchema), odooFieldsSchema])
);
export const odooFieldsSchema: z.ZodType<OdooFields> = z.lazy(() =>
  z.record(z.string(), z.union([odooValueSchema, z.array(odooFieldsSchema)]))
);
export const parseOdooFields = (input: unknown): OdooFields =>
  parseWithSchema(odooFieldsSchema, input, "Odoo fields");
export const isOdooFields = isWithSchema<OdooFields>(odooFieldsSchema);

export type OdooDomainTerm = readonly [string, string, OdooValue];
export type OdooDomain = readonly ("&" | "|" | "!" | OdooDomainTerm)[];
export const odooDomainTermSchema = z.tuple([
  z.string().min(1),
  z.string().min(1),
  odooValueSchema
]);
export const odooDomainSchema = z.array(
  z.union([z.literal("&"), z.literal("|"), z.literal("!"), odooDomainTermSchema])
);
export const parseOdooDomain = (input: unknown): OdooDomain =>
  parseWithSchema(odooDomainSchema, input, "Odoo domain");
export const isOdooDomain = isWithSchema<OdooDomain>(odooDomainSchema);

export interface OdooPagination {
  readonly limit?: number | undefined;
  readonly offset?: number | undefined;
  readonly order?: string | undefined;
}
export const odooPaginationSchema = z.object({
  limit: z.number().int().positive().max(1_000).optional(),
  offset: z.number().int().nonnegative().optional(),
  order: z.string().trim().min(1).optional()
});
export const parseOdooPagination = (input: unknown): OdooPagination =>
  parseWithSchema(odooPaginationSchema, input, "Odoo pagination");
export const isOdooPagination = isWithSchema<OdooPagination>(odooPaginationSchema);

/** A bounded server-side grouping request. `groupBy` and `aggregates` use Odoo ORM expressions. */
export interface OdooAggregateRequest {
  readonly model: string;
  readonly domain?: OdooDomain | undefined;
  readonly groupBy?: readonly string[] | undefined;
  readonly aggregates?: readonly string[] | undefined;
  readonly order?: string | undefined;
  readonly limit?: number | undefined;
  readonly offset?: number | undefined;
}
export const odooAggregateRequestSchema = z.object({
  model: z.string().trim().min(1),
  domain: odooDomainSchema.optional(),
  groupBy: z.array(z.string().trim().min(1)).max(16).optional(),
  aggregates: z.array(z.string().trim().min(1)).max(16).optional(),
  order: z.string().trim().min(1).max(256).optional(),
  limit: z.number().int().positive().max(1_000).optional(),
  offset: z.number().int().nonnegative().max(1_000_000).optional()
});
export const parseOdooAggregateRequest = (input: unknown): OdooAggregateRequest =>
  parseWithSchema(odooAggregateRequestSchema, input, "Odoo aggregate request");
export const isOdooAggregateRequest = isWithSchema<OdooAggregateRequest>(
  odooAggregateRequestSchema
);

/** A stable aggregate row, independent of Odoo's `read_group` response conventions. */
export interface OdooAggregateGroup {
  /** Group-by values and aggregate values keyed by the requested expressions. */
  readonly values: OdooFields;
  /** The number of source records represented by this group. */
  readonly count: number;
}
export const odooAggregateGroupSchema = z.object({
  values: odooFieldsSchema,
  count: z.number().int().nonnegative()
});
export const parseOdooAggregateGroup = (input: unknown): OdooAggregateGroup =>
  parseWithSchema(odooAggregateGroupSchema, input, "Odoo aggregate group");
export const isOdooAggregateGroup = isWithSchema<OdooAggregateGroup>(odooAggregateGroupSchema);

export interface OdooAggregateResult {
  readonly groups: readonly OdooAggregateGroup[];
  readonly hasMore: boolean;
  readonly nextOffset?: number | undefined;
}
export const odooAggregateResultSchema = z.object({
  groups: z.array(odooAggregateGroupSchema),
  hasMore: z.boolean(),
  nextOffset: z.number().int().nonnegative().optional()
});
export const parseOdooAggregateResult = (input: unknown): OdooAggregateResult =>
  parseWithSchema(odooAggregateResultSchema, input, "Odoo aggregate result");
export const isOdooAggregateResult = isWithSchema<OdooAggregateResult>(odooAggregateResultSchema);

/** The authenticated Odoo user's effective context, safe to expose to an MCP client. */
export interface OdooCurrentContext {
  readonly userId: OdooId;
  readonly name?: string | undefined;
  readonly language?: string | undefined;
  readonly timeZone?: string | undefined;
  readonly companyId?: OdooId | undefined;
  readonly companyIds: readonly OdooId[];
}
export const odooCurrentContextSchema = z.object({
  userId: odooIdSchema,
  name: z.string().min(1).optional(),
  language: z.string().min(1).optional(),
  timeZone: z.string().min(1).optional(),
  companyId: odooIdSchema.optional(),
  companyIds: z.array(odooIdSchema)
});
export const parseOdooCurrentContext = (input: unknown): OdooCurrentContext =>
  parseWithSchema(odooCurrentContextSchema, input, "Odoo current context");
export const isOdooCurrentContext = isWithSchema<OdooCurrentContext>(odooCurrentContextSchema);

/** Base64-encoded Odoo binary content. Decode only after policy size checks. */
export interface OdooBinaryContent {
  readonly data: string;
  readonly mimeType?: string | undefined;
  readonly size: number;
}
export const odooBinaryContentSchema = z.object({
  data: z.string().min(1),
  mimeType: z.string().trim().min(1).optional(),
  size: z.number().int().nonnegative()
});
export const parseOdooBinaryContent = (input: unknown): OdooBinaryContent =>
  parseWithSchema(odooBinaryContentSchema, input, "Odoo binary content");
export const isOdooBinaryContent = isWithSchema<OdooBinaryContent>(odooBinaryContentSchema);

export interface OdooPartner {
  readonly id: string;
  readonly externalReference: string;
  readonly name: string;
  readonly email?: string;
}
export const odooPartnerSchema = z.object({
  id: z.string().min(1),
  externalReference: z.string().min(1),
  name: z.string().min(1),
  email: z.string().email().optional()
});
export const parseOdooPartner = (input: unknown): OdooPartner =>
  parseWithSchema(odooPartnerSchema, input, "Odoo partner") as OdooPartner;
export const isOdooPartner = isWithSchema<OdooPartner>(odooPartnerSchema as z.ZodType<OdooPartner>);

export interface OdooServerVersion {
  readonly serverVersion?: string;
  readonly protocolVersion?: number;
}
export const odooServerVersionSchema = z.object({
  serverVersion: z.string().optional(),
  protocolVersion: z.number().optional()
});
export const parseOdooServerVersion = (input: unknown): OdooServerVersion =>
  parseWithSchema(odooServerVersionSchema, input, "Odoo server version") as OdooServerVersion;
export const isOdooServerVersion = isWithSchema<OdooServerVersion>(
  odooServerVersionSchema as z.ZodType<OdooServerVersion>
);

export interface OdooApiErrorData {
  readonly name?: string;
  readonly message?: string;
  readonly debug?: string;
  readonly [key: string]: unknown;
}
export const odooApiErrorDataSchema = z
  .object({
    name: z.string().optional(),
    message: z.string().optional(),
    debug: z.string().optional()
  })
  .passthrough();
export const parseOdooApiErrorData = (input: unknown): OdooApiErrorData =>
  parseWithSchema(odooApiErrorDataSchema, input, "Odoo API error data") as OdooApiErrorData;
export const isOdooApiErrorData = isWithSchema<OdooApiErrorData>(
  odooApiErrorDataSchema as z.ZodType<OdooApiErrorData>
);

export interface OdooJsonRpcError {
  readonly code?: number;
  readonly message?: string;
  readonly data?: OdooApiErrorData;
  readonly [key: string]: unknown;
}

export type OdooJsonRpcResponse<T> =
  | { readonly jsonrpc: "2.0"; readonly id: number; readonly result: T }
  | { readonly jsonrpc: "2.0"; readonly id: number; readonly error: OdooJsonRpcError };
