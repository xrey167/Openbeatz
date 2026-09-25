import {
  isWithSchema,
  parseWithSchema,
  type Page,
  createCursor
} from "@openbeatz/integration-core";
import { z } from "zod";

export const TICKETPAY_DEFAULT_PAGE_SIZE = 100;

export const ticketpayRecordSchema = z
  .object({
    id: z.union([z.string(), z.number()]).optional(),
    created_iso: z.string().datetime({ offset: true }).optional(),
    updated_iso: z.string().datetime({ offset: true }).optional(),
    event_id: z.union([z.string(), z.number()]).optional(),
    shop_id: z.union([z.string(), z.number()]).optional(),
    status: z.string().optional()
  })
  .passthrough();

/** A forward-compatible TicketPAY export record. */
export type TicketpayRecord = z.infer<typeof ticketpayRecordSchema>;
export const parseTicketpayRecord = (input: unknown): TicketpayRecord =>
  parseWithSchema(ticketpayRecordSchema, input, "TicketPAY record");
export const isTicketpayRecord = isWithSchema<TicketpayRecord>(ticketpayRecordSchema);

/** Group or variant details embedded in the TicketPAY product export. */
export const ticketpayArticleMetadataSchema = z
  .object({
    id: z.union([z.string(), z.number()]).optional(),
    name_de: z.string().nullable().optional(),
    name_en: z.string().nullable().optional(),
    priority: z.number().optional(),
    slug: z.string().optional()
  })
  .passthrough();
export type TicketpayArticleMetadata = z.infer<typeof ticketpayArticleMetadataSchema>;
export const parseTicketpayArticleMetadata = (input: unknown): TicketpayArticleMetadata =>
  parseWithSchema(ticketpayArticleMetadataSchema, input, "TicketPAY article metadata");
export const isTicketpayArticleMetadata = isWithSchema<TicketpayArticleMetadata>(
  ticketpayArticleMetadataSchema
);

export const ticketpayProductSchema = ticketpayRecordSchema.extend({
  id: z.union([z.string(), z.number()]),
  type: z.string().optional(),
  name_de: z.string().optional(),
  name_en: z.string().nullable().optional(),
  amount: z.union([z.string(), z.number()]).optional(),
  amount_cents: z.number().int().optional(),
  pos_amount: z.union([z.string(), z.number()]).optional(),
  pos_amount_cents: z.number().int().optional(),
  customer_fees: z.number().int().optional(),
  webmaster_fees: z.number().int().optional(),
  vat_percentage: z.number().optional(),
  article_group: ticketpayArticleMetadataSchema.nullable().optional(),
  article_variant: ticketpayArticleMetadataSchema.nullable().optional(),
  sales_start: z.string().datetime({ offset: true }).optional(),
  sales_end: z.string().datetime({ offset: true }).optional(),
  valid_from: z.string().datetime({ offset: true }).optional(),
  valid_until: z.string().datetime({ offset: true }).optional()
});
export type TicketpayProduct = z.infer<typeof ticketpayProductSchema>;
export const parseTicketpayProduct = (input: unknown): TicketpayProduct =>
  parseWithSchema(ticketpayProductSchema, input, "TicketPAY product");
export const isTicketpayProduct = isWithSchema<TicketpayProduct>(ticketpayProductSchema);

export const ticketpayEventSchema = ticketpayRecordSchema.extend({
  id: z.union([z.string(), z.number()]),
  name_de: z.string().optional(),
  name_en: z.string().nullable().optional(),
  start_time: z.string().datetime({ offset: true }).optional(),
  end_time: z.string().datetime({ offset: true }).optional(),
  location_name: z.string().nullable().optional(),
  location_address: z.string().nullable().optional(),
  homepage: z.string().nullable().optional(),
  logo_url: z.string().nullable().optional()
});
export type TicketpayEvent = z.infer<typeof ticketpayEventSchema>;
export const parseTicketpayEvent = (input: unknown): TicketpayEvent =>
  parseWithSchema(ticketpayEventSchema, input, "TicketPAY event");
export const isTicketpayEvent = isWithSchema<TicketpayEvent>(ticketpayEventSchema);

export const ticketpayOrderSchema = ticketpayRecordSchema.extend({
  id: z.union([z.string(), z.number()]),
  email: z.string().email().optional(),
  paid: z.boolean().optional(),
  sso_user_id: z.string().optional()
});
export type TicketpayOrder = z.infer<typeof ticketpayOrderSchema>;
export const parseTicketpayOrder = (input: unknown): TicketpayOrder =>
  parseWithSchema(ticketpayOrderSchema, input, "TicketPAY order");
export const isTicketpayOrder = isWithSchema<TicketpayOrder>(ticketpayOrderSchema);

export const ticketpayTransactionSchema = ticketpayRecordSchema.extend({
  id: z.union([z.string(), z.number()]),
  shop_order_id: z.union([z.string(), z.number()]).optional()
});
export type TicketpayTransaction = z.infer<typeof ticketpayTransactionSchema>;
export const parseTicketpayTransaction = (input: unknown): TicketpayTransaction =>
  parseWithSchema(ticketpayTransactionSchema, input, "TicketPAY transaction");
