import type { HttpTransport } from "@openbeatz/integration-core";
import { z } from "zod";

import {
  GetFetchTransport,
  type GetFetchTransportOptions
} from "../transport/get-fetch-transport.js";

const getTicketUpsertInputSchema = z
  .object({
    barcode: z.string().min(1),
    externalId: z.string().min(1),
    allowedVisits: z.number().int().nonnegative(),
    sourceName: z.string().min(1),
    ticketTypeId: z.string().uuid().optional(),
    ticketTypeAlias: z.string().min(1).optional(),
    givenName: z.string().optional(),
    familyName: z.string().optional(),
    email: z.string().email().optional(),
    companyName: z.string().optional(),
    role: z.string().optional(),
    details: z.string().optional(),
    phone: z.string().optional(),
    gender: z.string().optional(),
    street: z.string().optional(),
    zipCode: z.string().optional(),
    city: z.string().optional(),
    country: z.string().optional(),
    dateOfBirth: z.string().optional(),
    unitId: z.string().uuid().optional(),
    masterBarcode: z.string().optional(),
    preGiftCredits: z.string().optional(),
    pureGiftCredits: z.string().optional(),
    normalGiftCredits: z.string().optional()
  })
  .strict()
  .refine((value) => value.ticketTypeId !== undefined || value.ticketTypeAlias !== undefined, {
    message: "A GET ticket upsert requires ticketTypeId or ticketTypeAlias"
  });

export type GetTicketUpsertInput = z.infer<typeof getTicketUpsertInputSchema>;

const emptyMutationResponseSchema = z.union([z.void(), z.object({}).strict()]);
const defaultVariantSchema = z.object({ newDefaultVariantExternalId: z.string().min(1) }).strict();
const nonEmptyString = z.string().trim().min(1);
const nonEmptyObject = <T extends z.ZodRawShape>(shape: T) =>
  z
    .object(shape)
    .strict()
    .refine((value) => Object.keys(value).length > 0, {
      message: "A GET mutation payload must contain at least one supported property"
    });
const areaUpsertSchema = nonEmptyObject({
  key: nonEmptyString.optional(),
  name: nonEmptyString.optional(),
  accessQuery: nonEmptyString.optional(),
  unitId: z.string().uuid().optional(),
  maxPaxCount: z.number().int().nonnegative().optional(),
  countedWorkerTypes: z.array(nonEmptyString).optional(),
  parentAreaId: z.string().uuid().optional()
});
const siteTypeSchema = z.enum([
  "Unknown",
  "SelfService",
  "Statistics",
  "TagInfo",
  "TicketExchange",
  "AccessCheck",
  "TagCorrection",
  "Pos"
]);
const siteTicketLabelGroupSchema = z.object({ labels: z.array(z.string()).optional() }).strict();
const siteTicketLabelSchema = z
  .object({
    allowAllTicketTypes: z.boolean(),
    groups: z.array(siteTicketLabelGroupSchema).optional()
  })
  .strict();
const siteUpsertSchema = z
  .object({
    unitId: z.string().uuid(),
    name: nonEmptyString.optional(),
    type: siteTypeSchema,
    enablePosTargets: z.boolean(),
    menuId: z.string().uuid().optional(),
    acAreaId: z.string().uuid().optional(),
    acAreaExitId: z.string().uuid().optional(),
    menuItemId: z.string().uuid().optional(),
    enablePayout: z.boolean(),
    ticketsUseCart: z.boolean(),
    ticketsCartMaxSize: z.number().int().nonnegative().optional(),
    ticketsAllowBarcodeByKeyboard: z.boolean(),
    ticketSiteMappingLabelConfig: siteTicketLabelSchema.optional(),
    ticketsSwapToChip: z.boolean(),
    ticketsAllowSearch: z.boolean(),
    ticketsEmitAccessCheck: z.boolean(),
    acCheckSellProduct: z.boolean(),
    acCheckUseTurnstyle: z.boolean(),
    selfServiceCardPaymentTypeId: z.string().uuid().optional(),
    selfServiceCashPaymentTypeId: z.string().uuid().optional(),
    selfServiceCashlessPaymentTypeId: z.string().uuid().optional(),
    paymentTypeIds: z.array(z.string().uuid()).optional(),
    chipIds: z.array(z.string().uuid()).optional(),
    tipConfigId: z.string().uuid().optional(),
    enableMasterBarcodes: z.boolean()
  })
  .strict();
export type GetSiteUpsertInput = z.infer<typeof siteUpsertSchema>;
export const parseGetSiteUpsertInput = (input: unknown): GetSiteUpsertInput =>
  siteUpsertSchema.parse(input);
export const isGetSiteUpsertInput = (input: unknown): input is GetSiteUpsertInput =>
  siteUpsertSchema.safeParse(input).success;
