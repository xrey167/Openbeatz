import type { GetTagAssignment, GetTicket, GetTransaction } from "@openbeatz/get-client";
import type { TicketpayTicket } from "@openbeatz/ticketpay-client";

import type {
  CustomerKeyType,
  JourneyChipSession,
  JourneyCreditTotals,
  JourneyCustomer,
  JourneyOrder,
  JourneyPayment,
  JourneyReport,
  JourneySnapshot,
  JourneyTicket,
  JourneyTicketMatch,
  JourneyTransaction,
  JourneyUnmatchedGetTicket
} from "./model.js";
import { createMasker } from "./privacy.js";

export interface JourneyReportOptions {
  readonly ticketpayEventIds: readonly (string | number)[];
  readonly getProjectId: string;
  /** Masks barcodes, e-mail addresses, SSO ids and chip ids in the output (default true). */
  readonly mask?: boolean;
  /** Restricts the report to one customer: an SSO user id or an order e-mail address. */
  readonly customer?: string;
  readonly now?: Date;
}

const text = (value: unknown): string | null => {
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed.length === 0 ? null : trimmed;
  }
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return null;
};

const decimal = (value: unknown): number => {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

const cents = (centValue: unknown, decimalValue: unknown): number | null => {
  if (typeof centValue === "number" && Number.isInteger(centValue)) return centValue;
  if (decimalValue === undefined || decimalValue === null || decimalValue === "") return null;
  const parsed = Number(decimalValue);
  return Number.isFinite(parsed) ? Math.round(parsed * 100) : null;
};

const bool = (value: unknown): boolean | null => (typeof value === "boolean" ? value : null);

const isFromTicketpay = (ticket: GetTicket): boolean =>
  /ticket\s*pay/i.test(ticket.sourceName ?? "");

const pushTo = <K, V>(map: Map<K, V[]>, key: K, value: V): void => {
  const list = map.get(key);
  if (list === undefined) map.set(key, [value]);
  else if (!list.includes(value)) list.push(value);
};

/** TicketPAY ticket barcode: documented as `barcode_value` (= `qrcode_value` = `ticketnumber`). */
const ticketpayBarcode = (ticket: TicketpayTicket): string | null => {
  const raw = ticket as TicketpayTicket & {
    readonly code?: unknown;
    readonly ticket_code?: unknown;
  };
  return (
    text(ticket.barcode_value) ??
    text(ticket.qrcode_value) ??
    text(ticket.ticketnumber) ??
    text(ticket.barcode) ??
    text(raw.ticket_code) ??
    text(raw.code)
  );
};

const ticketOrderId = (ticket: TicketpayTicket): string | null =>
  text(ticket.shop_order_id) ?? text(ticket.order_id);

interface RawTicketLink {
  readonly match: JourneyTicketMatch;
  readonly getTicket?: GetTicket;
  readonly assignments: readonly GetTagAssignment[];
}

/**
 * Steps K2 and K3 on raw source data: finds the GET ticket for every TicketPAY
 * ticket and the tag assignments (chip sessions) that ticket was scanned onto.
 * Only exact keys are used: the barcode, or the TicketPAY ticket/order id that
 * the TicketPAY-to-GET push wrote into GET `externalId`.
 */
export const linkTickets = (snapshot: JourneySnapshot): Map<TicketpayTicket, RawTicketLink> => {
  const byBarcode = new Map<string, GetTicket[]>();
  const byExternalId = new Map<string, GetTicket[]>();
  for (const ticket of snapshot.get.tickets) {
    const barcode = text(ticket.barcode);
    if (barcode !== null) pushTo(byBarcode, barcode, ticket);
    const externalId = text(ticket.externalId);
    if (externalId !== null && isFromTicketpay(ticket)) pushTo(byExternalId, externalId, ticket);
  }
  const assignmentsByTicketId = new Map<string, GetTagAssignment[]>();
  const assignmentsByExternalId = new Map<string, GetTagAssignment[]>();
  for (const assignment of snapshot.get.tagAssignments) {
    if (assignment.ticketId !== undefined)
      pushTo(assignmentsByTicketId, assignment.ticketId, assignment);
    const external = text(assignment.externalTicketId);
    if (external !== null) pushTo(assignmentsByExternalId, external, assignment);
  }

  const provisional = new Map<
    TicketpayTicket,
    { match: JourneyTicketMatch; getTicket?: GetTicket }
  >();
  const claims = new Map<string, TicketpayTicket[]>();
  for (const ticket of snapshot.ticketpay.tickets) {
    const barcode = ticketpayBarcode(ticket);
    const barcodeCandidates = barcode === null ? [] : (byBarcode.get(barcode) ?? []);
    let candidates = barcodeCandidates;
    let method: "barcode" | "external_id" = "barcode";
    if (candidates.length === 0) {
      const keys = [text(ticket.id), ticketOrderId(ticket)].filter(
        (key): key is string => key !== null
      );
      candidates = [...new Set(keys.flatMap((key) => byExternalId.get(key) ?? []))];
      method = "external_id";
    }
    if (candidates.length === 1) {
      const getTicket = candidates[0] as GetTicket;
      provisional.set(ticket, {
        getTicket,
        match: {
          status: "matched",
          method,
          sourceConfirmed: isFromTicketpay(getTicket),
          getTicketId: getTicket.id,
          getTicketType: getTicket.ticketTypeName ?? null,
          getTicketCancelled: getTicket.cancelled,
          candidates: 1,
          reason:
            method === "barcode"
              ? isFromTicketpay(getTicket)
                ? "Barcode identisch, GET-Quelle TicketPAY"
                : "Barcode identisch, GET-Quelle nicht als TicketPAY gekennzeichnet"
              : "GET externalId entspricht TicketPAY-Ticket- bzw. Auftrags-ID"
        }
      });
      pushTo(claims, getTicket.id, ticket);
    } else if (candidates.length > 1) {
      provisional.set(ticket, {
        match: {
          status: "ambiguous",
          method,
          candidates: candidates.length,
          reason: `${candidates.length} GET-Tickets passen zu ${method === "barcode" ? "diesem Barcode" : "dieser ID"}`
        }
      });
    } else {
      provisional.set(ticket, {
        match: {
          status: "unmatched",
          candidates: 0,
          reason:
            barcode === null
              ? "TicketPAY liefert keinen Barcode und keine GET externalId passt"
              : "Kein GET-Ticket mit diesem Barcode oder dieser ID"
        }
      });
    }
  }

  const links = new Map<TicketpayTicket, RawTicketLink>();
  for (const [ticket, entry] of provisional) {
    const getTicket = entry.getTicket;
    if (getTicket !== undefined && (claims.get(getTicket.id)?.length ?? 0) > 1) {
      links.set(ticket, {
        assignments: [],
        match: {
          status: "ambiguous",
          method: entry.match.method ?? "barcode",
          candidates: 1,
          reason: `GET-Ticket wird von ${claims.get(getTicket.id)?.length ?? 0} TicketPAY-Tickets beansprucht`
        }
      });
      continue;
    }
    if (getTicket === undefined) {
      links.set(ticket, { match: entry.match, assignments: [] });
      continue;
    }
    const external = text(getTicket.externalId);
    const assignments = [
      ...new Set([
        ...(assignmentsByTicketId.get(getTicket.id) ?? []),
        ...(external === null ? [] : (assignmentsByExternalId.get(external) ?? []))
      ])
    ];
    links.set(ticket, { match: entry.match, getTicket, assignments });
  }
  return links;
};

const assignmentSessions = (assignment: GetTagAssignment): string[] => {
  const sessions = [assignment.tagSession, ...(assignment.tagSessions ?? [])]
    .map((session) => text(session))
    .filter((session): session is string => session !== null);
  return [...new Set(sessions)];
};

/** Chip sessions whose transactions must be loaded for the matched TicketPAY tickets (K4). */
export const tagSessionsToLoad = (snapshot: JourneySnapshot): string[] => {
  const sessions = new Set<string>();
  for (const link of linkTickets(snapshot).values()) {
    for (const assignment of link.assignments) {
      for (const session of assignmentSessions(assignment)) sessions.add(session);
    }
  }
  return [...sessions];
};

const toTransaction = (transaction: GetTransaction): JourneyTransaction => ({
  id: transaction.id,
  date: transaction.transactionDate ?? transaction.serverReceiveDate,
  type: transaction.type,
  status: transaction.status,
  siteName: transaction.siteName ?? null,
  realCredits: decimal(transaction.realCreditsGross),
  giftCredits: decimal(transaction.giftCreditsGross),
  currencyValue: decimal(transaction.currencyValueGross),
  paymentName: transaction.payment?.name ?? transaction.payment?.provider ?? null,
  items: transaction.finances.map((item) => ({
    name: item.name ?? null,
    type: item.type,
    productId: item.productId ?? null,
    productVariantId: item.productVariantId ?? null,
    productKey: item.productKey ?? null,
    count: item.count ?? null,
    realCredits: decimal(item.itemRealCreditsGross),
    giftCredits: decimal(item.itemGiftCreditsGross),
    currencyValue: decimal(item.itemCurrencyValueGross),
    taxRate:
      item.taxRateRate === null || item.taxRateRate === undefined
        ? null
        : decimal(item.taxRateRate),
    accountingCategory: item.accountingCategoryName ?? null
  }))
});

const creditTotals = (transactions: readonly JourneyTransaction[]): JourneyCreditTotals => ({
  realCredits: round(transactions.reduce((sum, t) => sum + t.realCredits, 0)),
  giftCredits: round(transactions.reduce((sum, t) => sum + t.giftCredits, 0)),
  currencyValue: round(transactions.reduce((sum, t) => sum + t.currencyValue, 0))
});

const round = (value: number): number => Math.round(value * 100) / 100;

const byDate = <T extends { readonly date: string | null }>(a: T, b: T): number =>
  (a.date ?? "").localeCompare(b.date ?? "");

interface CustomerKey {
  readonly raw: string;
  readonly type: CustomerKeyType;
}

/**
 * Builds the complete journey: customer → TicketPAY orders, tickets and
 * payments → matched GET ticket → chip sessions → cashless transactions.
 * The function is pure; it only reads the supplied snapshot.
 */
export const buildCustomerJourneyReport = (
  snapshot: JourneySnapshot,
  options: JourneyReportOptions
): JourneyReport => {
  const masker = createMasker(options.mask ?? true);
  const links = linkTickets(snapshot);
  const products = new Map(
    snapshot.ticketpay.products.map((product) => [String(product.id), product])
  );

  const ticketsByOrder = new Map<string, TicketpayTicket[]>();
  const ticketsWithoutOrder: TicketpayTicket[] = [];
  const orderIds = new Set(snapshot.ticketpay.orders.map((order) => String(order.id)));
  for (const ticket of snapshot.ticketpay.tickets) {
    const orderId = ticketOrderId(ticket);
    if (orderId !== null && orderIds.has(orderId)) pushTo(ticketsByOrder, orderId, ticket);
    else ticketsWithoutOrder.push(ticket);
  }
  const paymentsByOrder = new Map<string, JourneyPayment[]>();
  for (const payment of snapshot.ticketpay.transactions) {
    const orderId = text(payment.shop_order_id);
    if (orderId === null) continue;
    pushTo(paymentsByOrder, orderId, {
      paymentId: String(payment.id),
      date: payment.created_iso ?? payment.updated_iso ?? null,
      transactionType: payment.transaction_type ?? null,
      paymentMethod:
        payment.payment_handle_translated ??
        payment.payment_handle_type ??
        payment.payment_handle ??
        null,
      amountCents: cents(payment.amount_cents, payment.amount),
      currency: payment.currency ?? null,
      payout: bool(payment.payout)
    });
  }

  const chipSession = (assignment: GetTagAssignment, session: string): JourneyChipSession => {
    const loaded = snapshot.get.transactionsBySession.get(session);
    const transactions = (loaded ?? []).map(toTransaction).sort(byDate);
    const unresolvedReason = snapshot.get.unresolvedSessions.get(session);
    return {
      tagSession: masker.tagSession(session),
      assignmentId: assignment.id,
      assignmentType: assignment.type,
      assignmentStatus: assignment.status,
      transactionsStatus: loaded === undefined ? "unresolved" : "loaded",
      ...(loaded === undefined
        ? { reason: unresolvedReason ?? "Transaktionen dieser Chip-Session wurden nicht geladen" }
        : {}),
      transactions,
      totals: creditTotals(transactions)
    };
  };

  const journeyTicket = (ticket: TicketpayTicket): JourneyTicket => {
    const link = links.get(ticket);
    const match: JourneyTicketMatch = link?.match ?? {
      status: "unmatched",
      candidates: 0,
      reason: "Nicht abgeglichen"
    };
    // TicketPAY documents the sold product as `source_item_id`.
    const productId =
      text(ticket.source_item_id) ?? text(ticket.product_id) ?? text(ticket.article_id);
    const product = productId === null ? undefined : products.get(productId);
    const sessions = (link?.assignments ?? []).flatMap((assignment) =>
      assignmentSessions(assignment).map((session) => chipSession(assignment, session))
    );
    return {
      ticketId: String(ticket.id),
      productId,
      productName: product?.name_de ?? product?.name_en ?? ticket.ticket_name ?? null,
      ticketType: ticket.ticket_type ?? null,
      status: ticket.status ?? null,
      paid: bool(ticket.paid),
      checkedIn: bool(ticket.checked_in),
      barcode: masker.barcode(ticketpayBarcode(ticket)),
      // The ticket's own price wins; otherwise the product list price is shown.
      amountCents:
        cents(ticket.amount_cents ?? ticket.price_cents, ticket.amount ?? ticket.price) ??
        (product === undefined ? null : cents(product.amount_cents, product.amount)),
      match:
        masker.enabled && match.getTicketId !== undefined
          ? { ...match, getTicketId: masker.identifier(match.getTicketId) }
          : match,
      chipSessions: sessions
    };
  };

  const customerKeyOf = (orderId: string, sso: unknown, email: unknown): CustomerKey => {
    const ssoId = text(sso);
    if (ssoId !== null) return { raw: ssoId, type: "sso_user" };
    const mail = text(email);
    if (mail !== null) return { raw: mail.toLowerCase(), type: "email" };
    return { raw: orderId, type: "order" };
  };
  const displayKey = (key: CustomerKey): string => {
    if (key.type === "sso_user") return `sso:${masker.identifier(key.raw)}`;
    if (key.type === "email") return `email:${masker.email(key.raw)}`;
    return `auftrag:${key.raw}`;
  };

  const requested = text(options.customer)?.toLowerCase();
  const customers = new Map<string, { key: CustomerKey; orders: JourneyOrder[] }>();
  let ordersWithoutCustomerKey = 0;
  for (const order of snapshot.ticketpay.orders) {
    const orderId = String(order.id);
    const key = customerKeyOf(orderId, order.sso_user_id, order.mail ?? order.email);
    if (key.type === "order") ordersWithoutCustomerKey += 1;
    if (requested !== undefined && key.raw.toLowerCase() !== requested) continue;
    const journeyOrder: JourneyOrder = {
      orderId,
      eventId: text(order.event_id),
      createdAt: order.created_iso ?? null,
      status: order.status ?? null,
      paid: bool(order.paid),
      channel: order.channel ?? null,
      amountCents: cents(order.amount_cents, order.amount),
      currency: order.currency ?? null,
      tickets: (ticketsByOrder.get(orderId) ?? []).map(journeyTicket),
      payments: (paymentsByOrder.get(orderId) ?? []).sort(byDate)
    };
    const mapKey = `${key.type}\u0000${key.raw}`;
    const entry = customers.get(mapKey);
    if (entry === undefined) customers.set(mapKey, { key, orders: [journeyOrder] });
    else entry.orders.push(journeyOrder);
  }

  const journeyCustomers: JourneyCustomer[] = [...customers.values()].map(({ key, orders }) => {
    orders.sort((a, b) => (a.createdAt ?? "").localeCompare(b.createdAt ?? ""));
    const tickets = orders.flatMap((order) => order.tickets);
    const sessions = tickets.flatMap((ticket) => ticket.chipSessions);
    const transactions = sessions.flatMap((session) => session.transactions);
    return {
      customerKey: displayKey(key),
      keyType: key.type,
      orders,
      totals: {
        orders: orders.length,
        orderAmountCents: orders.reduce((sum, order) => sum + (order.amountCents ?? 0), 0),
        paymentAmountCents: orders
          .flatMap((order) => order.payments)
          .reduce((sum, payment) => sum + (payment.amountCents ?? 0), 0),
        tickets: tickets.length,
        ticketsMatched: tickets.filter((ticket) => ticket.match.status === "matched").length,
        chipSessions: sessions.length,
        getTransactions: transactions.length,
        ...creditTotals(transactions)
      }
    };
  });
  journeyCustomers.sort(
    (a, b) =>
      b.totals.orderAmountCents - a.totals.orderAmountCents ||
      a.customerKey.localeCompare(b.customerKey)
  );

  const claimedGetTickets = new Set(
    [...links.values()].flatMap((link) => (link.getTicket === undefined ? [] : [link.getTicket.id]))
  );
  const getTicketsWithoutTicketpayTicket: JourneyUnmatchedGetTicket[] = snapshot.get.tickets
    .filter((ticket) => isFromTicketpay(ticket) && !claimedGetTickets.has(ticket.id))
    .map((ticket) => ({
      getTicketId: masker.identifier(ticket.id),
      externalId: text(ticket.externalId),
      ticketType: ticket.ticketTypeName ?? null,
      sourceName: ticket.sourceName ?? null
    }));

  const allLinks = [...links.values()];
  const matched = allLinks.filter((link) => link.match.status === "matched");
  const allSessions = journeyCustomers.flatMap((customer) =>
    customer.orders.flatMap((order) => order.tickets.flatMap((ticket) => ticket.chipSessions))
  );
  return {
    generatedAt: (options.now ?? new Date()).toISOString(),
    masked: masker.enabled,
    scope: {
      ticketpayEventIds: options.ticketpayEventIds.map(String),
      getProjectId: options.getProjectId
    },
    statistics: {
      customers: journeyCustomers.length,
      orders: journeyCustomers.reduce((sum, customer) => sum + customer.totals.orders, 0),
      ordersWithoutCustomerKey,
      tickets: allLinks.length,
      ticketsMatched: matched.length,
      matchedByBarcode: matched.filter((link) => link.match.method === "barcode").length,
      matchedByExternalId: matched.filter((link) => link.match.method === "external_id").length,
      matchesSourceConfirmed: matched.filter((link) => link.match.sourceConfirmed === true).length,
      ticketsAmbiguous: allLinks.filter((link) => link.match.status === "ambiguous").length,
      ticketsUnmatched: allLinks.filter((link) => link.match.status === "unmatched").length,
      chipSessions: allSessions.length,
      chipSessionsUnresolved: allSessions.filter((s) => s.transactionsStatus === "unresolved")
        .length,
      getTransactions: allSessions.reduce((sum, session) => sum + session.transactions.length, 0),
      getTransactionItems: allSessions.reduce(
        (sum, session) =>
          sum +
          session.transactions.reduce((count, transaction) => count + transaction.items.length, 0),
        0
      ),
      payments: snapshot.ticketpay.transactions.length
    },
    customers: journeyCustomers,
    unmatched: {
      ticketpayTicketsWithoutOrder: ticketsWithoutOrder.map(journeyTicket),
      getTicketsWithoutTicketpayTicket
    }
  };
};
