import { describe, expect, it } from "vitest";

import { checkGuards, UnionFind } from "./cluster.js";
import { emptyPriorState } from "./engine.js";
import {
  buyerOf,
  clusterOf,
  observationsOf,
  order,
  person,
  priorFrom,
  run,
  shuffle,
  ticket
} from "./fixtures.test-helpers.js";
import { mapCustomers } from "./mapping.js";
import { computeMetrics, formatMetrics } from "./metrics.js";
import type { Observation } from "./model.js";
import { calibrateRules } from "./review.js";

const anna = person("Anna", "Schmidt", "anna@x.de");

describe("§2.9 holders and §3 context rules", () => {
  it("T7: non-personalized tickets with copied buyer data create no holder", () => {
    const result = run({
      orders: [order(1, 2025, anna)],
      tickets: [1, 2, 3, 4].map((id) => ticket(100 + id, 1, 2025, null, anna))
    });
    expect(observationsOf(result, "buyer")).toHaveLength(1);
    expect(observationsOf(result, "holder")).toHaveLength(0);
    expect(result.clusters.clusters).toEqual([[buyerOf(result, 1).key]]);
    expect(computeMetrics(result).holders.nonPersonalizedTickets).toBe(4);
  });

  it("T8: a group buyer's mail on personalized tickets is suppressed; four customers", () => {
    const result = run({
      orders: [order(1, 2025, person("Tom", "Maier", "tom@x.de"))],
      tickets: [
        ticket(11, 1, 2025, person("Lisa", "Maier", "tom@x.de")),
        ticket(12, 1, 2025, person("Jan", "Maier", "tom@x.de")),
        ticket(13, 1, 2025, person("Ben", "Kurz", "tom@x.de"))
      ]
    });
    const holders = observationsOf(result, "holder");
    expect(holders).toHaveLength(3);
    for (const holder of holders) {
      expect(holder.flags.has("email_is_buyers")).toBe(true);
      expect([...holder.keys.keys()].filter((domain) => domain.includes("email"))).toEqual([]);
    }
    expect(result.clusters.clusters).toHaveLength(4);
    expect(result.mapping.assignments.every((assignment) => assignment.isNew)).toBe(true);
  });

  it("R2: a ticket personalized to the buyer joins the buyer (self-purchase)", () => {
    const result = run({
      orders: [order(1, 2025, anna)],
      tickets: [ticket(11, 1, 2025, anna)]
    });
    const [holder] = observationsOf(result, "holder");
    expect(result.edges).toEqual([
      expect.objectContaining({ rule: "R2_SAME_ORDER_SELF", decision: "auto_link" })
    ]);
    expect(clusterOf(result, holder as Observation)).toContain(buyerOf(result, 1).key);
  });

  it("T13: a chip user with the holder's name on the same ticket joins it (R7), DOB missing on GET", () => {
    const julia = person("Julia", "Roth", "julia@x.de", { birthday: "1998-04-04" });
    const result = run({
      orders: [order(1, 2025, person("Tom", "Maier", "tom@x.de"))],
      tickets: [ticket(11, 1, 2025, julia)],
      getTickets: [
        {
          projectId: "p1",
          ticket: {
            id: "00000000-0000-4000-8000-000000000011",
            barcode: "BC-11",
            externalId: "11",
            sourceName: "TicketpayNewApi_118605",
            givenName: "Julia",
            familyName: "Roth"
          }
        }
      ],
      tagAssignments: [
        {
          projectId: "p1",
          assignment: {
            id: "00000000-0000-4000-8000-0000000000a1",
            ticketId: "00000000-0000-4000-8000-000000000011",
            type: "TicketScan",
            status: "Ok",
            givenName: "julia",
            familyName: "ROTH"
          }
        }
      ]
    });
    const [chip] = observationsOf(result, "chip_user");
    const [holder] = observationsOf(result, "holder");
    expect(chip?.parentKey).toBe(holder?.key);
    expect(result.edges).toContainEqual(
      expect.objectContaining({ rule: "R7_CHIP_SAME_TICKET", decision: "auto_link" })
    );
    expect(clusterOf(result, chip as Observation)).toContain(holder?.key);
    expect(holder?.admitted).toBe(true);
    expect(chip?.chain.bridgeBarcodeHmac).toMatch(/^[a-f0-9]{64}$/);
  });

  it("T14: a chip user with another name stays alone and is flagged", () => {
    const result = run({
      orders: [order(1, 2025, person("Tom", "Maier", "tom@x.de"))],
      tickets: [ticket(11, 1, 2025, person("Julia", "Roth", "julia@x.de"))],
      tagAssignments: [
        {
          projectId: "p1",
          assignment: {
            id: "00000000-0000-4000-8000-0000000000a2",
            externalTicketId: "11",
            type: "TicketScan",
            status: "Ok",
            givenName: "Max",
            familyName: "Beck"
          }
        }
      ]
    });
    const [chip] = observationsOf(result, "chip_user");
    expect(chip?.flags.has("chip_transfer_suspect")).toBe(true);
    expect(result.edges.some((edge) => edge.rule === "R7_CHIP_SAME_TICKET")).toBe(false);
    expect(clusterOf(result, chip as Observation)).toEqual([chip?.key]);
  });

  it("T15: a TicketPAY copy in GET is no observation; a different name marks drift only", () => {
    const base = {
      orders: [order(1, 2025, anna)],
      tickets: [ticket(11, 1, 2025, person("Julia", "Roth", "julia@x.de"))]
    };
    const withCopy = run({
      ...base,
      getTickets: [
        {
          projectId: "p1",
          ticket: {
            id: "00000000-0000-4000-8000-000000000011",
            barcode: "BC-11",
            externalId: "11",
            sourceName: "TicketpayNewApi_118605",
            givenName: "Juliane",
            familyName: "Roth"
          }
        }
      ]
    });
    const without = run(base);
    expect(observationsOf(withCopy, "get_holder")).toHaveLength(0);
    expect(observationsOf(withCopy, "holder")[0]?.flags.has("get_drift")).toBe(true);
    expect(withCopy.clusters.clusters).toEqual(without.clusters.clusters);
    expect(computeMetrics(withCopy).plausibility.ticketpayCopiesBridgedShare).toBe(1);
  });

  it("creates a box-office GET holder, but never from a TicketPAY copy", () => {
    const result = run({
      getTickets: [
        {
          projectId: "p1",
          ticket: {
            id: "00000000-0000-4000-8000-0000000000b1",
            barcode: "BOX-1",
            sourceName: "Tageskasse",
            givenName: "Eva",
            familyName: "Lang",
            email: "eva@x.de"
          }
        }
      ]
    });
    expect(observationsOf(result, "get_holder")).toHaveLength(1);
    expect(observationsOf(result, "get_holder")[0]?.eventKey).toBe("get:p1");
  });
});