export const isTicketpayTransaction = isWithSchema<TicketpayTransaction>(
  ticketpayTransactionSchema
);

export interface TicketpayPageRequest {
  /** One-based TicketPAY page number. Omit to request the first page. */
  readonly page?: number;
  readonly perPage?: number;
}
export const ticketpayPageRequestSchema = z.object({
  page: z.number().int().positive().optional(),
  perPage: z.number().int().positive().max(500).optional()
});
export const parseTicketpayPageRequest = (input: unknown): TicketpayPageRequest =>
  parseWithSchema(
    ticketpayPageRequestSchema,
    input,
    "TicketPAY page request"
  ) as TicketpayPageRequest;
export const isTicketpayPageRequest = isWithSchema<TicketpayPageRequest>(
  ticketpayPageRequestSchema as z.ZodType<TicketpayPageRequest>
);

export interface TicketpayExportFilter extends TicketpayPageRequest {
  readonly from?: string;
  readonly to?: string;
  readonly filterBy?: "updated_iso" | "created_iso";
  readonly timePeriod?: string;
  readonly timeRange?: string;
  readonly id?: string | number;
  readonly shopId?: string | number;
  readonly eventId?: string | number;
  readonly status?: string;
}
export const ticketpayExportFilterSchema = ticketpayPageRequestSchema.extend({
  from: z.string().datetime({ offset: true }).optional(),
  to: z.string().datetime({ offset: true }).optional(),
  filterBy: z.enum(["updated_iso", "created_iso"]).optional(),
  timePeriod: z.string().min(1).optional(),
  timeRange: z.string().min(1).optional(),
  id: z.union([z.string(), z.number()]).optional(),
  shopId: z.union([z.string(), z.number()]).optional(),
  eventId: z.union([z.string(), z.number()]).optional(),
  status: z.string().min(1).optional()
});
export const parseTicketpayExportFilter = (input: unknown): TicketpayExportFilter =>
  parseWithSchema(
    ticketpayExportFilterSchema,
    input,
    "TicketPAY export filter"
  ) as TicketpayExportFilter;
export const isTicketpayExportFilter = isWithSchema<TicketpayExportFilter>(
  ticketpayExportFilterSchema as z.ZodType<TicketpayExportFilter>
);

export interface TicketpayOrderFilter extends TicketpayExportFilter {
  readonly email?: string;
  readonly ssoUserId?: string;
}
export const ticketpayOrderFilterSchema = ticketpayExportFilterSchema.extend({
  email: z.string().email().optional(),
  ssoUserId: z.string().min(1).optional()
});
export const parseTicketpayOrderFilter = (input: unknown): TicketpayOrderFilter =>
  parseWithSchema(
    ticketpayOrderFilterSchema,
    input,
    "TicketPAY order filter"
  ) as TicketpayOrderFilter;
export const isTicketpayOrderFilter = isWithSchema<TicketpayOrderFilter>(
  ticketpayOrderFilterSchema as z.ZodType<TicketpayOrderFilter>
);

export interface TicketpayTransactionFilter extends TicketpayExportFilter {
  readonly shopOrderId?: string | number;
}
export const ticketpayTransactionFilterSchema = ticketpayExportFilterSchema.extend({
  shopOrderId: z.union([z.string(), z.number()]).optional()
});
export const parseTicketpayTransactionFilter = (input: unknown): TicketpayTransactionFilter =>
  parseWithSchema(
    ticketpayTransactionFilterSchema,
    input,
    "TicketPAY transaction filter"
  ) as TicketpayTransactionFilter;
export const isTicketpayTransactionFilter = isWithSchema<TicketpayTransactionFilter>(
  ticketpayTransactionFilterSchema as z.ZodType<TicketpayTransactionFilter>
);

export interface TicketpayPage<T> extends Page<T> {
  readonly total: number;
  readonly page: number;
  readonly size: number;
  readonly nextPage?: number;
}

export const createTicketpayPageSchema = <T extends z.ZodType>(itemSchema: T) =>
  z.object({
    total: z.number().int().nonnegative(),
    page: z.number().int().positive(),
    size: z.number().int().nonnegative(),
    data: z.array(itemSchema)
  });

export const toTicketpayPage = <T>(
  payload: {
    readonly total: number;
    readonly page: number;
    readonly size: number;
    readonly data: T[];
  },
  requestedPageSize: number
): TicketpayPage<T> => {
  const nextPage =
    payload.data.length > 0 && payload.page * requestedPageSize < payload.total
      ? payload.page + 1
      : undefined;
  return {
    items: payload.data,
    total: payload.total,
    page: payload.page,
    size: payload.size,
    ...(nextPage === undefined ? {} : { nextPage, nextCursor: createCursor(String(nextPage)) })
  };
};