const fieldCreateSchema = nonEmptyObject({
  key: nonEmptyString.optional(),
  name: nonEmptyString.optional(),
  description: z.string().optional(),
  type: nonEmptyString.optional(),
  numBits: z.number().int().nonnegative().optional()
});
const fieldUpdateSchema = nonEmptyObject({
  name: nonEmptyString.optional(),
  description: z.string().optional()
});
const productUpsertSchema = nonEmptyObject({
  name: nonEmptyString.optional(),
  color: nonEmptyString.optional(),
  ean: nonEmptyString.optional(),
  type: nonEmptyString.optional()
});
const variantUpsertSchema = nonEmptyObject({
  name: nonEmptyString.optional(),
  priceInCredits: nonEmptyString.optional(),
  giftPartCredits: nonEmptyString.optional(),
  enableFieldQuery: z.boolean().optional(),
  fieldQuery: z.string().optional(),
  taxRate: nonEmptyString.optional(),
  accountingCategoryName: nonEmptyString.optional()
});
const blacklistSchema = nonEmptyObject({
  createDate: nonEmptyString.optional(),
  unitId: z.string().uuid().optional(),
  reason: nonEmptyString.optional(),
  blockOnSite: z.boolean().optional(),
  blockOnline: z.boolean().optional(),
  note: z.string().optional()
});
const payoutSchema = nonEmptyObject({
  id: z.string().uuid().optional(),
  isCompany: z.boolean().optional(),
  givenName: nonEmptyString.optional(),
  familyName: nonEmptyString.optional(),
  email: z.string().email().optional(),
  phone: nonEmptyString.optional(),
  company: nonEmptyString.optional(),
  iban: nonEmptyString.optional(),
  bic: nonEmptyString.optional(),
  transferText: nonEmptyString.optional()
});
const refundSchema = z
  .object({
    newTransactionId: z.string().uuid(),
    itemRefunds: z
      .array(
        z.object({ itemId: z.string().uuid(), refundCount: z.number().int().positive() }).strict()
      )
      .min(1),
    note: z.string().optional()
  })
  .strict();
const tagChangeItemSchema = z
  .object({
    reference: nonEmptyString,
    name: nonEmptyString,
    accountingCategoryKey: nonEmptyString,
    taxRate: nonEmptyString,
    currencyValue: nonEmptyString,
    changes: z.array(z.unknown()).min(1)
  })
  .strict();
const tagChangeSchema = z
  .object({
    referenceDate: nonEmptyString,
    tagSession: nonEmptyString,
    siteId: z.string().uuid(),
    reference: z
      .object({ internalLinkUrl: z.string().url().optional(), title: nonEmptyString })
      .strict(),
    items: z.array(tagChangeItemSchema).min(1)
  })
  .strict();
const tagChangeViaTicketSchema = z
  .object({
    barcode: nonEmptyString,
    siteId: z.string().uuid(),
    reference: z
      .object({ internalLinkUrl: z.string().url().optional(), title: nonEmptyString })
      .strict(),
    items: z.array(tagChangeItemSchema).min(1)
  })
  .strict();

/** A validated, provider-shaped payload for GET configuration operations. */
export type GetMutationPayload = Readonly<Record<string, unknown>>;

/**
 * Explicitly opt-in GET write boundary. It intentionally shares none of the
 * read client's public surface and transport retries mutation requests never.
 */
export class GetMutationClient {
  public readonly tickets = {
    upsert: async (projectId: string, input: GetTicketUpsertInput): Promise<void> => {
      const payload = getTicketUpsertInputSchema.parse(input);
      await this.mutate("POST", `/projects/${encodeURIComponent(projectId)}/tickets`, payload);
    }
  };

  public readonly sites = {
    upsert: (projectId: string, siteId: string, input: GetSiteUpsertInput) =>
      this.mutate(
        "PUT",
        `/projects/${encodeURIComponent(projectId)}/sites/${encodeURIComponent(siteId)}`,
        siteUpsertSchema.parse(input)
      )
  };

  public readonly areas = {
    upsert: (projectId: string, areaId: string, input: GetMutationPayload) =>
      this.mutate(
        "PUT",
        `/projects/${encodeURIComponent(projectId)}/areas/${encodeURIComponent(areaId)}`,
        areaUpsertSchema.parse(input)
      ),
    remove: (projectId: string, areaId: string) =>
      this.mutate(
        "DELETE",
        `/projects/${encodeURIComponent(projectId)}/areas/${encodeURIComponent(areaId)}`
      )
  };