describe("§3 cross-event rules", () => {
  it("R4: e-mail, given name and DOB join across events despite a new family name", () => {
    const result = run({
      orders: [
        order(1, 2023, person("Anna", "Schmidt", "anna@x.de", { birthday: "03.03.1995" })),
        order(2, 2025, person("Anna", "Weber", "anna@x.de", { birthday: "1995-03-03" }))
      ]
    });
    expect(result.edges).toContainEqual(
      expect.objectContaining({ rule: "R4_EMAIL_GIVEN_DOB", decision: "auto_link" })
    );
    expect(result.clusters.clusters).toHaveLength(1);
  });

  it("R3: e-mail and full name join single observations without a DOB", () => {
    const result = run({
      orders: [order(1, 2023, anna), order(2, 2025, anna)]
    });
    expect(result.edges).toEqual([
      expect.objectContaining({ rule: "R3_EMAIL_FULLNAME", decision: "auto_link" })
    ]);
    expect(result.clusters.clusters).toHaveLength(1);
  });

  it("R3 becomes review when the mail is shared and R14 never links a family mail", () => {
    const result = run({
      orders: [
        order(1, 2023, person("Anna", "Schmidt", "family@x.de")),
        order(2, 2024, person("Anna", "Schmidt", "family@x.de")),
        order(3, 2025, person("Paul", "Schmidt", "family@x.de"))
      ]
    });
    expect(result.edges.filter((edge) => edge.rule === "R3_EMAIL_FULLNAME")).toEqual([
      expect.objectContaining({ decision: "review", nearMiss: true })
    ]);
    expect(result.clusters.clusters).toHaveLength(3);
    expect(computeMetrics(result).keys.sharedEmailPairsR14).toBe(2);
  });

  it("T9: twins with the same mail, DOB, zip and family name stay two customers (G2)", () => {
    const twin = (given: string) =>
      person(given, "Berg", "berg@x.de", { birthday: "2001-02-03", zip: "91074", country: "DE" });
    const result = run({ orders: [order(1, 2025, twin("Lena")), order(2, 2025, twin("Lara"))] });
    const [lena, lara] = [buyerOf(result, 1), buyerOf(result, 2)];
    expect(lena.keys.get("person-email-given-dob:v1")).not.toBe(
      lara.keys.get("person-email-given-dob:v1")
    );
    expect(result.clusters.clusters).toHaveLength(2);
    const unionFind = new UnionFind([lena, lara]);
    expect(
      checkGuards(
        unionFind.summaries.get(lena.key) as never,
        unionFind.summaries.get(lara.key) as never,
        "MANUAL",
        new Map()
      )
    ).toContain("given_conflict");
  });

  it("T10: a mail change is bridged by name, DOB and the same mobile (R5)", () => {
    const kevin = (mail: string) =>
      person("Kevin", "Wolf", mail, { birthday: "1995-06-15", phone: "0171 7654321" });
    const result = run({
      orders: [order(1, 2023, kevin("k.wolf@web.de")), order(2, 2025, kevin("kw95@gmail.com"))]
    });
    expect(result.edges).toContainEqual(
      expect.objectContaining({ rule: "R5_NAME_DOB_MOBILE", decision: "auto_link" })
    );
    expect(result.clusters.clusters).toHaveLength(1);
  });

  it("T11: name, DOB and zip only is an R6 review (shadow auto) until promoted", () => {
    const kevin = (mail: string) =>
      person("Kevin", "Wolf", mail, { birthday: "1995-06-15", zip: "91074", country: "DE" });
    const input = {
      orders: [order(1, 2023, kevin("k.wolf@web.de")), order(2, 2025, kevin("kw95@gmail.com"))]
    };
    const result = run(input);
    expect(result.edges).toEqual([
      expect.objectContaining({ rule: "R6_NAME_DOB_ZIP", decision: "review", shadowAuto: true })
    ]);
    expect(result.clusters.clusters).toHaveLength(2);
    expect(computeMetrics(result).r6ShadowAuto).toBe(1);
    expect(run(input, emptyPriorState(), { r6Auto: true }).clusters.clusters).toHaveLength(1);
  });

  it("T12: name and DOB alone is a low-priority R11 review only if it hits at most two clusters", () => {
    const lukas = (id: number, mail: string, zip: string) =>
      order(
        id,
        2023 + (id % 3),
        person("Lukas", "Müller", mail, { birthday: "1999-03-02", zip, country: "DE" })
      );
    const two = run({ orders: [lukas(1, "l1@x.de", "91074"), lukas(2, "l2@x.de", "10115")] });
    expect(two.edges).toEqual([
      expect.objectContaining({ rule: "R11_NAME_DOB", decision: "review", reviewPriority: 90 })
    ]);
    expect(two.clusters.clusters).toHaveLength(2);
    const three = run({
      orders: [
        lukas(1, "l1@x.de", "91074"),
        lukas(2, "l2@x.de", "10115"),
        lukas(3, "l3@x.de", "80331")
      ]
    });
    expect(three.edges.filter((edge) => edge.rule === "R11_NAME_DOB")).toHaveLength(0);
  });
});

