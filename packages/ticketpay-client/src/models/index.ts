import { type Page, createCursor } from "@openbeatz/integration-core";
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

export const ticketpayProductSchema = ticketpayRecordSchema.extend({
  id: z.union([z.string(), z.number()]),
  type: z.string().optional(),
  name_de: z.string().optional(),
  name_en: z.string().optional(),
  amount: z.union([z.string(), z.number()]).optional(),
  amount_cents: z.number().int().optional(),
  pos_amount: z.union([z.string(), z.number()]).optional(),
  pos_amount_cents: z.number().int().optional(),
  customer_fees: z.number().int().optional(),
  webmaster_fees: z.number().int().optional(),
  vat_percentage: z.number().optional(),
  article_group: z.string().optional(),
  article_variant: z.string().optional(),
  sales_start: z.string().datetime({ offset: true }).optional(),
  sales_end: z.string().datetime({ offset: true }).optional(),
  valid_from: z.string().datetime({ offset: true }).optional(),
  valid_until: z.string().datetime({ offset: true }).optional()
});
export type TicketpayProduct = z.infer<typeof ticketpayProductSchema>;

export const ticketpayEventSchema = ticketpayRecordSchema.extend({
  id: z.union([z.string(), z.number()]),
  name_de: z.string().optional(),
  name_en: z.string().optional(),
  start_time: z.string().datetime({ offset: true }).optional(),
  end_time: z.string().datetime({ offset: true }).optional(),
  location_name: z.string().optional(),
  location_address: z.string().optional()
});
export type TicketpayEvent = z.infer<typeof ticketpayEventSchema>;

export const ticketpayOrderSchema = ticketpayRecordSchema.extend({
  id: z.union([z.string(), z.number()]),
  email: z.string().email().optional(),
  sso_user_id: z.string().optional()
});
export type TicketpayOrder = z.infer<typeof ticketpayOrderSchema>;

export const ticketpayTransactionSchema = ticketpayRecordSchema.extend({
  id: z.union([z.string(), z.number()]),
  shop_order_id: z.union([z.string(), z.number()]).optional()
});
export type TicketpayTransaction = z.infer<typeof ticketpayTransactionSchema>;

export interface TicketpayPageRequest {
  /** One-based TicketPAY page number. Omit to request the first page. */
  readonly page?: number;
  readonly perPage?: number;
}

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

export interface TicketpayOrderFilter extends TicketpayExportFilter {
  readonly email?: string;
  readonly ssoUserId?: string;
}

export interface TicketpayTransactionFilter extends TicketpayExportFilter {
  readonly shopOrderId?: string | number;
}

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
