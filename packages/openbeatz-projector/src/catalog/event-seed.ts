/**
 * Start seed of the event master (segment plan §3.3, audit M4, M5): the
 * festival, its editions with their TicketPAY events and the test event.
 * GET projects are not listed: their edition is proven by the source-name
 * suffix of their TicketPAY ticket copies.
 */
export const FESTIVAL_CODE = "OPENBEATZ";
export const FESTIVAL_DESCRIPTION = "Open Beatz Festival";
export const VENUE_CODE = "OB-GELAENDE";
export const EVENT_TIMEZONE = "Europe/Berlin";

export const EVENT_SEED_EVIDENCE = "doc:docs/openbeatz-customer-segment-event-item-plan.md#3.3";
export const SECONDARY_EVENT_EVIDENCE = "doc:docs/openbeatz-source-resolution-audit.md#M4";

export interface EditionSeed {
  readonly editionCode: string;
  readonly year: number;
  /** Primary TicketPAY event (role primary_ticketing). */
  readonly ticketpayEventId: string;
  /** Further TicketPAY events of the edition without an own event (role secondary_ticketing). */
  readonly secondaryTicketpayEventIds: readonly string[];
}

export const EDITION_SEEDS: readonly EditionSeed[] = [
  { editionCode: "OB22", year: 2022, ticketpayEventId: "33962", secondaryTicketpayEventIds: [] },
  { editionCode: "OB23", year: 2023, ticketpayEventId: "79556", secondaryTicketpayEventIds: [] },
  { editionCode: "OB24", year: 2024, ticketpayEventId: "94978", secondaryTicketpayEventIds: [] },
  {
    editionCode: "OB25",
    year: 2025,
    ticketpayEventId: "109459",
    // "- Open Beatz Festival 2025 -": 64 products, no orders; a side reference of OB25.
    secondaryTicketpayEventIds: ["109885"]
  },
  { editionCode: "OB26", year: 2026, ticketpayEventId: "118605", secondaryTicketpayEventIds: [] },
  { editionCode: "OB27", year: 2027, ticketpayEventId: "125447", secondaryTicketpayEventIds: [] }
];

export interface TestEventSeed {
  readonly editionCode: string;
  readonly year: number;
  readonly displayName: string;
  readonly ticketpayEventId: string;
}

/** Test events: kind `test`, only `test` references, never an edition. */
export const TEST_EVENT_SEEDS: readonly TestEventSeed[] = [
  {
    editionCode: "TEST-2024",
    year: 2024,
    displayName: "Test Event 2024",
    ticketpayEventId: "108756"
  }
];

/** TicketPAY event status → `ob_event.status` (`active` means presale open). */
export const eventStatusOf = (
  ticketpayStatus: string | null,
  endsAt: Date | null,
  now: Date
): string => {
  switch (ticketpayStatus) {
    case "occurred":
    case "archived":
      return "completed";
    case "active":
      return endsAt !== null && endsAt.getTime() < now.getTime() ? "completed" : "planned";
    case "cancelled":
    case "canceled":
      return "cancelled";
    default:
      return "unknown";
  }
};

export type EventDayCode = "DO" | "FR" | "SA" | "SO" | "ANREISE" | "ABREISE";

export interface EventDay {
  readonly date: string;
  readonly code: EventDayCode;
  readonly dayNo: number;
  /** ISO weekday, 1 = Monday. */
  readonly weekday: number;
  readonly isFestivalDay: boolean;
}

export interface ValidityCount {
  /** Local date (YYYY-MM-DD) in the event time zone. */
  readonly date: string;
  readonly validFrom: number;
  readonly validUntil: number;
}

/** Local calendar date (YYYY-MM-DD) of an instant in a time zone. */
export const localDate = (instant: Date, timeZone: string): string =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).format(instant);

const addDays = (date: string, days: number): string => {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
};
const isoWeekday = (date: string): number => {
  const day = new Date(`${date}T00:00:00Z`).getUTCDay();
  return day === 0 ? 7 : day;
};
const dayDifference = (from: string, to: string): number =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

const FESTIVAL_CODES: Readonly<Record<number, EventDayCode>> = {
  4: "DO",
  5: "FR",
  6: "SA",
  7: "SO"
};

/** Share of tickets from which a validity date before or after the festival counts as arrival/departure. */
export const ARRIVAL_DEPARTURE_SHARE = 0.005;

/**
 * Event days (50023) of an edition: the festival days from start to end of
 * the primary TicketPAY event (local dates, only Thursday to Sunday have a
 * code), plus arrival days before and departure days after, taken from the
 * ticket validity dates that carry at least 0.5 % of the tickets. `day_no`
 * counts from the first festival day (0); arrival days are negative.
 */
export const deriveEventDays = (input: {
  readonly startsAt: Date;
  readonly endsAt: Date;
  readonly timeZone: string;
  readonly validity: readonly ValidityCount[];
}): EventDay[] => {
  const first = localDate(input.startsAt, input.timeZone);
  const last = localDate(input.endsAt, input.timeZone);
  const days: EventDay[] = [];
  for (let date = first; date <= last; date = addDays(date, 1)) {
    const weekday = isoWeekday(date);
    const code = FESTIVAL_CODES[weekday];
    if (code === undefined) continue;
    days.push({ date, code, dayNo: dayDifference(first, date), weekday, isFestivalDay: true });
  }
  const total = input.validity.reduce((sum, entry) => sum + entry.validFrom, 0);
  if (total > 0) {
    const threshold = total * ARRIVAL_DEPARTURE_SHARE;
    const arrivals = input.validity
      .filter((entry) => entry.date < first && entry.validFrom >= threshold)
      .map((entry) => entry.date)
      .sort();
    const departures = input.validity
      .filter((entry) => entry.date > last && entry.validUntil >= threshold)
      .map((entry) => entry.date)
      .sort();
    const earliest = arrivals[0];
    if (earliest !== undefined && dayDifference(earliest, first) <= 14)
      for (let date = earliest; date < first; date = addDays(date, 1))
        days.push({
          date,
          code: "ANREISE",
          dayNo: dayDifference(first, date),
          weekday: isoWeekday(date),
          isFestivalDay: false
        });
    const latest = departures[departures.length - 1];
    if (latest !== undefined && dayDifference(first, latest) <= 30)
      for (let date = addDays(last, 1); date <= latest; date = addDays(date, 1))
        days.push({
          date,
          code: "ABREISE",
          dayNo: dayDifference(first, date),
          weekday: isoWeekday(date),
          isFestivalDay: false
        });
  }
  return days.sort((a, b) => a.dayNo - b.dayNo);
};