describe("§4 guards", () => {
  it("T16: an e-mail + name hit without DOB never joins two histories (G8)", () => {
    const result = run({
      orders: [order(1, 2023, anna), order(2, 2025, anna)],
      tickets: [ticket(11, 1, 2023, anna), ticket(21, 2, 2025, anna)]
    });
    expect(result.clusters.clusters).toHaveLength(2);
    const blocked = result.edges.filter((edge) => edge.decision === "guard_blocked");
    expect(blocked.length).toBeGreaterThan(0);
    expect(
      blocked.every((edge) => edge.guardReason === "bridge" && edge.reviewStatus === "pending")
    ).toBe(true);
    expect(computeMetrics(result).guardHits["G8 bridge"]).toBeGreaterThan(0);
  });

  it("T17: two chipped admission tickets of one event never share a person (G5)", () => {
    const self = person("Nina", "Kraus", "nina@x.de");
    const result = run({
      orders: [order(1, 2025, self)],
      tickets: [
        ticket(11, 1, 2025, self, { checked_in: true }),
        ticket(12, 1, 2025, self, { checked_in: true })
      ]
    });
    expect(result.edges).toContainEqual(
      expect.objectContaining({ decision: "guard_blocked", guardReason: "event_concurrency" })
    );
    expect(computeMetrics(result).conflicts.total).toBe(0);
    expect(result.clusters.clusters).toHaveLength(2);
  });

  it("T18: two SSO ids never merge and a cannot-link between the anchors is written (G3)", () => {
    const result = run({
      orders: [
        order(1, 2023, anna, { sso_user_id: "sub-x" }),
        order(2, 2025, anna, { sso_user_id: "sub-y" })
      ]
    });
    expect(result.edges).toContainEqual(
      expect.objectContaining({
        rule: "R3_EMAIL_FULLNAME",
        decision: "guard_blocked",
        guardReason: "sso_conflict"
      })
    );
    expect(result.newCannotLinks).toEqual([expect.objectContaining({ reason: "sso_conflict" })]);
    const accounts = observationsOf(result, "sso_account")
      .map((account) => account.key)
      .sort();
    expect([result.newCannotLinks[0]?.a, result.newCannotLinks[0]?.b]).toEqual(accounts);
    expect(result.mapping.log.some((entry) => entry.kind === "sso_split")).toBe(true);
    expect(computeMetrics(result).conflicts.multiSso).toBe(0);
  });

  it("T19: a rejected pair is never joined, not even through a third observation (G4)", () => {
    const same = person("Mia", "Hahn", "mia@x.de", { birthday: "2000-05-05" });
    const input = { orders: [order(1, 2023, same), order(2, 2024, same), order(3, 2025, same)] };
    const first = run(input);
    const [a, b] = [buyerOf(first, 1).key, buyerOf(first, 2).key].sort() as [string, string];
    const prior = {
      ...emptyPriorState(),
      cannotLinks: [{ a, b, reason: "review_rejected" as const, evidenceReference: "review:1" }]
    };
    const rebuilt = run(input, prior);
    expect(rebuilt.clusters.clusterOf.get(a)).not.toBe(rebuilt.clusters.clusterOf.get(b));
    expect(rebuilt.edges.some((edge) => edge.guardReason === "cannot_link")).toBe(true);
  });

  it("G6: a cluster never grows beyond the size caps", () => {
    const orders = Array.from({ length: 8 }, (_, index) =>
      order(
        index + 1,
        2023,
        person("Ole", "Frey", `ole${index}@x.de`, { birthday: "1990-10-10", phone: "0171 5550001" })
      )
    );
    const result = run({ orders });
    const mobiles = result.extraction.observations.filter(
      (observation) => observation.phone !== null
    );
    expect(mobiles).toHaveLength(8);
    // Eight addresses of one person: the cluster stops at six e-mail keys.
    expect(Math.max(...result.clusters.clusters.map((members) => members.length))).toBe(6);
    expect(result.clusters.guardHits.get("size_cap")).toBeGreaterThan(0);
    expect(result.edges.filter((edge) => edge.guardReason === "size_cap").length).toBeGreaterThan(
      0
    );
  });

  it("T24: an organization buyer with a role mail stays a singleton organization", () => {
    const result = run({
      orders: [
        order(
          1,
          2025,
          person("Petra", "Vogel", "info@stadtwerke.de", { company_name: "Stadtwerke" })
        ),
        order(
          2,
          2025,
          person("Petra", "Vogel", "info@stadtwerke.de", { company_name: "Stadtwerke" })
        )
      ]
    });
    const buyer = buyerOf(result, 1);
    expect(buyer.flags.has("organization")).toBe(true);
    expect(buyer.flags.has("email_role")).toBe(true);
    expect([...buyer.keys.keys()].some((domain) => domain.includes("email"))).toBe(false);
    expect(clusterOf(result, buyer)).toEqual([buyer.key]);
    expect(
      result.mapping.assignments[result.clusters.clusterOf.get(buyer.key) as number]?.kind
    ).toBe("organization");
  });

  it("T25: a DOB carried by 3 % of an event's holders is a sentinel and yields no DOB keys", () => {
    const orders = Array.from({ length: 1_000 }, (_, index) => {
      const day = String((index % 28) + 1).padStart(2, "0");
      const month = String(((index >> 5) % 12) + 1).padStart(2, "0");
      const year = 1960 + (index % 40);
      const birthday = index < 30 ? "1996-03-03" : `${year}-${month}-${day}`;
      return order(
        index + 1,
        2024,
        person(
          `Vorname${String.fromCharCode(97 + (index % 26))}`,
          `Nachname${index}`,
          `p${index}@x.de`,
          { birthday }
        )
      );
    });
    const result = run({ orders });
    const sentinel = result.extraction.observations.filter((observation) =>
      observation.flags.has("dob_sentinel")
    );
    expect(sentinel).toHaveLength(30);
    for (const observation of sentinel) {
      expect(observation.dob).toBeNull();
      expect(observation.keys.has("g-dob:v1")).toBe(false);
      expect(observation.keys.has("person-email-given-dob:v1")).toBe(false);
    }
    expect(computeMetrics(result).plausibility.sentinelDobsRemoved).toBe(30);
  });
});

