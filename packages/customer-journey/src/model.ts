import type { GetTagAssignment, GetTicket, GetTransaction } from "@openbeatz/get-client";
import type {
  TicketpayOrder,
  TicketpayProduct,
  TicketpayTicket,
  TicketpayTransaction
} from "@openbeatz/ticketpay-client";

/** Raw, validated source records that one journey report is calculated from. */
export interface JourneySnapshot {
  readonly ticketpay: {
    readonly orders: readonly TicketpayOrder[];
    readonly tickets: readonly TicketpayTicket[];
    readonly products: readonly TicketpayProduct[];
    readonly transactions: readonly TicketpayTransaction[];
  };
  readonly get: {
    readonly tickets: readonly GetTicket[];
    readonly tagAssignments: readonly GetTagAssignment[];
    /** Transactions per raw GET tag session, loaded through the chip-session endpoint. */
    readonly transactionsBySession: ReadonlyMap<string, readonly GetTransaction[]>;
    /** Tag sessions whose transactions could not be loaded, with the reason. */
    readonly unresolvedSessions: ReadonlyMap<string, string>;
  };
}

export type TicketMatchStatus = "matched" | "unmatched" | "ambiguous";
export type TicketMatchMethod = "barcode" | "external_id";
export type CustomerKeyType = "sso_user" | "email" | "order";

/** Result of step K2: TicketPAY ticket to GET ticket. */
export interface JourneyTicketMatch {
  readonly status: TicketMatchStatus;
  readonly method?: TicketMatchMethod;
  /** True when the GET ticket names TicketPAY as its source (`sourceName`). */
  readonly sourceConfirmed?: boolean;
  readonly getTicketId?: string;
  readonly getTicketType?: string | null;
  readonly getTicketCancelled?: boolean;
  readonly candidates: number;
  readonly reason: string;
}

/** One GET transaction position (product, count and credits). */
export interface JourneyTransactionItem {
  readonly name: string | null;
  readonly type: string;
  readonly productId: string | null;
  readonly productVariantId: string | null;
  readonly productKey: string | null;
  readonly count: number | null;
  readonly realCredits: number;
  readonly giftCredits: number;
  readonly currencyValue: number;
  readonly taxRate: number | null;
  readonly accountingCategory: string | null;
}

export interface JourneyTransaction {
  readonly id: string;
  readonly date: string;
  readonly type: string;
  readonly status: string;
  readonly siteName: string | null;
  readonly realCredits: number;
  readonly giftCredits: number;
  readonly currencyValue: number;
  readonly paymentName: string | null;
  readonly items: readonly JourneyTransactionItem[];
}

export interface JourneyCreditTotals {
  readonly realCredits: number;
  readonly giftCredits: number;
  readonly currencyValue: number;
}

/** Steps K3 and K4: GET chip session and its cashless transactions. */
export interface JourneyChipSession {
  readonly tagSession: string;
  readonly assignmentId: string;
  readonly assignmentType: string;
  readonly assignmentStatus: string;
  readonly transactionsStatus: "loaded" | "unresolved";
  readonly reason?: string;
  readonly transactions: readonly JourneyTransaction[];
  readonly totals: JourneyCreditTotals;
}

export interface JourneyTicket {
  readonly ticketId: string;
  readonly productId: string | null;
  readonly productName: string | null;
  readonly ticketType: string | null;
  readonly status: string | null;
  readonly paid: boolean | null;
  readonly checkedIn: boolean | null;
  readonly barcode: string | null;
  readonly amountCents: number | null;
  readonly match: JourneyTicketMatch;
  readonly chipSessions: readonly JourneyChipSession[];
}

export interface JourneyPayment {
  readonly paymentId: string;
  readonly date: string | null;
  readonly transactionType: string | null;
  readonly paymentMethod: string | null;
  readonly amountCents: number | null;
  readonly currency: string | null;
  readonly payout: boolean | null;
}

export interface JourneyOrder {
  readonly orderId: string;
  readonly eventId: string | null;
  readonly createdAt: string | null;
  readonly status: string | null;
  readonly paid: boolean | null;
  readonly channel: string | null;
  readonly amountCents: number | null;
  readonly currency: string | null;
  readonly tickets: readonly JourneyTicket[];
  readonly payments: readonly JourneyPayment[];
}

export interface JourneyCustomerTotals extends JourneyCreditTotals {
  readonly orders: number;
  readonly orderAmountCents: number;
  readonly paymentAmountCents: number;
  readonly tickets: number;
  readonly ticketsMatched: number;
  readonly chipSessions: number;
  readonly getTransactions: number;
}

export interface JourneyCustomer {
  readonly customerKey: string;
  readonly keyType: CustomerKeyType;
  readonly orders: readonly JourneyOrder[];
  readonly totals: JourneyCustomerTotals;
}

export interface JourneyStatistics {
  readonly customers: number;
  readonly orders: number;
  readonly ordersWithoutCustomerKey: number;
  readonly tickets: number;
  readonly ticketsMatched: number;
  readonly matchedByBarcode: number;
  readonly matchedByExternalId: number;
  readonly matchesSourceConfirmed: number;
  readonly ticketsAmbiguous: number;
  readonly ticketsUnmatched: number;
  readonly chipSessions: number;
  readonly chipSessionsUnresolved: number;
  readonly getTransactions: number;
  readonly getTransactionItems: number;
  readonly payments: number;
}

export interface JourneyUnmatchedGetTicket {
  readonly getTicketId: string;
  readonly externalId: string | null;
  readonly ticketType: string | null;
  readonly sourceName: string | null;
}

export interface JourneyReport {
  readonly generatedAt: string;
  readonly masked: boolean;
  readonly scope: {
    readonly ticketpayEventIds: readonly string[];
    readonly getProjectId: string;
  };
  readonly statistics: JourneyStatistics;
  readonly customers: readonly JourneyCustomer[];
  readonly unmatched: {
    /** TicketPAY tickets whose order is not part of the loaded orders. */
    readonly ticketpayTicketsWithoutOrder: readonly JourneyTicket[];
    /** GET tickets from TicketPAY that no loaded TicketPAY ticket claims. */
    readonly getTicketsWithoutTicketpayTicket: readonly JourneyUnmatchedGetTicket[];
  };
}
