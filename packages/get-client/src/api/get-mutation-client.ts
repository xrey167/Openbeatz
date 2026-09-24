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

const mutationPayloadSchema = z.record(z.string(), z.unknown());
const emptyMutationResponseSchema = z.union([z.void(), z.object({}).strict()]);
const defaultVariantSchema = z.object({ newDefaultVariantExternalId: z.string().min(1) }).strict();

/** A validated, provider-shaped payload for GET configuration operations. */
export type GetMutationPayload = z.infer<typeof mutationPayloadSchema>;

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
    upsert: (projectId: string, siteId: string, input: GetMutationPayload) =>
      this.mutate(
        "PUT",
        `/projects/${encodeURIComponent(projectId)}/sites/${encodeURIComponent(siteId)}`,
        input
      )
  };

  public readonly areas = {
    upsert: (projectId: string, areaId: string, input: GetMutationPayload) =>
      this.mutate(
        "PUT",
        `/projects/${encodeURIComponent(projectId)}/areas/${encodeURIComponent(areaId)}`,
        input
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
        input
      ),
    update: (projectId: string, fieldConfigId: string, input: GetMutationPayload) =>
      this.mutate(
        "PUT",
        `/projects/${encodeURIComponent(projectId)}/fields/${encodeURIComponent(fieldConfigId)}`,
        input
      )
  };

  public readonly products = {
    upsert: (
      projectId: string,
      productListId: string,
      productExternalId: string,
      input: GetMutationPayload
    ) => this.mutate("PUT", this.productPath(projectId, productListId, productExternalId), input),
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
          input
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
        input
      )
  };

  public readonly tags = {
    payout: (projectId: string, tagNr: string, sessionCounter: string, input: GetMutationPayload) =>
      this.mutate(
        "PUT",
        `/projects/${encodeURIComponent(projectId)}/tags/${encodeURIComponent(tagNr)}/sessions/${encodeURIComponent(sessionCounter)}/payout`,
        input
      )
  };

  public readonly transactions = {
    refund: (projectId: string, transactionId: string, input: GetMutationPayload) =>
      this.mutate(
        "POST",
        `/projects/${encodeURIComponent(projectId)}/transactions/${encodeURIComponent(transactionId)}/refund`,
        input
      )
  };

  public readonly tagChanges = {
    create: (projectId: string, externalReference: string, input: GetMutationPayload) =>
      this.mutate(
        "POST",
        `/projects/${encodeURIComponent(projectId)}/tag-changes/${encodeURIComponent(externalReference)}`,
        input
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
        input
      )
  };

  public constructor(private readonly transport: HttpTransport) {}

  private async mutate(
    method: "POST" | "PUT" | "DELETE",
    path: string,
    input?: GetMutationPayload
  ): Promise<void> {
    const body = input === undefined ? undefined : mutationPayloadSchema.parse(input);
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
