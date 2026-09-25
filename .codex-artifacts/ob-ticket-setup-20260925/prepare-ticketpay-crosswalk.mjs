import fs from "node:fs/promises";
import path from "node:path";
import { SpreadsheetFile, Workbook } from "@oai/artifact-tool";

const root = "C:/Users/ReyDa/Documents/ChatGPT/Openbeatz";
const outputDir = path.join(root, "outputs/01a0cf81-f89f-7ce1-8a49-908cee44b096");
const snapshot = JSON.parse(
  await fs.readFile(
    path.join(root, ".codex-artifacts/ob-ticket-setup-20260925/ticketpay-catalog-snapshot.json"),
    "utf8"
  )
);
const products = snapshot.products.filter((row) => Number(row.eventId) === 125447);
if (products.length !== 330) throw new Error("Expected all 330 OB27 catalogue products");

const map = (row) => {
  const group = (row.group?.nameDe ?? "").toLocaleUpperCase("de-DE");
  const name = (row.nameDe ?? "").toLocaleLowerCase("de-DE");
  if (group === "CAMPING OPTIONEN")
    return name.includes("car camping")
      ? { code: "CAMP-CAR", certainty: "high", note: "Car-Camping explizit im Namen" }
      : { code: "CAMP-PASS", certainty: "high", note: "Camping-Pass/Optionen-Gruppe" };
  if (
    [
      "DAY TICKETS",
      "TWO DAYS TICKET",
      "WEEKEND TICKETS",
      "VIP DAY TICKETS",
      "VIP TWO DAYS TICKET",
      "VIP WEEKEND TICKET"
    ].includes(group)
  )
    return {
      code: "ADM-FEST",
      certainty: "high",
      note: "Ein Ticketstamm; TicketPAY-Produkt-ID und Preisstufe bleiben als Quellreferenz erhalten"
    };
  if (group === "FREE TICKETS")
    return {
      code: "ADM-FEST",
      certainty: "medium",
      note: "Gratis-/Kontingentregel und Nullumsatz vor Import prüfen"
    };
  if (group === "ANWOHNER")
    return {
      code: "ADM-FEST",
      certainty: "review",
      note: "Anwohnerberechtigung, Rabatt und Sichtbarkeit fachlich freigeben"
    };
  if (group === "BREAKFAST CLUB GRÜNER STADL")
    return { code: "HOSP-BREAKFAST", certainty: "high", note: "Gruppe entspricht dem Artikel" };
  if (group === "ZUSATZARTIKEL CAMPING") {
    if (name.includes("beer") || name.includes("bier"))
      return { code: "CAMP-DRINK", certainty: "high", note: "Getränk/Vorbestellung" };
    if (name.includes("dixi") || name.includes("toilet"))
      return { code: "CAMP-TOILET", certainty: "high", note: "Mobile Toilette" };
    if (name.includes("battery") || name.includes("akkukoffer"))
      return {
        code: "CAMP-POWER",
        certainty: "medium",
        note: "Strom-/Akkupaket; Leistung und Leistungszeitraum prüfen"
      };
    return {
      code: "",
      certainty: "review",
      note: "Camping-Zusatzartikel nicht eindeutig klassifiziert"
    };
  }
  if (group === "UPGRADES")
    return { code: "UPG-TICKET", certainty: "high", note: "Ticket-Upgrade" };
  if (group === "PICK UP (FOR CAMPER)")
    return { code: "EASYCAMP-PICKUP", certainty: "high", note: "Abholartikel für Camping" };
  if (group === "DELUXE CAMPING")
    return { code: "DELUXECAMP-TENT", certainty: "high", note: "Unterkunftstyp: Deluxe" };
  if (group === "EASY CAMPING")
    return { code: "EASYCAMP-TENT", certainty: "high", note: "Easy-Camping-Zeltpaket" };
  if (group === "VIP UPGRADE OPTIONEN")
    return {
      code: "VIP-TABLE",
      certainty: "medium",
      note: "Tisch/Stehtisch klar, Leistungszeitraum als Variante prüfen"
    };
  if (group === "ZUSATZARTIKEL FESTIVAL") {
    if (name.includes("riesenrad"))
      return { code: "ADD-RIDES", certainty: "high", note: "Fahrgeschäft-Zusatzleistung" };
    if (name.includes("fallschirm"))
      return { code: "ADD-SKYDIVE", certainty: "high", note: "Tandem-Fallschirmsprung" };
    if (name.includes("hubschrauber"))
      return { code: "ADD-HELI", certainty: "high", note: "Hubschrauberrundflug" };
  }
  if (group === "SCHLIESSFÄCHER FESTIVAL")
    return { code: "LOCKER-INFIELD", certainty: "high", note: "Schließfach am Festivalgelände" };
  if (group === "SCHLIESSFÄCHER CAMPING")
    return { code: "LOCKER-CAMP", certainty: "high", note: "Schließfach am Campingplatz" };
  return {
    code: "",
    certainty: "review",
    note: "Keine belastbare Zuordnung aus Gruppe und Artikelname"
  };
};