describe("§4.2 determinism, §5.7 mapping and §6 SSO", () => {
  const population = () => ({
    orders: [
      order(1, 2023, person("Anna", "Schmidt", "anna@x.de", { birthday: "1995-03-03" })),
      order(2, 2025, person("Anna", "Weber", "anna@x.de", { birthday: "1995-03-03" })),
      order(
        3,
        2023,
        person("Kevin", "Wolf", "k.wolf@web.de", { birthday: "1995-06-15", phone: "0171 7654321" })
      ),
      order(
        4,
        2025,
        person("Kevin", "Wolf", "kw95@gmail.com", { birthday: "1995-06-15", phone: "0171 7654321" })
      ),
      order(5, 2024, person("Tom", "Maier", "tom@x.de")),
      order(6, 2025, person("Lena", "Berg", "berg@x.de", { birthday: "2001-02-03" })),
      order(7, 2025, person("Lara", "Berg", "berg@x.de", { birthday: "2001-02-03" }))
    ],
    tickets: [
      ticket(51, 5, 2024, person("Lisa", "Maier", "tom@x.de")),
      ticket(52, 5, 2024, person("Tom", "Maier", "tom@x.de"), { checked_in: true }),
      ticket(11, 1, 2023, person("Anna", "Schmidt", "anna@x.de"))
    ]
  });

  it("T20: shuffled input gives identical clusters and numbers; a second run changes nothing", () => {
    const reference = run(population());
    const shape = (result: typeof reference) =>
      result.clusters.clusters.map((members, index) => ({
        members,
        customerNo: result.mapping.assignments[index]?.customerNo
      }));
    for (let seed = 1; seed <= 10; seed += 1) {
      const input = population();
      const shuffled = run({
        orders: shuffle(input.orders, seed),
        tickets: shuffle(input.tickets, seed * 7)
      });
      expect(shape(shuffled)).toEqual(shape(reference));
      expect(shuffled.edges.map((edge) => [edge.a, edge.b, edge.rule, edge.decision])).toEqual(
        reference.edges.map((edge) => [edge.a, edge.b, edge.rule, edge.decision])
      );
    }
    const second = run(population(), priorFrom(reference));
    expect(second.diff.inserted).toHaveLength(0);
    expect(second.diff.superseded).toHaveLength(0);
    expect(second.mapping.newCustomers).toBe(0);
    expect(second.mapping.merged.size).toBe(0);
    expect(second.mapping.log).toHaveLength(0);
  });

  it("T21: merging customers 17 and 42 keeps 17 and marks 42 as merged", () => {
    const input = {
      orders: [
        order(1, 2023, person("Anna", "Schmidt", "anna@x.de", { birthday: "1995-03-03" })),
        order(2, 2025, person("Anna", "Weber", "anna@x.de", { birthday: "1995-03-03" }))
      ]
    };
    const result = run(input);
    const [first, second] = [buyerOf(result, 1), buyerOf(result, 2)];
    const mapping = mapCustomers(
      result.clusters,
      result.extraction.byKey,
      result.edges,
      [
        { id: "c42", customerNo: 42, status: "active", mergedInto: null, hasSso: false },
        { id: "c17", customerNo: 17, status: "active", mergedInto: null, hasSso: false }
      ],
      new Map([
        [first.key, "c42"],
        [second.key, "c17"]
      ])
    );
    expect(mapping.assignments).toEqual([
      expect.objectContaining({ customer: "c17", customerNo: 17 })
    ]);
    expect([...mapping.merged]).toEqual([["c42", "c17"]]);
    expect(mapping.log).toEqual([
      expect.objectContaining({ kind: "merge", survivingCustomer: "c17", otherCustomer: "c42" })
    ]);
    expect(mapping.log[0]?.causeEdge?.rule).toBe("R4_EMAIL_GIVEN_DOB");
  });

  it("splits a customer: the larger part keeps it, the rest gets a new one", () => {
    const input = {
      orders: [
        order(1, 2023, anna),
        order(2, 2024, anna),
        order(3, 2025, person("Paul", "Kern", "paul@x.de"))
      ]
    };
    const result = run(input);
    const keys = [1, 2, 3].map((id) => buyerOf(result, id).key);
    const mapping = mapCustomers(
      result.clusters,
      result.extraction.byKey,
      result.edges,
      [{ id: "c5", customerNo: 5, status: "active", mergedInto: null, hasSso: false }],
      new Map(keys.map((key) => [key, "c5"]))
    );
    const kept = mapping.assignments.find((assignment) => assignment.customer === "c5");
    expect(kept).toBeDefined();
    expect(mapping.assignments.filter((assignment) => assignment.isNew)).toHaveLength(1);
    expect(mapping.log).toEqual([
      expect.objectContaining({ kind: "split", survivingCustomer: "c5" })
    ]);
  });

  it("T22: an SSO login with a verified mail attaches to exactly one consistent cluster", () => {
    const history = {
      orders: [
        order(1, 2023, person("Anna", "Schmidt", "anna@x.de", { birthday: "1995-03-03" })),
        order(2, 2025, person("Anna", "Schmidt", "anna@x.de", { birthday: "1995-03-03" }))
      ]
    };
    const before = run(history);
    const result = run(
      {
        ...history,
        ssoLogins: [
          {
            subject: "sub-anna",
            email: "Anna@X.de",
            emailVerified: true,
            givenName: "Anna",
            familyName: "Schmidt",
            birthdate: "1995-03-03",
            observedAt: "2026-09-01T10:00:00Z"
          }
        ]
      },
      priorFrom(before)
    );
    const [account] = observationsOf(result, "sso_account");
    const members = clusterOf(result, account as Observation);
    expect(members).toHaveLength(3);
    const index = result.clusters.clusterOf.get((account as Observation).key) as number;
    expect(result.mapping.assignments[index]).toMatchObject({
      verification: "sso_verified",
      isNew: false
    });
    expect(result.mapping.log).toContainEqual(expect.objectContaining({ kind: "sso_attach" }));
    // The buyers carry no SSO key themselves, so their links stay rule_verified (no upgrade).
    expect(buyerOf(result, 1).keys.has("sso-user:v1")).toBe(false);
    expect(computeMetrics(result).sso.attached).toBe(1);
  });

  it("§6.2: an unverified mail, or two candidate clusters, never attach", () => {
    const history = {
      orders: [
        order(1, 2023, person("Anna", "Schmidt", "anna@x.de", { birthday: "1995-03-03" })),
        order(2, 2025, person("Anna", "Schmidt", "anna@x.de", { birthday: "1996-04-04" }))
      ]
    };
    const login = {
      subject: "sub-anna",
      email: "anna@x.de",
      givenName: "Anna",
      familyName: "Schmidt",
      observedAt: "2026-09-01T10:00:00Z"
    };
    const unverified = run({ ...history, ssoLogins: [{ ...login, emailVerified: false }] });
    expect(computeMetrics(unverified).sso.attached).toBe(0);
    const ambiguous = run({ ...history, ssoLogins: [{ ...login, emailVerified: true }] });
    expect(computeMetrics(ambiguous).sso).toMatchObject({ attached: 0, claimRequired: 1 });
  });

  it("R0: orders with the same SSO id join through the account", () => {
    const result = run({
      orders: [
        order(1, 2023, person("Anna", "Schmidt", "a1@x.de"), { sso_user_id: "sub-1" }),
        order(2, 2025, person("Anna", "Schmidt", "a2@x.de"), { sso_user_id: "sub-1" })
      ]
    });
    expect(result.clusters.clusters).toHaveLength(1);
    expect(result.mapping.assignments[0]).toMatchObject({
      verification: "sso_verified",
      hasSso: true
    });
    expect(calibrateRules(result).every((entry) => entry.falseLinks === 0)).toBe(true);
  });
});

