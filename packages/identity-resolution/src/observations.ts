import type { Pseudonymizer } from "@openbeatz/source-store-loader";

import { buildKeys, type IdentityHasher } from "./keys.js";
import { ROLE_RESOURCE, type IdentityRole, type Observation } from "./model.js";
import {
  normAddress,
  normCountry,
  normDob,
  normEmail,
  normName,
  normPhone,
  normText,
  normZip,
  type EmailOptions,
  type PhoneOptions,
  type QualityFlag
} from "./normalize.js";

type SourceRecord = Readonly<Record<string, unknown>>;

/** A TicketPAY order or ticket, a GET ticket or tag assignment: validated client records. */
export interface IdentityInput {
  readonly ticketpayEvents?: readonly SourceRecord[];
  readonly getProjects?: readonly SourceRecord[];
  readonly orders: readonly SourceRecord[];
  readonly tickets: readonly SourceRecord[];
  readonly getTickets?: readonly { readonly projectId: string; readonly ticket: SourceRecord }[];
  readonly tagAssignments?: readonly {
    readonly projectId: string;
    readonly assignment: SourceRecord;
  }[];
  readonly ssoLogins?: readonly SsoLogin[];
}

/** An SSO login or account sync (§6.2). The e-mail counts only when verified. */
export interface SsoLogin {
  readonly subject: string;
  readonly email?: string | null;
  readonly emailVerified?: boolean;
  readonly givenName?: string | null;
  readonly familyName?: string | null;
  readonly birthdate?: string | null;
  readonly observedAt: string;
}

export interface ExtractionOptions {
  /** `personalize_status` values that count as personalized (§2.9, confirm in the dry run, Q1). */
  readonly personalizedStatuses: ReadonlySet<string>;
  readonly email?: EmailOptions;
  readonly phone?: PhoneOptions;
  /** `YYYY-MM-DD` of the run. */
  readonly importDate: string;
  /** Per-event DOB sentinel detector: minimum share and count (§2.5.6). */
  readonly sentinelShare?: number;
  readonly sentinelMinCount?: number;
  /** Which tickets are admission tickets for G5 (§4.3); see {@link isAdmissionTicket}. */
  readonly admission?: AdmissionOptions;
  /**
   * Source event key (`ticketpay:<id>`, `get:<project id>`) → canonical event
   * (`event:<ob_event row id>`), from the manual event links. G5 compares
   * admissions per canonical event; unlinked events stay per source event.
   */
  readonly canonicalEvents?: ReadonlyMap<string, string>;
}

/**
 * G5 counts only admission tickets (`ob_item.item_kind='admission'`). The
 * product of a ticket (TicketPAY `source_item_id`/`product_id`/`article_id`,
 * GET `ticketTypeId`) decides, in this order: an explicit allow list, the item
 * kind resolved from the store's item links, an explicit deny list, and
 * finally the product name (camping, parking, lockers, upgrades and the like
 * are not admissions).
 */
export interface AdmissionOptions {
  /** If non-empty, only these product ids are admission tickets. */
  readonly admissionProductIds?: ReadonlySet<string>;
  /** Product ids that are never admission tickets. */
  readonly nonAdmissionProductIds?: ReadonlySet<string>;
  /** `ob_item.item_kind` per TicketPAY product source HMAC (`source:ticketpay:products`). */
  readonly itemKindByProductHmac?: ReadonlyMap<string, string>;
}

/** Product names that are not admissions (checked only when nothing else decides). */
const NON_ADMISSION_NAME =
  /camp|zelt|tent|caravan|wohnmobil|glamp|park|locker|schlie(?:ss|ß)fach|upgrade|shuttle|\bbus|transfer|merch|voucher|gutschein|token|pfand|deposit|garderobe|cloakroom|early.?check.?in|addon|add-on/i;

export const isAdmissionTicket = (
  productId: string | null,
  names: readonly unknown[],
  options: AdmissionOptions | undefined,
  pseudonyms: Pseudonymizer | null
): boolean => {
  const allow = options?.admissionProductIds;
  if (allow !== undefined && allow.size > 0) return productId !== null && allow.has(productId);
  if (productId !== null && pseudonyms !== null && options?.itemKindByProductHmac !== undefined) {
    const kind = options.itemKindByProductHmac.get(
      pseudonyms.hmac("source:ticketpay:products", productId)
    );
    if (kind !== undefined && kind !== "unknown") return kind === "admission";
  }
  if (productId !== null && options?.nonAdmissionProductIds?.has(productId) === true) return false;
  return !names.some((name) => typeof name === "string" && NON_ADMISSION_NAME.test(name));
};

