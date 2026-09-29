import type {
  JourneyChipSession,
  JourneyCustomer,
  JourneyReport,
  JourneyTicket,
  JourneyTicketMatch,
  JourneyTransaction
} from "./model.js";

const eur = (cents: number | null, currency: string | null = "EUR"): string =>
  cents === null
    ? "–"
    : `${(cents / 100).toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${currency ?? ""}`.trim();

const credits = (value: number): string =>
  value.toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const date = (iso: string | null): string => {
  if (iso === null) return "–";
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return parsed.toLocaleString("de-DE", {
    timeZone: "Europe/Berlin",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit"
  });
};

const yesNo = (value: boolean | null, yes: string, no: string): string =>
  value === null ? "–" : value ? yes : no;

const matchLabel = (match: JourneyTicketMatch): string => {
  if (match.status === "matched") {
    const method = match.method === "barcode" ? "Barcode" : "externe ID";
    return `[MATCH ${method}] GET-Ticket ${match.getTicketId ?? "?"}${
      match.getTicketType ? ` · ${match.getTicketType}` : ""
    }${match.getTicketCancelled ? " · storniert" : ""} · ${match.reason}`;
  }
  if (match.status === "ambiguous") return `[MEHRDEUTIG] ${match.reason}`;
  return `[KEIN MATCH] ${match.reason}`;
};

const pad = (value: string, width: number): string =>
  value.length >= width ? value : value + " ".repeat(width - value.length);
const padStart = (value: string, width: number): string =>
  value.length >= width ? value : " ".repeat(width - value.length) + value;

const transactionLine = (t: JourneyTransaction, indent: string): string =>
  `${indent}  ${pad(date(t.date), 17)} ${pad(t.type, 14)} ${pad(t.siteName ?? "–", 22)} real ${padStart(credits(t.realCredits), 9)}  gift ${padStart(credits(t.giftCredits), 8)}  Wert ${padStart(credits(t.currencyValue), 9)}  ${t.status}${t.paymentName === null ? "" : ` · ${t.paymentName}`}`;

const chipLines = (session: JourneyChipSession, indent: string): string[] => {
  const head = `${indent}Chip ${session.tagSession} · ${session.assignmentType} · ${session.assignmentStatus} · ${
    session.transactionsStatus === "loaded"
      ? `${session.transactions.length} Transaktionen · real ${credits(session.totals.realCredits)} · gift ${credits(session.totals.giftCredits)} · Wert ${credits(session.totals.currencyValue)}`
      : `Transaktionen offen: ${session.reason ?? "nicht geladen"}`
  }`;
  const rows = session.transactions.flatMap((t) => [
    transactionLine(t, indent),
    ...t.items.map(
      (item) =>
        `${indent}      ${item.count === null ? "" : `${credits(item.count).replace(/,00$/, "")} × `}${item.name ?? item.productKey ?? "Position"} · ${item.type} · real ${credits(item.realCredits)}${item.giftCredits === 0 ? "" : ` · gift ${credits(item.giftCredits)}`}${item.taxRate === null ? "" : ` · MwSt ${credits(item.taxRate).replace(/,00$/, "")} %`}${item.accountingCategory === null ? "" : ` · ${item.accountingCategory}`}`
    )
  ]);
  return [head, ...rows];
};

const ticketLines = (ticket: JourneyTicket, indent: string): string[] => [
  `${indent}Ticket ${ticket.ticketId} · ${ticket.productName ?? ticket.ticketType ?? "Produkt " + (ticket.productId ?? "?")} · ${eur(ticket.amountCents)} · Barcode ${ticket.barcode ?? "–"} · ${yesNo(ticket.checkedIn, "eingecheckt", "nicht eingecheckt")}`,
  `${indent}  ${matchLabel(ticket.match)}`,
  ...ticket.chipSessions.flatMap((session) => chipLines(session, `${indent}    `))
];

const customerLines = (customer: JourneyCustomer): string[] => {
  const t = customer.totals;
  const lines = [
    "",
    `Debitor ${customer.customerKey} · ${t.orders} ${t.orders === 1 ? "Auftrag" : "Aufträge"} · ${eur(t.orderAmountCents)} · bezahlt ${eur(t.paymentAmountCents)} · Tickets ${t.ticketsMatched}/${t.tickets} bei GET · ${t.chipSessions} Chips · ${t.getTransactions} GET-Transaktionen · real ${credits(t.realCredits)} · gift ${credits(t.giftCredits)}`
  ];
  for (const order of customer.orders) {
    lines.push(
      `  Auftrag ${order.orderId} · ${date(order.createdAt)} · ${order.status ?? "–"} · ${yesNo(order.paid, "bezahlt", "offen")} · ${eur(order.amountCents, order.currency ?? "EUR")} · ${order.channel ?? "–"}`
    );
    for (const payment of order.payments) {
      lines.push(
        `    Zahlung ${payment.paymentId} · ${date(payment.date)} · ${payment.transactionType ?? "–"} · ${payment.paymentMethod ?? "–"} · ${eur(payment.amountCents, payment.currency ?? "EUR")}`
      );
    }
    for (const ticket of order.tickets) lines.push(...ticketLines(ticket, "    "));
  }
  return lines;
};

/** Plain-text report in the order Kunde → TicketPAY → GET, readable in any terminal. */
export const formatJourneyReport = (report: JourneyReport): string => {
  const s = report.statistics;
  const lines = [
    `OpenBeatz Customer Journey · erstellt ${date(report.generatedAt)}${report.masked ? " · maskiert" : " · UNMASKIERT"}`,
    `Umfang: TicketPAY-Events ${report.scope.ticketpayEventIds.join(", ")} · GET-Projekt ${report.scope.getProjectId}`,
    `Debitoren ${s.customers} · Aufträge ${s.orders} (ohne SSO/E-Mail: ${s.ordersWithoutCustomerKey}) · Zahlungen ${s.payments}`,
    `Tickets ${s.tickets} · zugeordnet ${s.ticketsMatched} (Barcode ${s.matchedByBarcode}, externe ID ${s.matchedByExternalId}, Quelle TicketPAY bestätigt ${s.matchesSourceConfirmed}) · mehrdeutig ${s.ticketsAmbiguous} · ohne Treffer ${s.ticketsUnmatched}`,
    `Chip-Sessions ${s.chipSessions} (offen ${s.chipSessionsUnresolved}) · GET-Transaktionen ${s.getTransactions} mit ${s.getTransactionItems} Positionen`
  ];
  for (const customer of report.customers) lines.push(...customerLines(customer));
  if (report.unmatched.ticketpayTicketsWithoutOrder.length > 0) {
    lines.push(
      "",
      `TicketPAY-Tickets ohne geladenen Auftrag: ${report.unmatched.ticketpayTicketsWithoutOrder.length}`
    );
    for (const ticket of report.unmatched.ticketpayTicketsWithoutOrder)
      lines.push(...ticketLines(ticket, "  "));
  }
  if (report.unmatched.getTicketsWithoutTicketpayTicket.length > 0) {
    lines.push(
      "",
      `GET-Tickets aus TicketPAY ohne TicketPAY-Gegenstück: ${report.unmatched.getTicketsWithoutTicketpayTicket.length}`
    );
    for (const ticket of report.unmatched.getTicketsWithoutTicketpayTicket) {
      lines.push(
        `  GET-Ticket ${ticket.getTicketId} · externalId ${ticket.externalId ?? "–"} · ${ticket.ticketType ?? "–"}`
      );
    }
  }
  return `${lines.join("\n")}\n`;
};