const wb = Workbook.create();
const sheet = wb.worksheets.add("OB27 Crosswalk");
sheet.getRange("A1:M1").values = [
  [
    "TicketPAY Produkt-ID",
    "Event-ID",
    "TicketPAY Gruppe",
    "TicketPAY Artikelname",
    "Variante Quelle",
    "Status TicketPAY",
    "Betrag Cent Quelle",
    "USt-Satz Quelle",
    "Odoo Artikel-Referenz",
    "Zuordnungsstatus",
    "Hinweis / Freigabe",
    "Erlösbudgetposition (Vorschlag)",
    "Erlöszuordnung"
  ]
];
const revenuePosition = (row) => {
  const group = (row.group?.nameDe ?? "").toLocaleUpperCase("de-DE");
  if (
    [
      "DAY TICKETS",
      "TWO DAYS TICKET",
      "WEEKEND TICKETS",
      "VIP DAY TICKETS",
      "VIP TWO DAYS TICKET",
      "VIP WEEKEND TICKET"
    ].includes(group)
  )
    return { position: "OB26-26-15-023", status: "Prüfbarer Vorschlag: Ticketerlös" };
  if (group === "FREE TICKETS")
    return { position: "OB26-26-15-024", status: "Prüfen: Gratis-Kontingent/Nullumsatz" };
  return { position: "", status: "Fachlich zuordnen; keine automatische Erlösposition" };
};
sheet.getRange(`A2:M${products.length + 1}`).values = products.map((row) => {
  const result = map(row);
  const revenue = revenuePosition(row);
  return [
    row.id,
    row.eventId,
    row.group?.nameDe ?? null,
    row.nameDe ?? null,
    row.variant?.nameDe ?? null,
    row.status,
    row.amountCents,
    row.vatPercentage,
    result.code || null,
    result.certainty,
    result.note,
    revenue.position || null,
    revenue.status
  ];
});
sheet.showGridLines = false;
sheet.freezePanes.freezeRows(1);
sheet.getRange(`A1:K${products.length + 1}`).format.font = {
  name: "Aptos",
  size: 10,
  color: "#1D2939"
};
for (const [column, width] of [
  ["A", 20],
  ["B", 15],
  ["C", 34],
  ["D", 62],
  ["E", 45],
  ["F", 16],
  ["G", 21],
  ["H", 20],
  ["I", 24],
  ["J", 18],
  ["K", 70],
  ["L", 30],
  ["M", 45]
])
  sheet.getRange(`${column}1:${column}${products.length + 1}`).format.columnWidth = width;
sheet.getRange(`A2:M${products.length + 1}`).format.fill = "#FFFFFF";
sheet.getRange(`A1:M1`).format = {
  fill: "#163A5F",
  font: { name: "Aptos", bold: true, color: "#FFFFFF", size: 10 }
};
sheet.getRange(`G2:G${products.length + 1}`).format.numberFormat = "0";
sheet.getRange(`H2:H${products.length + 1}`).format.numberFormat = "0.00%";

