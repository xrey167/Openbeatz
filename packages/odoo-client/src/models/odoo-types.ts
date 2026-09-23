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
