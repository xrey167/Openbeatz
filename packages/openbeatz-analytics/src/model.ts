/** Shared types of the analytics computation. No personal data, only ids, codes and counts. */

export interface KpiVersion {
  readonly code: string;
  readonly recencyThresholds: readonly number[];
  readonly frequencyThresholds: readonly number[];
  readonly monetaryThresholdsCents: readonly number[];
  readonly monetaryWindowEditions: number;
  readonly soldTicketRule: string;
  readonly claimedCountsAsSold: boolean;
  readonly includeVouchered: boolean;
  readonly carryover2020Policy: string;
  readonly resaleVolumePolicy: string;
  readonly addonAttribution: string;
  readonly admissionCategoryCodes: readonly string[];
  readonly groupMinTickets: number;
  readonly minCellSize: number;
  readonly activeDefinition: string;
  readonly clvHorizonEditions: number;
  readonly rfmMap: readonly {
    readonly lineNo: number;
    readonly pattern: string;
    readonly segmentCode: string;
  }[];
}

export interface EditionInfo {
  readonly eventRowId: string;
  readonly eventKind: string;
  /** Edition number (OB25 = 25); `null` for events without a festival edition. */
  readonly editionNo: number | null;
  readonly startsAt: Date | null;
  readonly endsAt: Date | null;
  readonly presaleStartsAt: Date | null;
  readonly timezone: string;
}

/** How a TicketPAY event relates to its OpenBeatz event. */
export type EventRole = "primary" | "secondary" | "test";

export interface EventMapping {
  readonly edition: EditionInfo;
  readonly role: EventRole;
}

export interface TicketRow {
  readonly sourceId: string;
  readonly recordRowId: string | null;
  readonly eventSourceId: string | null;
  readonly orderSourceId: string | null;
  readonly productSourceId: string | null;
  readonly parentTicketSourceId: string | null;
  readonly status: string | null;
  readonly checkedIn: boolean;
  readonly priceCents: number | null;
  readonly originalPriceCents: number | null;
  readonly ticketFeeCents: number | null;
  readonly channel: string | null;
  readonly createdAt: Date | null;
  readonly updatedAt: Date | null;
}

export interface OrderRow {
  readonly sourceId: string;
  readonly recordRowId: string | null;
  readonly eventSourceId: string | null;
  readonly parentOrderSourceId: string | null;
  readonly status: string | null;
  readonly paid: boolean | null;
  readonly channel: string | null;
  readonly amountCents: number | null;
  readonly paymentMethodCode: string | null;
  readonly hasUsedCode: boolean;
  readonly languageCode: string | null;
  readonly createdAt: Date | null;
}

export interface ProductRow {
  readonly sourceId: string;
  readonly recordRowId: string | null;
  readonly amountCents: number | null;
}

export interface ItemInfo {
  readonly itemRowId: string;
  readonly categoryRowId: string;
  readonly categoryCode: string;
  readonly admissionRelevant: boolean;
  readonly excludedFromCustomerKpi: boolean;
}

export interface CustomerRow {
  readonly rowId: string;
  readonly status: string;
  readonly customerClass: string;
  readonly mergedIntoRowId: string | null;
  readonly privacyBlocked: boolean;
  readonly profilingBlocked: boolean;
  readonly isTest: boolean;
  readonly isInternal: boolean;
}

export interface IdentityData {
  /** Source record row id (order or ticket record) to the customer of its active cluster. */
  readonly buyerByRecord: ReadonlyMap<string, string>;
  readonly holderByRecord: ReadonlyMap<string, string>;
  readonly chipUsers: ReadonlySet<string>;
  readonly generation: number | null;
  readonly irRunRowId: string | null;
  /** Whether the import run that created the newest clusters is published. */
  readonly irRunPublished: boolean;
  /** Clusters that break a protection rule of `v_openbeatz_identity_quality`; `null` when not readable. */
  readonly protectionBreaches: number | null;
}

export interface SourceData {
  readonly editions: readonly EditionInfo[];
  readonly eventBySourceId: ReadonlyMap<string, EventMapping>;
  readonly tickets: readonly TicketRow[];
  readonly orders: ReadonlyMap<string, OrderRow>;
  readonly products: ReadonlyMap<string, ProductRow>;
  readonly ordersWithPayment: ReadonlySet<string>;
  /** Product record row id to the catalogue item. */
  readonly itemByProductRecord: ReadonlyMap<string, ItemInfo>;
  readonly customers: ReadonlyMap<string, CustomerRow>;
  readonly identity: IdentityData;
  readonly importRunRowId: string | null;
  /** Counts of rows the projection has not (yet) mapped. */
  readonly unmapped: {
    readonly ticketsWithoutRecord: number;
    readonly ordersWithoutRecord: number;
    readonly ticketsWithoutEvent: number;
    readonly ordersWithoutEvent: number;
  };
}

/** Column values of a fact row; keys are the table columns. */
export type FactRow = Record<string, unknown> & {
  readonly edition_event_row_id: string;
  readonly row_hash: string;
};

export interface TicketLine {
  readonly row: FactRow;
  readonly ticket: TicketRow;
  readonly mapping: EventMapping;
  readonly saleKind: string | null;
  readonly isSold: boolean;
  readonly isAdmission: boolean;
  readonly isValidAdmission: boolean;
  readonly isExcluded: boolean;
  readonly buyerRecordRowId: string | null;
}

export interface Facts {
  readonly salesOrders: readonly FactRow[];
  readonly ticketLines: readonly TicketLine[];
  /** Source rows per edition event (Q-01) and skipped rows. */
  readonly sourceRowCounts: ReadonlyMap<string, { tickets: number; orders: number }>;
  readonly skipped: {
    readonly unmappedEvent: number;
    readonly unmappedRecord: number;
    readonly otherEventKind: number;
    readonly unclassifiedOrders: number;
  };
}