const revenueSummary = products.reduce((acc, row) => {
  const mapped = revenuePosition(row);
  const key = mapped.position || "review";
  acc[key] = (acc[key] ?? 0) + 1;
  return acc;
}, {});
const notes = wb.worksheets.add("Regeln und offene Punkte");
notes.showGridLines = false;
notes.getRange("A1:B15").values = [
  ["Stand", `TicketPAY-Katalogabruf ${snapshot.checkedAt}; 330 OB27-Produkte; Event 125447`],
  [
    "Zweck",
    "Prüfbarer Vorschlag zur Zuordnung TicketPAY-Produkte zu nicht verkaufbaren Odoo-Artikeln"
  ],
  [
    "Preis",
    "TicketPAY-Beträge stehen im Quellformat Cent; sie sind keine Odoo-Verkaufspreisfreigabe"
  ],
  [
    "Steuer",
    "TicketPAY-USt-Prozent bleibt Quelle; deutsche Odoo-Steuerzuordnung ist fachlich/steuerlich zu prüfen"
  ],
  [
    "Preisphasen",
    "Mehrere TicketPAY-IDs können auf einen Odoo-Artikel zeigen; IDs und Preisstufen nie zusammenfassen oder überschreiben"
  ],
  ["Kunden", "Keine Käufer-/Ticketinhaberdaten in dieser Datei; keine Kontakte angelegt"],
  [
    "OB27-Abdeckung",
    "Bus-Shuttle und Parkplatz sind im OB27-Katalogexport nicht als passende Gruppen belegt"
  ],
  [
    "Verkaufsfreigabe",
    "Alle Odoo-Ticketartikel bleiben Verkauf=Nein, Einkauf=Nein, Preis=0 bis Produkt-, Steuer- und Erlösprüfung"
  ],
  [
    "Freie Tickets",
    "Nur separat freigeben, wenn Kontingent, Nullpreis und Auswertungslogik festgelegt sind"
  ],
  ["Anwohner", "Vor Import Rabatt-/Berechtigungs- und Sichtbarkeitsregeln mit Vertrieb abstimmen"],
  [
    "Erlösposition Ticket",
    "Day/Two Days/Weekend/VIP Ticket: Vorschlag OB26-26-15-023; Produkt- und Steuerprüfung vor Verkauf nötig"
  ],
  [
    "Erlösposition Free Ticket",
    "Free Tickets: Vorschlag OB26-26-15-024; Nullumsatz-/Kontingentbehandlung prüfen"
  ],
  [
    "Weitere Erlöse",
    "Camping, Add-ons, Upgrade, Anwohner und Schließfächer bleiben ohne bestätigte Erlösposition in manueller Prüfung"
  ],
  [
    "Vorschlagsumfang",
    `Erlöspositionen: ${revenueSummary["OB26-26-15-023"] ?? 0} Ticketprodukte; ${revenueSummary["OB26-26-15-024"] ?? 0} Free-Ticketprodukte; ${revenueSummary.review ?? 0} fachlich zu prüfen`
  ],
  [
    "Nicht buchen",
    "Dieser Crosswalk erzeugt weder Bestellungen, Rechnungen, Zahlungen noch Buchungen in Odoo"
  ]
];
notes.getRange("A1:A15").format = {
  fill: "#EAF0F6",
  font: { name: "Aptos", bold: true, color: "#163A5F", size: 11 }
};
notes.getRange("B1:B15").format.font = { name: "Aptos", size: 11, color: "#1D2939" };
notes.getRange("A1:A11").format.columnWidth = 23;
notes.getRange("B1:B11").format.columnWidth = 105;
notes.getRange("A1:B15").format.wrapText = true;

await fs.mkdir(outputDir, { recursive: true });
const output = path.join(outputDir, "TicketPAY_OB27_Artikelabgleich.xlsx");
await (await SpreadsheetFile.exportXlsx(wb)).save(output);
const summary = products.reduce((acc, row) => {
  const mapped = map(row);
  acc[mapped.certainty] = (acc[mapped.certainty] ?? 0) + 1;
  return acc;
}, {});
process.stdout.write(
  JSON.stringify({ output, total: products.length, summary, revenueSummary }, null, 2)
);