export interface ExtractionStats {
  readonly inheritedHolders: number;
  readonly nonPersonalizedTickets: number;
  readonly ticketpayCopies: number;
  readonly ticketpayCopiesBridged: number;
  readonly getTicketsWithoutPerson: number;
  readonly tagAssignmentsWithoutPerson: number;
  readonly chipNameAgreement: number;
  readonly chipNameComparisons: number;
  readonly dobAgeChecks: number;
  readonly dobAgeMismatches: number;
  readonly zipCityChecks: number;
  readonly sentinelDobs: number;
  readonly ticketsPerOrder: ReadonlyMap<string, number>;
}

export interface Extraction {
  readonly observations: Observation[];
  readonly byKey: ReadonlyMap<string, Observation>;
  readonly stats: ExtractionStats;
}

const field = (record: SourceRecord, ...names: readonly string[]): unknown => {
  for (const name of names) {
    const value = record[name];
    if (value !== undefined && value !== null && value !== "") return value;
  }
  return null;
};

const idText = (value: unknown): string | null => {
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length === 0 ? null : trimmed;
};

const isoDate = (value: unknown): string | null => {
  if (typeof value !== "string") return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString().slice(0, 10);
};

interface PersonFields {
  readonly given: unknown;
  readonly family: unknown;
  readonly email: unknown;
  readonly birthday: unknown;
  readonly phone: unknown;
  readonly street: unknown;
  readonly zip: unknown;
  readonly country: unknown;
  readonly company: unknown;
  readonly age?: unknown;
}

const ticketpayPerson = (record: SourceRecord): PersonFields => ({
  given: field(record, "firstname", "first_name", "given_name"),
  family: field(record, "lastname", "last_name", "family_name"),
  email: field(record, "mail", "email"),
  birthday: field(record, "birthday", "birthdate", "date_of_birth"),
  phone: field(record, "phone", "mobile", "telephone"),
  street: field(record, "street", "address"),
  zip: field(record, "zip", "zipcode", "postcode", "postal_code"),
  country: field(record, "country", "country_code"),
  company: field(record, "company_name", "company"),
  age: field(record, "age")
});

const getPerson = (record: SourceRecord): PersonFields => ({
  given: field(record, "givenName"),
  family: field(record, "familyName"),
  email: field(record, "email"),
  birthday: field(record, "dateOfBirth"),
  phone: field(record, "phone"),
  street: field(record, "street"),
  zip: field(record, "zipCode"),
  country: field(record, "country"),
  company: field(record, "companyName")
});

interface ObservationBase {
  readonly role: IdentityRole;
  readonly sourceId: string;
  readonly eventKey: string | null;
  readonly eventStartDate: string | null;
  readonly orderId: string | null;
  readonly ticketContext: string | null;
  readonly admissionBarcodeHmac: string | null;
  readonly admitted: boolean;
  readonly parentKey: string | null;
  readonly observedAt: string;
  readonly ssoSubject?: string | null;
  readonly emailVerified?: boolean;
  readonly chain?: Observation["chain"];
}

const NO_CHAIN: Observation["chain"] = {
  tpTicketId: null,
  getTicketId: null,
  bridgeBarcodeHmac: null
};