  public readonly fields = {
    create: (projectId: string, fieldConfigId: string, input: GetMutationPayload) =>
      this.mutate(
        "POST",
        `/projects/${encodeURIComponent(projectId)}/fields/${encodeURIComponent(fieldConfigId)}`,
        fieldCreateSchema.parse(input)
      ),
    update: (projectId: string, fieldConfigId: string, input: GetMutationPayload) =>
      this.mutate(
        "PUT",
        `/projects/${encodeURIComponent(projectId)}/fields/${encodeURIComponent(fieldConfigId)}`,
        fieldUpdateSchema.parse(input)
      )
  };

  public readonly products = {
    upsert: (
      projectId: string,
      productListId: string,
      productExternalId: string,
      input: GetMutationPayload
    ) =>
      this.mutate(
        "PUT",
        this.productPath(projectId, productListId, productExternalId),
        productUpsertSchema.parse(input)
      ),
    remove: (projectId: string, productListId: string, productExternalId: string) =>
      this.mutate("DELETE", this.productPath(projectId, productListId, productExternalId)),
    variants: {
      upsert: (
        projectId: string,
        productListId: string,
        productExternalId: string,
        variantExternalId: string,
        input: GetMutationPayload
      ) =>
        this.mutate(
          "PUT",
          `${this.productPath(projectId, productListId, productExternalId)}/variants/${encodeURIComponent(variantExternalId)}`,
          variantUpsertSchema.parse(input)
        ),
      remove: (
        projectId: string,
        productListId: string,
        productExternalId: string,
        variantExternalId: string
      ) =>
        this.mutate(
          "DELETE",
          `${this.productPath(projectId, productListId, productExternalId)}/variants/${encodeURIComponent(variantExternalId)}`
        ),
      setDefault: (
        projectId: string,
        productListId: string,
        productExternalId: string,
        newDefaultVariantExternalId: string
      ) =>
        this.mutate(
          "POST",
          `${this.productPath(projectId, productListId, productExternalId)}/set-default-variant`,
          defaultVariantSchema.parse({ newDefaultVariantExternalId })
        )
    }
  };

  public readonly tagBlacklists = {
    update: (
      projectId: string,
      tagNr: string,
      tagSessionCounter: string,
      input: GetMutationPayload
    ) =>
      this.mutate(
        "PUT",
        `/projects/${encodeURIComponent(projectId)}/tag-blacklists/${encodeURIComponent(tagNr)}/${encodeURIComponent(tagSessionCounter)}`,
        blacklistSchema.parse(input)
      )
  };

  public readonly tags = {
    payout: (projectId: string, tagNr: string, sessionCounter: string, input: GetMutationPayload) =>
      this.mutate(
        "PUT",
        `/projects/${encodeURIComponent(projectId)}/tags/${encodeURIComponent(tagNr)}/sessions/${encodeURIComponent(sessionCounter)}/payout`,
        payoutSchema.parse(input)
      )
  };

  public readonly transactions = {
    refund: (projectId: string, transactionId: string, input: GetMutationPayload) =>
      this.mutate(
        "POST",
        `/projects/${encodeURIComponent(projectId)}/transactions/${encodeURIComponent(transactionId)}/refund`,
        refundSchema.parse(input)
      )
  };

  public readonly tagChanges = {
    create: (projectId: string, externalReference: string, input: GetMutationPayload) =>
      this.mutate(
        "POST",
        `/projects/${encodeURIComponent(projectId)}/tag-changes/${encodeURIComponent(externalReference)}`,
        tagChangeSchema.parse(input)
      ),
    cancel: (projectId: string, externalReference: string) =>
      this.mutate(
        "PUT",
        `/projects/${encodeURIComponent(projectId)}/tag-changes/${encodeURIComponent(externalReference)}/cancel`
      )
  };

  public readonly tagChangesViaTicket = {
    create: (projectId: string, externalReference: string, input: GetMutationPayload) =>
      this.mutate(
        "POST",
        `/projects/${encodeURIComponent(projectId)}/tag-changes-via-ticket/${encodeURIComponent(externalReference)}`,
        tagChangeViaTicketSchema.parse(input)
      )
  };

  public constructor(private readonly transport: HttpTransport) {}

  private async mutate(
    method: "POST" | "PUT" | "DELETE",
    path: string,
    input?: Readonly<Record<string, unknown>>
  ): Promise<void> {
    const body = input;
    await this.transport.request(
      {
        method,
        path,
        ...(body === undefined ? {} : { body })
      },
      emptyMutationResponseSchema
    );
  }

  private productPath(projectId: string, productListId: string, productExternalId: string): string {
    return `/projects/${encodeURIComponent(projectId)}/product-lists/${encodeURIComponent(productListId)}/products/${encodeURIComponent(productExternalId)}`;
  }
}

export type GetMutationClientOptions = GetFetchTransportOptions;

export const createGetMutationClient = (options: GetMutationClientOptions): GetMutationClient =>
  new GetMutationClient(new GetFetchTransport(options));