describe("§7.3 report", () => {
  it("contains aggregates only, never names, mails or key HMACs", () => {
    const result = run({
      orders: [
        order(
          1,
          2023,
          person("Anna", "Schmidt", "anna@x.de", { birthday: "1995-03-03", phone: "0171 7654321" })
        ),
        order(2, 2025, person("Anna", "Weber", "anna@x.de", { birthday: "1995-03-03" }))
      ],
      tickets: [ticket(11, 1, 2023, person("Julia", "Roth", "julia@x.de"))]
    });
    const report = formatMetrics(computeMetrics(result));
    for (const secret of [
      "anna",
      "Anna",
      "schmidt",
      "julia",
      "x.de",
      "1995",
      "7654321",
      ...result.extraction.observations.flatMap((observation) =>
        [...observation.keys.values()].map((key) => key.slice(0, 16))
      )
    ])
      expect(report).not.toContain(secret);
    expect(report).toContain("Konflikte");
    expect(computeMetrics(result).conflicts.total).toBe(0);
  });
});

describe("review fixes: G5 scope, key stats, manual links, erasure", () => {
  const nina = person("Nina", "Kraus", "nina@x.de", { birthday: "1996-04-04" });

  it("G5 counts admission tickets only: festival and camping ticket of one holder stay one person", () => {
    const result = run({
      orders: [order(1, 2025, nina)],
      tickets: [
        ticket(11, 1, 2025, nina, { checked_in: true, ticket_name: "Festival Ticket" }),
        ticket(12, 1, 2025, nina, { checked_in: true, ticket_name: "Camping Ticket" })
      ]
    });
    expect(result.clusters.clusters).toHaveLength(1);
    expect(result.edges.filter((edge) => edge.decision === "guard_blocked")).toHaveLength(0);
    expect(computeMetrics(result).conflicts.total).toBe(0);
    const camping = observationsOf(result, "holder").find((holder) => holder.sourceId === "12");
    expect(camping?.admissionBarcodeHmac).toBeNull();
  });

  it("G5 product lists: an explicit admission list overrides the product name", () => {
    const input = {
      orders: [order(1, 2025, nina)],
      tickets: [
        ticket(11, 1, 2025, nina, { checked_in: true, source_item_id: 501 }),
        ticket(12, 1, 2025, nina, { checked_in: true, source_item_id: 502 })
      ]
    };
    expect(run(input).clusters.clusters).toHaveLength(2);
    const denied = run(input, emptyPriorState(), {
      admission: { nonAdmissionProductIds: new Set(["502"]) }
    });
    expect(denied.clusters.clusters).toHaveLength(1);
    const allowed = run(input, emptyPriorState(), {
      admission: { admissionProductIds: new Set(["501"]) }
    });
    expect(allowed.clusters.clusters).toHaveLength(1);
  });

  it("G5 compares admissions per canonical event across TicketPAY and GET-only tickets", () => {
    const project = "0b2e0d0e-8f5c-4c62-9b7a-0000000000bb";
    const input = {
      orders: [order(1, 2025, nina)],
      tickets: [ticket(11, 1, 2025, nina, { checked_in: true })],
      getTickets: [
        {
          projectId: project,
          ticket: {
            id: "00000000-0000-4000-8000-0000000000d1",
            barcode: "BOX-OFFICE-1",
            sourceName: "Abendkasse"
          }
        }
      ],
      tagAssignments: [
        {
          projectId: project,
          assignment: {
            id: "00000000-0000-4000-8000-0000000000e1",
            ticketId: "00000000-0000-4000-8000-0000000000d1",
            status: "Ok",
            givenName: "Nina",
            familyName: "Kraus",
            email: "nina@x.de",
            dateOfBirth: "1996-04-04"
          }
        }
      ]
    };
    expect(run(input).clusters.clusters).toHaveLength(1);
    const canonicalEvents = new Map([
      ["ticketpay:2025", "event:ob25"],
      [`get:${project}`, "event:ob25"]
    ]);
    const result = run(input, emptyPriorState(), { canonicalEvents });
    expect(result.clusters.clusters).toHaveLength(2);
    expect(result.edges).toContainEqual(
      expect.objectContaining({ decision: "guard_blocked", guardReason: "event_concurrency" })
    );
  });

  it("§4.1 distinct_family is distinct full names divided by distinct given names", () => {
    const result = run({
      orders: [
        order(1, 2023, person("Anna", "Schmidt", "shared@x.de")),
        order(2, 2024, person("Ben", "Meier", "shared@x.de")),
        order(3, 2025, person("Carla", "Weber", "solo@x.de")),
        order(4, 2025, person("Carla", "Neumann", "solo@x.de"))
      ]
    });
    const stats = [...result.keyStats.values()].filter((stat) => stat.domain === "person-email:v1");
    const shared = stats.find((stat) => stat.distinctGiven === 2);
    expect(shared).toMatchObject({ distinctFamily: 1, shared: true });
    const solo = stats.find((stat) => stat.distinctGiven === 1);
    expect(solo).toMatchObject({ distinctFamily: 2, shared: true });
  });

  it("a manual accept blocked by a guard is not an honored manual decision", () => {
    const input = {
      orders: [
        order(1, 2023, person("Anna", "Schmidt", "anna@x.de", { birthday: "1990-03-05" })),
        order(2, 2025, person("Anna", "Schmidt", "other@x.de", { birthday: "1991-06-07" })),
        order(3, 2024, person("Tom", "Maier", "tom@x.de")),
        order(4, 2025, person("Tom", "Maier", "tom2@x.de"))
      ]
    };
    const first = run(input);
    const pair = (x: string, y: string): [string, string] => (x < y ? [x, y] : [y, x]);
    const [a1, b1] = pair(buyerOf(first, 1).key, buyerOf(first, 2).key);
    const [a2, b2] = pair(buyerOf(first, 3).key, buyerOf(first, 4).key);
    const accepted = (a: string, b: string) => ({
      a,
      b,
      rule: "MANUAL" as const,
      decision: "review" as const,
      guardReason: null,
      reviewStatus: "accepted" as const,
      reviewPriority: 1,
      matchedKeyDomains: [],
      reviewedBy: "reviewer",
      reviewedAt: "2026-09-01T00:00:00.000Z",
      evidenceReference: "ticket:4711"
    });
    const second = run(input, {
      ...emptyPriorState(),
      edges: [accepted(a1, b1), accepted(a2, b2)]
    });
    // G1: two birth dates; the accept is not executed and is not a manual link.
    expect(second.clusters.manualConflicts).toBe(1);
    const honored = [...second.clusters.honoredManual].map((edge) => `${edge.a}|${edge.b}`);
    expect(honored).toEqual([`${a2}|${b2}`]);
  });

  it("erased observations are never observed again and children lose the parent", () => {
    const input = {
      orders: [order(1, 2025, nina)],
      tickets: [ticket(11, 1, 2025, person("Lisa", "Kraus", "lisa@x.de"))]
    };
    const first = run(input);
    const buyer = buyerOf(first, 1);
    const result = run(input, { ...emptyPriorState(), erased: new Set([buyer.key]) });
    expect(observationsOf(result, "buyer")).toHaveLength(0);
    const holders = observationsOf(result, "holder");
    expect(holders).toHaveLength(1);
    expect(holders[0]?.parentKey).toBeNull();
    expect(result.extraction.byKey.has(buyer.key)).toBe(false);
  });
});