export const extractObservations = (
  input: IdentityInput,
  pseudonyms: Pseudonymizer,
  hash: IdentityHasher,
  options: ExtractionOptions
): Extraction => {
  const observations: Observation[] = [];
  const byKey = new Map<string, Observation>();
  let inheritedHolders = 0;
  let nonPersonalizedTickets = 0;
  let ticketpayCopies = 0;
  let ticketpayCopiesBridged = 0;
  let getTicketsWithoutPerson = 0;
  let tagAssignmentsWithoutPerson = 0;
  let chipNameAgreement = 0;
  let chipNameComparisons = 0;
  let dobAgeChecks = 0;
  let dobAgeMismatches = 0;
  let zipCityChecks = 0;

  const eventStart = new Map<string, string | null>();
  for (const event of input.ticketpayEvents ?? []) {
    const id = idText(event.id);
    if (id !== null)
      eventStart.set(`ticketpay:${id}`, isoDate(field(event, "start_time", "starts_at")));
  }
  for (const project of input.getProjects ?? []) {
    const id = idText(project.id);
    if (id !== null) eventStart.set(`get:${id}`, isoDate(field(project, "beginDate")));
  }

  const create = (base: ObservationBase, person: PersonFields | null): Observation => {
    const { system, resource } = ROLE_RESOURCE[base.role];
    const sourceHmac = pseudonyms.hmac(`source:${system}:${resource}`, base.sourceId);
    const flags = new Set<QualityFlag>();
    const name =
      person === null ? { name: null, flags: [] } : normName(person.given, person.family);
    const email =
      person === null ? { email: null, flags: [] } : normEmail(person.email, options.email);
    const country = person === null ? null : normCountry(person.country, person.zip);
    const phone =
      person === null
        ? { phone: null, flags: [] }
        : normPhone(person.phone, country, options.phone);
    const ticketAge = person?.age === undefined || person.age === null ? null : Number(person.age);
    const dob =
      person === null
        ? { dob: null, flags: [] }
        : normDob(person.birthday, {
            eventStartDate: base.eventStartDate,
            importDate: options.importDate,
            ticketAge: Number.isFinite(ticketAge) ? ticketAge : null
          });
    if (
      person !== null &&
      typeof ticketAge === "number" &&
      Number.isFinite(ticketAge) &&
      dob.dob !== null
    )
      dobAgeChecks += 1;
    if (dob.flags.includes("dob_suspect")) {
      dobAgeChecks += 1;
      dobAgeMismatches += 1;
    }
    for (const flag of [...name.flags, ...email.flags, ...phone.flags, ...dob.flags])
      flags.add(flag);
    if (person !== null && normText(person.company) !== null) flags.add("organization");
    const zip = person === null ? null : normZip(person.zip, country);
    if (zip !== null) zipCityChecks += 1;
    const observation: Observation = {
      key: `${base.role}:${sourceHmac}`,
      role: base.role,
      sourceSystem: system,
      sourceResource: `${system}:${resource}`,
      sourceId: base.sourceId,
      sourceHmac,
      eventKey: base.eventKey,
      concurrencyEventKey:
        base.eventKey === null
          ? null
          : (options.canonicalEvents?.get(base.eventKey) ?? base.eventKey),
      eventStartDate: base.eventStartDate,
      orderId: base.orderId,
      ticketContext: base.ticketContext,
      chain: base.chain ?? NO_CHAIN,
      admissionBarcodeHmac: base.admissionBarcodeHmac,
      admitted: base.admitted,
      parentKey: base.parentKey,
      observedAt: base.observedAt,
      flags,
      name: name.name,
      email: email.email,
      dob: dob.dob,
      phone: phone.phone,
      zipKey: country !== null && zip !== null ? `${country}|${zip}` : null,
      address: person === null ? null : normAddress(person.street, person.zip, person.country),
      ssoSubject: base.ssoSubject ?? null,
      emailVerified: base.emailVerified ?? false,
      keys: new Map()
    };
    return observation;
  };
  const add = (observation: Observation): Observation => {
    const existing = byKey.get(observation.key);
    if (existing !== undefined) return existing;
    observations.push(observation);
    byKey.set(observation.key, observation);
    return observation;
  };
  const observedAt = (record: SourceRecord): string =>
    idText(field(record, "created_iso", "updated_iso", "updateDate")) ??
    `${options.importDate}T00:00:00.000Z`;

  // ── buyers ────────────────────────────────────────────────────────────────
  const orders = new Map<string, SourceRecord>();
  const buyers = new Map<string, Observation>();
  for (const order of input.orders) {
    const id = idText(order.id);
    if (id === null || orders.has(id)) continue;
    orders.set(id, order);
    const eventId = idText(order.event_id);
    const eventKey = eventId === null ? null : `ticketpay:${eventId}`;
    const buyer = add(
      create(
        {
          role: "buyer",
          sourceId: id,
          eventKey,
          eventStartDate: eventKey === null ? null : (eventStart.get(eventKey) ?? null),
          orderId: id,
          ticketContext: null,
          admissionBarcodeHmac: null,
          admitted: false,
          parentKey: null,
          observedAt: observedAt(order),
          ssoSubject: idText(order.sso_user_id)
        },
        ticketpayPerson(order)
      )
    );
    buyers.set(id, buyer);
  }

  // ── holders ───────────────────────────────────────────────────────────────
  const ticketsPerOrder = new Map<string, number>();
  const holderByTicket = new Map<string, Observation>();
  const ticketByBarcode = new Map<string, string>();
  const ticketByExternal = new Map<string, string>();
  const tpTickets = new Map<string, SourceRecord>();
  const barcodeOf = (ticket: SourceRecord): string | null =>
    pseudonyms.optional(
      "ticket-barcode",
      field(ticket, "barcode_value", "qrcode_value", "ticketnumber", "barcode")
    );
  const tpAdmission = (ticket: SourceRecord): boolean =>
    isAdmissionTicket(
      idText(field(ticket, "source_item_id", "product_id", "article_id")),
      [ticket.ticket_name, ticket.ticket_type, ticket.type, ticket.source_item_type],
      options.admission,
      pseudonyms
    );
  const getAdmission = (ticket: SourceRecord): boolean =>
    isAdmissionTicket(
      idText(ticket.ticketTypeId),
      [ticket.ticketTypeAlias, ticket.ticketTypeName, ticket.ticketTypeKey],
      options.admission,
      null
    );
  for (const ticket of input.tickets) {
    const id = idText(ticket.id);
    if (id === null || tpTickets.has(id)) continue;
    tpTickets.set(id, ticket);
    const orderId = idText(field(ticket, "shop_order_id", "order_id"));
    if (orderId !== null) ticketsPerOrder.set(orderId, (ticketsPerOrder.get(orderId) ?? 0) + 1);
    const barcode = barcodeOf(ticket);
    if (barcode !== null) ticketByBarcode.set(barcode, id);
    ticketByExternal.set(pseudonyms.hmac("ticket-external-id", id), id);
    const order = orderId === null ? undefined : orders.get(orderId);
    const decision = isPersonalizedHolder(ticket, order, options);
    if (decision.inherited) inheritedHolders += 1;
    if (!decision.personalized) {
      nonPersonalizedTickets += 1;
      continue;
    }
    const eventId =
      idText(ticket.event_id) ?? (order === undefined ? null : idText(order.event_id));
    const eventKey = eventId === null ? null : `ticketpay:${eventId}`;
    const buyer = orderId === null ? undefined : buyers.get(orderId);
    const holder = create(
      {
        role: "holder",
        sourceId: id,
        eventKey,
        eventStartDate: eventKey === null ? null : (eventStart.get(eventKey) ?? null),
        orderId,
        ticketContext: `ticketpay:${id}`,
        chain: { tpTicketId: id, getTicketId: null, bridgeBarcodeHmac: null },
        // G5 counts admission tickets only (camping, parking, … never block).
        admissionBarcodeHmac: tpAdmission(ticket) ? barcode : null,
        admitted: ticket.checked_in === true,
        parentKey: buyer?.key ?? null,
        observedAt: observedAt(ticket)
      },
      ticketpayPerson(ticket)
    );
    holder.flags.add("personalized");
    // Holder e-mail suppression (§2.9): the group buyer's mail must not pull members together.
    if (
      buyer !== undefined &&
      holder.email !== null &&
      buyer.email !== null &&
      holder.email.canonical === buyer.email.canonical &&
      !sameName(holder, buyer)
    )
      holder.flags.add("email_is_buyers");
    holderByTicket.set(id, add(holder));
  }

  // ── GET tickets ───────────────────────────────────────────────────────────
  const getTicketContext = new Map<
    string,
    {
      readonly tpTicketId: string | null;
      readonly holder: Observation | null;
      readonly barcode: string | null;
      readonly admission: boolean;
      readonly bridgeBarcode: string | null;
      readonly projectId: string;
    }
  >();
  for (const { projectId, ticket } of input.getTickets ?? []) {
    const id = idText(ticket.id);
    if (id === null || getTicketContext.has(id)) continue;
    const barcode = pseudonyms.optional("ticket-barcode", field(ticket, "barcode"));
    const external = pseudonyms.optional("ticket-external-id", field(ticket, "externalId"));
    const byBarcode = barcode === null ? undefined : ticketByBarcode.get(barcode);
    const tpTicketId =
      byBarcode ?? (external === null ? undefined : ticketByExternal.get(external)) ?? null;
    const bridgeBarcode = byBarcode === undefined ? null : barcode;
    const sourceName = typeof ticket.sourceName === "string" ? ticket.sourceName : "";
    const isCopy = /^TicketpayNewApi_/.test(sourceName);
    if (isCopy) {
      ticketpayCopies += 1;
      if (tpTicketId !== null) {
        ticketpayCopiesBridged += 1;
        // R1: a copy never becomes an observation; it is only compared for drift.
        const holder = holderByTicket.get(tpTicketId);
        if (holder !== undefined) {
          const copy = create(
            {
              role: "get_holder",
              sourceId: id,
              eventKey: holder.eventKey,
              eventStartDate: holder.eventStartDate,
              orderId: null,
              ticketContext: null,
              admissionBarcodeHmac: null,
              admitted: false,
              parentKey: null,
              observedAt: observedAt(ticket)
            },
            getPerson(ticket)
          );
          const nameDrift = copy.name !== null && holder.name !== null && !sameName(copy, holder);
          const mailDrift =
            copy.email !== null &&
            holder.email !== null &&
            copy.email.canonical !== holder.email.canonical;
          if (nameDrift || mailDrift) holder.flags.add("get_drift");
        }
      }
      getTicketContext.set(id, {
        tpTicketId,
        holder: tpTicketId === null ? null : (holderByTicket.get(tpTicketId) ?? null),
        barcode,
        admission: getAdmission(ticket),
        bridgeBarcode,
        projectId
      });
      continue;
    }
    const eventKey =
      tpTicketId === null ? `get:${projectId}` : eventOfTicket(tpTickets, tpTicketId, orders);
    const person = getPerson(ticket);
    let holder: Observation | null = null;
    if (hasPerson(person, options.email)) {
      holder = add(
        create(
          {
            role: "get_holder",
            sourceId: id,
            eventKey,
            eventStartDate: eventKey === null ? null : (eventStart.get(eventKey) ?? null),
            orderId: null,
            ticketContext: tpTicketId === null ? `get:${id}` : `ticketpay:${tpTicketId}`,
            chain: { tpTicketId, getTicketId: id, bridgeBarcodeHmac: bridgeBarcode },
            admissionBarcodeHmac:
              tpTicketId === null
                ? getAdmission(ticket)
                  ? barcode
                  : null
                : tpAdmission(tpTickets.get(tpTicketId) ?? {})
                  ? barcode
                  : null,
            admitted: false,
            parentKey: null,
            observedAt: observedAt(ticket)
          },
          person
        )
      );
    } else getTicketsWithoutPerson += 1;
    getTicketContext.set(id, {
      tpTicketId,
      holder: holder ?? (tpTicketId === null ? null : (holderByTicket.get(tpTicketId) ?? null)),
      barcode,
      admission: getAdmission(ticket),
      bridgeBarcode,
      projectId
    });
  }

  // ── chip users ────────────────────────────────────────────────────────────
  for (const { projectId, assignment } of input.tagAssignments ?? []) {
    const id = idText(assignment.id);
    if (id === null) continue;
    const person = getPerson(assignment);
    const getTicketId = idText(assignment.ticketId);
    const context = getTicketId === null ? undefined : getTicketContext.get(getTicketId);
    const external = pseudonyms.optional(
      "ticket-external-id",
      field(assignment, "externalTicketId")
    );
    const tpTicketId =
      context?.tpTicketId ?? (external === null ? null : (ticketByExternal.get(external) ?? null));
    const tpTicket = tpTicketId === null ? undefined : tpTickets.get(tpTicketId);
    const tpOrderId =
      tpTicket === undefined ? null : idText(field(tpTicket, "shop_order_id", "order_id"));
    const holder =
      context?.holder ?? (tpTicketId === null ? null : (holderByTicket.get(tpTicketId) ?? null));
    const parent = holder ?? (tpOrderId === null ? null : (buyers.get(tpOrderId) ?? null));
    // G5: only an admission ticket's barcode counts (§4.3).
    const barcode =
      tpTicket !== undefined
        ? tpAdmission(tpTicket)
          ? barcodeOf(tpTicket)
          : null
        : context?.admission === true
          ? context.barcode
          : null;
    const ok = assignment.status === "Ok";
    // A chipped ticket counts as admitted for its holder (G5).
    if (ok && holder !== null) holder.admitted = true;
    if (!hasPerson(person, options.email)) {
      tagAssignmentsWithoutPerson += 1;
      continue;
    }
    const eventKey =
      tpTicketId !== null
        ? eventOfTicket(tpTickets, tpTicketId, orders)
        : `get:${context?.projectId ?? projectId}`;
    const chip = create(
      {
        role: "chip_user",
        sourceId: id,
        eventKey,
        eventStartDate: eventKey === null ? null : (eventStart.get(eventKey) ?? null),
        orderId: null,
        ticketContext:
          tpTicketId !== null
            ? `ticketpay:${tpTicketId}`
            : getTicketId === null
              ? null
              : `get:${getTicketId}`,
        chain: {
          tpTicketId,
          getTicketId,
          bridgeBarcodeHmac: context?.bridgeBarcode ?? null
        },
        admissionBarcodeHmac: barcode,
        admitted: ok,
        parentKey: parent?.key ?? null,
        observedAt: observedAt(assignment)
      },
      person
    );
    if (parent !== null && chip.name !== null && parent.name !== null) {
      chipNameComparisons += 1;
      if (sameName(chip, parent)) chipNameAgreement += 1;
      else chip.flags.add("chip_transfer_suspect");
    }
    add(chip);
  }

  // ── SSO accounts ──────────────────────────────────────────────────────────
  const logins = new Map<string, SsoLogin>();
  for (const login of input.ssoLogins ?? []) {
    const subject = idText(login.subject);
    if (subject === null) continue;
    const previous = logins.get(subject);
    if (previous === undefined || previous.observedAt < login.observedAt)
      logins.set(subject, login);
  }
  const subjects = new Set<string>(logins.keys());
  for (const buyer of buyers.values())
    if (buyer.ssoSubject !== null) subjects.add(buyer.ssoSubject);
  for (const subject of [...subjects].sort()) {
    const login = logins.get(subject);
    const firstOrder = [...buyers.values()]
      .filter((buyer) => buyer.ssoSubject === subject)
      .map((buyer) => buyer.observedAt)
      .sort()[0];
    add(
      create(
        {
          role: "sso_account",
          sourceId: subject,
          eventKey: null,
          eventStartDate: null,
          orderId: null,
          ticketContext: null,
          admissionBarcodeHmac: null,
          admitted: false,
          parentKey: null,
          observedAt: login?.observedAt ?? firstOrder ?? `${options.importDate}T00:00:00.000Z`,
          ssoSubject: subject,
          emailVerified: login?.emailVerified === true
        },
        login === undefined
          ? null
          : {
              given: login.givenName ?? null,
              family: login.familyName ?? null,
              // §6.2: an unverified e-mail is never used.
              email: login.emailVerified === true ? (login.email ?? null) : null,
              birthday: login.birthdate ?? null,
              phone: null,
              street: null,
              zip: null,
              country: null,
              company: null
            }
      )
    );
  }

  const sentinelDobs = detectDobSentinels(observations, options);
  for (const observation of observations) observation.keys = buildKeys(observation, hash);
  observations.sort((left, right) => (left.key < right.key ? -1 : left.key > right.key ? 1 : 0));
  return {
    observations,
    byKey,
    stats: {
      inheritedHolders,
      nonPersonalizedTickets,
      ticketpayCopies,
      ticketpayCopiesBridged,
      getTicketsWithoutPerson,
      tagAssignmentsWithoutPerson,
      chipNameAgreement,
      chipNameComparisons,
      dobAgeChecks,
      dobAgeMismatches,
      zipCityChecks,
      sentinelDobs,
      ticketsPerOrder
    }
  };
};

