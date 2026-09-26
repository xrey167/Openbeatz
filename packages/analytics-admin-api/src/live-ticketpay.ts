import {
  parseAnalyticsSecureSourceLocator,
  type AnalyticsLiveLocatorResource,
  type AnalyticsSecureSourceLocator,
  type AnalyticsSourceLocatorCipher
} from "@openbeatz/analytics-store";
import { parseTicketpayLiveDetailRequest, type TicketpayRecord } from "@openbeatz/ticketpay-client";
import { deriveTicketpayAnalyticsHmac } from "@openbeatz/ticketpay-to-analytics";

import { parseLiveDetailRequest, type LiveDetailRequest } from "./contracts.js";
import type { LiveTicketpayDetailLoader } from "./host.js";

/** A narrow DB boundary: it resolves only an already encrypted, event-bound locator. */
export interface LiveSourceLocatorReader {
  resolve(input: {
    readonly eventKey: string;
    readonly resource: AnalyticsLiveLocatorResource;
    readonly subjectKey: string;
  }): Promise<AnalyticsSecureSourceLocator | undefined>;
}

/** The fixed TicketPAY-client operation accepted by the live proxy. */
export interface TicketpayLiveDetailClient {
  getLiveDetail(input: {
    readonly resource: AnalyticsLiveLocatorResource;
    readonly sourceId: string;
    readonly eventId: string;
  }): Promise<TicketpayRecord | undefined>;
}

export interface TicketpayLiveDetailLoaderOptions {
  readonly tenantKey: string;
  /** HMAC secret for re-deriving the encrypted target identity; never log it. */
  readonly hmacSecret: string;
  readonly cipher: AnalyticsSourceLocatorCipher;
  readonly locators: LiveSourceLocatorReader;
  readonly ticketpay: TicketpayLiveDetailClient;
}

const locatorResourceToHmacResource = {
  orders: "order",
  transactions: "transaction",
  tickets: "ticket",
  cancellations: "cancellation",
  vouchers: "voucher",
  donations: "donation",
  fees: "fee"
} as const;

const sourceId = (value: unknown): string | undefined => {
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  if (typeof value !== "string") return undefined;
  const normalized = value.trim();
  return normalized === "" ? undefined : normalized;
};

const expectedHmac = (input: {
  readonly tenantKey: string;
  readonly hmacSecret: string;
  readonly resource: AnalyticsLiveLocatorResource;
  readonly providerId: string;
}): string =>
  deriveTicketpayAnalyticsHmac({
    tenantKey: input.tenantKey,
    resource: locatorResourceToHmacResource[input.resource],
    sourceId: input.providerId,
    secret: input.hmacSecret
  });

/**
 * Live raw detail loader. Resolver SQL validates the tenant, event UUID,
 * resource, HMAC target, and publication state before this code decrypts the
 * locator. The final TicketPAY response is checked again against the same
 * provider ID/event/HMAC tuple, preventing a broad export response from being
 * returned accidentally.
 */
export const createTicketpayLiveDetailLoader = (
  options: TicketpayLiveDetailLoaderOptions
): LiveTicketpayDetailLoader => ({
  async load(input: LiveDetailRequest): Promise<unknown> {
    const request = parseLiveDetailRequest(input);
    const locator = await options.locators.resolve({
      eventKey: request.eventKey,
      resource: request.resource,
      subjectKey: request.subjectKey
    });
    if (locator === undefined) return undefined;

    const encrypted = parseAnalyticsSecureSourceLocator(locator);
    if (encrypted.resource !== request.resource || encrypted.subjectHmac !== request.subjectKey)
      return undefined;

    let plaintext;
    try {
      plaintext = options.cipher.decrypt({ tenantKey: options.tenantKey, locator: encrypted });
    } catch {
      // Deliberately indistinguishable from a target that does not exist.
      return undefined;
    }
    if (
      expectedHmac({
        tenantKey: options.tenantKey,
        hmacSecret: options.hmacSecret,
        resource: request.resource,
        providerId: plaintext.providerId
      }) !== request.subjectKey
    )
      return undefined;

    const detail = await options.ticketpay.getLiveDetail(
      parseTicketpayLiveDetailRequest({
        resource: request.resource,
        sourceId: plaintext.providerId,
        eventId: plaintext.eventSourceId
      })
    );
    if (detail === undefined) return undefined;
    if (
      sourceId(detail.id) !== plaintext.providerId ||
      sourceId(detail.event_id) !== plaintext.eventSourceId
    )
      return undefined;
    if (
      expectedHmac({
        tenantKey: options.tenantKey,
        hmacSecret: options.hmacSecret,
        resource: request.resource,
        providerId: sourceId(detail.id)!
      }) !== request.subjectKey
    )
      return undefined;
    return detail;
  }
});