const eventOfTicket = (
  tickets: ReadonlyMap<string, SourceRecord>,
  ticketId: string,
  orders: ReadonlyMap<string, SourceRecord>
): string | null => {
  const ticket = tickets.get(ticketId);
  if (ticket === undefined) return null;
  const orderId = idText(field(ticket, "shop_order_id", "order_id"));
  const order = orderId === null ? undefined : orders.get(orderId);
  const eventId = idText(ticket.event_id) ?? (order === undefined ? null : idText(order.event_id));
  return eventId === null ? null : `ticketpay:${eventId}`;
};

const hasPerson = (person: PersonFields, emailOptions: EmailOptions | undefined): boolean =>
  normName(person.given, person.family).name !== null ||
  normEmail(person.email, emailOptions).email !== null;

/** `(givenPrimary, familyStrict)` equality; `false` if either side has no name. */
export const sameName = (left: Observation, right: Observation): boolean =>
  left.name !== null &&
  right.name !== null &&
  left.name.givenPrimary === right.name.givenPrimary &&
  left.name.familyStrict === right.name.familyStrict;

/**
 * §2.9 inherited-holder guard. A ticket is a holder observation only if it is
 * personalized; a ticket whose person fields are the buyer's copy is reported
 * as inherited.
 */
export const isPersonalizedHolder = (
  ticket: SourceRecord,
  order: SourceRecord | undefined,
  options: Pick<ExtractionOptions, "personalizedStatuses" | "email">
): { readonly personalized: boolean; readonly inherited: boolean } => {
  const status = typeof ticket.personalize_status === "string" ? ticket.personalize_status : "";
  const personalized =
    ticket.personalize === true &&
    (options.personalizedStatuses.has("*") ||
      options.personalizedStatuses.has(status.trim().toLowerCase()));
  if (order === undefined) return { personalized, inherited: false };
  const ticketPerson = ticketpayPerson(ticket);
  const orderPerson = ticketpayPerson(order);
  const ticketMail = normEmail(ticketPerson.email, options.email).email?.exact ?? null;
  const orderMail = normEmail(orderPerson.email, options.email).email?.exact ?? null;
  const ticketName = normName(ticketPerson.given, ticketPerson.family).name;
  const orderName = normName(orderPerson.given, orderPerson.family).name;
  const ticketCountry = normCountry(ticketPerson.country, ticketPerson.zip);
  const orderCountry = normCountry(orderPerson.country, orderPerson.zip);
  const inherited =
    ticketMail !== null &&
    ticketMail === orderMail &&
    ticketName !== null &&
    orderName !== null &&
    ticketName.givenStrict === orderName.givenStrict &&
    ticketName.familyStrict === orderName.familyStrict &&
    (normDob(ticketPerson.birthday).dob ?? "") === (normDob(orderPerson.birthday).dob ?? "") &&
    normZip(ticketPerson.zip, ticketCountry) === normZip(orderPerson.zip, orderCountry);
  return {
    personalized: personalized && !(inherited && ticket.personalize !== true),
    inherited
  };
};

/**
 * Per-event data-driven DOB sentinel (§2.5.6): a DOB carried by at least 1 %
 * of an event's observations and at least 20 of them is a placeholder.
 * Returns the number of observations whose DOB was removed.
 */
export const detectDobSentinels = (
  observations: readonly Observation[],
  options: Pick<ExtractionOptions, "sentinelShare" | "sentinelMinCount">
): number => {
  const share = options.sentinelShare ?? 0.01;
  const minimum = options.sentinelMinCount ?? 20;
  const perEvent = new Map<string, { total: number; dobs: Map<string, number> }>();
  for (const observation of observations) {
    if (observation.eventKey === null) continue;
    const entry = perEvent.get(observation.eventKey) ?? { total: 0, dobs: new Map() };
    entry.total += 1;
    if (observation.dob !== null)
      entry.dobs.set(observation.dob, (entry.dobs.get(observation.dob) ?? 0) + 1);
    perEvent.set(observation.eventKey, entry);
  }
  const sentinels = new Map<string, Set<string>>();
  for (const [event, entry] of perEvent) {
    for (const [dob, count] of entry.dobs) {
      if (count >= minimum && count >= entry.total * share) {
        const set = sentinels.get(event) ?? new Set();
        set.add(dob);
        sentinels.set(event, set);
      }
    }
  }
  let removed = 0;
  for (const observation of observations) {
    if (observation.eventKey === null || observation.dob === null) continue;
    if (sentinels.get(observation.eventKey)?.has(observation.dob) === true) {
      observation.dob = null;
      observation.flags.add("dob_sentinel");
      removed += 1;
    }
  }
  return removed;
};
