# OpenBeatz: gemeinsames Datenmodell (Navision-Stil)

**Stand:** 29. September 2026
**Zweck:** TicketPAY, GET und ein drittes Identitätssystem (angenommen: OpenBeatz-SSO)
in ein konsistentes Konstrukt bringen: **Kunde → bei TicketPAY gekaufte Artikel →
Artikel und Zahlungen bei GET**.

Das Modell folgt der Microsoft-Dynamics-NAV-Logik:

- **Stammdaten** (Debitor, Artikel, Variante, Veranstaltung, Verkaufsstelle) bekommen
  eine eigene Nummer aus einer Nummernserie. Eine externe ID ist nie Primärschlüssel.
- **Belege** (Verkaufskopf/-zeile, Zahlung, Eintrittskarte, Kassenbeleg) bilden die
  Quellvorgänge der Anbieter ab.
- **Posten** (Debitorenposten, Artikelposten, Wertposten, Guthabenposten) sind
  unveränderlich (append-only). Korrekturen erfolgen nur durch Storno-Posten.
- **Integration** (Herkunftssystem, Herkunftsdatensatz, Stammdatenverknüpfung,
  Systembrücke, Importlauf) macht jede Verknüpfung nachvollziehbar.

Die Tabellennummern liegen im Kundenbereich ab 50000. Die Feldnamen folgen den
englischen NAV-Konventionen (`No.`, `Entry No.`, `Document No.`, `Posting Date`).
Die Beschriftungen (Captions) sind deutsch.

## Beziehung zum bestehenden `openbeatz-store`

`packages/openbeatz-store` enthält bereits `ob_customer`, `ob_item`, `ob_event`,
die Verknüpfungsschicht (`ob_source_record`, `ob_source_observation`,
`ob_source_relation`, `ob_*_source_link`) und das universelle Posten-Ledger
`openbeatz_ledger.ob_posting_line`. Dieses Modell baut darauf auf:

| NAV-Tabelle in diesem Modell            | Umsetzung im `openbeatz-store`                                                                 |
| --------------------------------------- | ---------------------------------------------------------------------------------------------- |
| 50001 OB Source Record                  | `openbeatz_link.ob_source_record` (unverändert)                                                |
| 50002 OB Source Link                    | `ob_customer_source_link`, `ob_item_source_link`, `ob_event_source_link`                       |
| 50003 OB Source Bridge                  | **umgesetzt**: `openbeatz_link.ob_source_bridge` (Migration 0005)                              |
| 50004 OB Import Run                     | `openbeatz_sync.ob_import_run`                                                                 |
| 50010 OB Customer                       | `openbeatz.ob_customer`                                                                        |
| 50011 OB Customer Identity              | **neu**: SSO- und E-Mail-HMAC-Identitäten je Debitor                                           |
| 50020 OB Event                          | `openbeatz.ob_event`, Editionsfelder seit Migration 0007                                       |
| 50021–50024 Veranstaltung               | **umgesetzt**: Festival, Ort, Tag, Referenz (Migration 0007)                                   |
| 50030 OB Item                           | `openbeatz.ob_item`, erweitert in Migration 0008                                               |
| 50031–50039, 50041–50046 Artikelkatalog | **umgesetzt** (ohne 50040 Verkaufsstelle): Variante, Referenz, Kategorie usw. (Migration 0008) |
| 50055–50060 Buchungsgruppen             | **umgesetzt**: `openbeatz_ledger`, Status `pruefung` (Migration 0008)                          |
| 50100–50121 Belege                      | **neu**: typisierte Belegtabellen; 50111 Chip-Session umgesetzt (Migration 0009)               |
| 50200–50203 Posten                      | Sichten bzw. Spezialisierungen von `openbeatz_ledger.ob_posting_line`                          |

**Systembrücke (umgesetzt):** `openbeatz_link.validate_source_relation_origin`
verbietet weiterhin jede `ob_source_relation`, die GET und TicketPAY direkt
verbindet. Die einzige kontrollierte Ausnahme ist **50003 OB Source Bridge**
(`openbeatz_link.ob_source_bridge`, Migration `0005_source_bridge.sql`):

- nur `ticketpay:tickets` → `get:tickets`, per Trigger geprüft;
- nur die Schlüssel `barcode_hmac` oder `external_ticket_id_hmac`, nur als SHA-256-HMAC;
- je Ticket höchstens ein aktiver Partner im anderen System;
- `manual_verified` nur mit Nachweis;
- der Buchungstrigger akzeptiert Debitor, Artikel oder Veranstaltung, die am
  überbrückten Ticket belegt sind, mit denselben Methodenregeln wie bisher.

Die Regeln wurden gegen PostgreSQL 16 geprüft: gültige Brücke, zweiter Partner,
falsche Richtung, fehlender Nachweis, Klartext-Barcode, Buchung über die Brücke,
abgelöste Brücke und der unveränderte Weg über `ob_source_relation`.

## Die Kette Kunde → TicketPAY → GET

| Schritt | Von                          | Nach                                  | Schlüssel und Nachweis                                                                                                                 | API (Client-Methode)                                                                  |
| ------- | ---------------------------- | ------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| K1      | SSO-Konto                    | 50010 Debitor                         | `sso_user_id` → HMAC → 50011 OB Customer Identity (Typ SSO User)                                                                       | SSO-Client (`@openbeatz/sso-client`)                                                  |
| K1      | TicketPAY-Auftrag            | 50100 Verkaufskopf                    | `shop_orders.sso_user_id` → HMAC muss einer aktiven Debitoridentität entsprechen; ohne SSO-ID bleibt der Beleg ohne Debitor            | `ticketpay.orders.iterate({ ssoUserId })`                                             |
| —       | TicketPAY-Produkt            | 50030 Artikel / 50031 Variante        | 50032 Artikelreferenz (Referenztyp TicketPAY Product)                                                                                  | `ticketpay.products.iterate({ eventId })`                                             |
| K2      | TicketPAY-Ticket             | GET-Ticket                            | `tickets.barcode` (HMAC) = `GET ticket.barcode` (HMAC) **und** `GET ticket.sourceName = "TicketPAY"` → 50003 (Brückentyp Barcode HMAC) | `ticketpay.tickets.iterate()`, `get.projects.tickets.iterate()`                       |
| K3      | GET-Ticket                   | 50111 Chip-Session                    | GET-Tag-Zuordnung vom Typ `TicketScan` mit `ticketId` bzw. `externalTicketId`, Status `Ok`                                             | `get.projects.tagAssignments.iterate({ externalTicketId })`                           |
| K4      | Chip-Session                 | 50120 Kassenbeleg                     | `TransactionModel.tagSession` = `tagSession` der Tag-Zuordnung (im Store beides als HMAC)                                              | `get.projects.tags.iterateTransactions(…)` oder `get.projects.transactions.iterate()` |
| K5      | Kassenbeleg                  | 50121 Kassenbelegzeile, 50030 Artikel | `TransactionModel.finances[]` (`FinanceModel`) mit `productId`/`productVariantId` → GET-Produkt → Artikelreferenz                      | im Transaktionsobjekt enthalten                                                       |
| —       | GET-Produkt/-Variante        | 50030 Artikel / 50031 Variante        | 50032 Artikelreferenz (Referenztyp GET Product/GET Variant, `externalId`)                                                              | `get.projects.productLists.products.iterate()`                                        |
| —       | TicketPAY-Event, GET-Projekt | 50020 Veranstaltung                   | Nur manuelle Verknüpfung mit Nachweis                                                                                                  | `ticketpay.events.list()`, `get.projects.list()`                                      |

Es gibt **kein** Fuzzy-Matching über Name, E-Mail-Klartext, Produktbezeichnung,
Datum oder Betrag. Fehlt ein Schlüssel, wird der Posten ohne Debitor, Artikel oder
Veranstaltung gebucht (`relation_resolution = unresolved`). Er bleibt so prüfbar,
ohne dass eine falsche Verknüpfung entsteht.

## Kette ausgeben

`pnpm customer-journey report` (Paket `@openbeatz/customer-journey`) führt K1–K4
mit den hinterlegten API-Keys aus. Es gibt je Kunde die TicketPAY-Aufträge,
Tickets und Zahlungen, das zugeordnete GET-Ticket mit Match-Methode und Grund,
die Chip-Sessions und deren GET-Transaktionen aus.

## ER-Diagramm

```mermaid
erDiagram
  OB_SOURCE_SYSTEM ||--o{ OB_SOURCE_RECORD : "liefert"
  OB_SOURCE_SYSTEM ||--o{ OB_IMPORT_RUN : "importiert"
  OB_SOURCE_RECORD ||--o{ OB_SOURCE_LINK : "verknuepft mit Stamm"
  OB_SOURCE_RECORD ||--o{ OB_SOURCE_BRIDGE : "von (TicketPAY)"
  OB_SOURCE_RECORD ||--o{ OB_SOURCE_BRIDGE : "nach (GET)"

  OB_CUSTOMER ||--o{ OB_CUSTOMER_IDENTITY : "hat"
  OB_EVENT ||--o{ OB_ITEM : "fuehrt"
  OB_EVENT ||--o{ OB_LOCATION : "hat"
  OB_ITEM ||--o{ OB_ITEM_VARIANT : "hat"
  OB_ITEM ||--o{ OB_ITEM_REFERENCE : "referenziert"

  OB_CUSTOMER ||--o{ OB_SALES_HEADER : "Verkauf an"
  OB_EVENT ||--o{ OB_SALES_HEADER : "fuer"
  OB_SALES_HEADER ||--|{ OB_SALES_LINE : "enthaelt"
  OB_ITEM ||--o{ OB_SALES_LINE : "verkauft"
  OB_SALES_HEADER ||--o{ OB_PAYMENT : "bezahlt durch"
  OB_SALES_LINE ||--o{ OB_ADMISSION_TICKET : "erzeugt"
  OB_CUSTOMER ||--o{ OB_ADMISSION_TICKET : "besitzt"

  OB_ADMISSION_TICKET ||--o| OB_CHIP_SESSION : "gescannt auf (TicketScan)"
  OB_CUSTOMER ||--o{ OB_CHIP_SESSION : "nutzt"
  OB_CHIP_SESSION ||--o{ OB_POS_ENTRY : "bucht"
  OB_LOCATION ||--o{ OB_POS_ENTRY : "an"
  OB_POS_ENTRY ||--o{ OB_POS_ENTRY_LINE : "enthaelt"
  OB_ITEM ||--o{ OB_POS_ENTRY_LINE : "verkauft"

  OB_CUSTOMER ||--o{ OB_CUST_LEDGER_ENTRY : "Debitorenposten"
  OB_ITEM ||--o{ OB_ITEM_LEDGER_ENTRY : "Artikelposten"
  OB_ADMISSION_TICKET ||--o{ OB_ITEM_LEDGER_ENTRY : "Seriennr."
  OB_ITEM_LEDGER_ENTRY ||--|{ OB_VALUE_ENTRY : "Wertposten"
  OB_CHIP_SESSION ||--o{ OB_CREDIT_LEDGER_ENTRY : "Guthabenposten"
  OB_POS_ENTRY ||--o{ OB_CREDIT_LEDGER_ENTRY : "aus"

  OB_CUSTOMER {
    code20 No PK "Nummernserie KU"
    text100 Name
    option Customer_Kind "Person, Organization, Unknown"
    text64 Primary_Identity_HMAC "SSO-Benutzer"
    boolean Privacy_Blocked
  }
  OB_CUSTOMER_IDENTITY {
    code20 Customer_No PK,FK
    integer Line_No PK
    option Identity_Type "SSO User, E-Mail HMAC, GET Company"
    text64 Identity_HMAC UK
  }
  OB_ITEM {
    code20 No PK "Nummernserie AR (item_code)"
    text100 Description
    option Item_Kind "admission, camping, upgrade, food_beverage, merchandise, credit, fee_customer, ..."
    code20 Item_Category_Code FK
    code20 Edition_Event_No FK "nur Pakete"
  }
  OB_ITEM_VARIANT {
    code20 Item_No PK,FK
    code20 Code PK
  }
  OB_ITEM_REFERENCE {
    code20 Item_No PK,FK
    code10 Variant_Code PK,FK
    code20 Source_System_Code PK,FK
    option Reference_Type PK "TicketPAY Product, GET Product, GET Variant"
    code50 Reference_No PK
  }
  OB_SALES_HEADER {
    option Document_Type PK
    code20 No PK "Nummernserie VK"
    code20 Sell_to_Customer_No FK
    code20 Event_No FK
    code35 External_Document_No "TicketPAY-Auftrags-ID"
    bigint Amount_Incl_VAT_Cents
  }
  OB_SALES_LINE {
    code20 Document_No PK,FK
    integer Line_No PK
    code20 No FK "Artikelnr."
    code10 Variant_Code FK
    decimal Quantity
    bigint Line_Amount_Cents
  }
  OB_ADMISSION_TICKET {
    code20 No PK "Nummernserie TK"
    text64 Barcode_HMAC UK "Bruecke K2"
    code20 Sales_Document_No FK
    code20 Customer_No FK
    guid GET_Ticket_Id
  }
  OB_CHIP_SESSION {
    text64 Tag_Session_HMAC PK
    code20 Customer_No FK
    code20 Ticket_No FK "Bruecke K3"
    option Assignment_Type "Ticket Scan, Accredit"
  }
  OB_POS_ENTRY {
    integer Entry_No PK
    code50 Document_No "GET-Transaktions-ID"
    text64 Tag_Session_HMAC FK "Bruecke K4"
    code20 Location_Code FK
    decimal Real_Credits
    decimal Gift_Credits
  }
  OB_CUST_LEDGER_ENTRY {
    integer Entry_No PK
    code20 Customer_No FK
    date Posting_Date
    option Document_Type "Order, Payment, Refund, Fee, Top-up, Payout, Cashless Sale"
    bigint Amount_Cents
  }
  OB_ITEM_LEDGER_ENTRY {
    integer Entry_No PK
    code20 Item_No FK
    option Entry_Type "Sale, Cancellation, Check-in, Consumption, Transfer"
    decimal Quantity
    code20 Serial_No FK "Eintrittskarte"
  }
  OB_CREDIT_LEDGER_ENTRY {
    integer Entry_No PK
    text64 Tag_Session_HMAC FK
    option Entry_Type "Top-up, Sale, Gift, Payout, Refund, Correction"
    decimal Real_Credits
    decimal Gift_Credits
  }
```

## Tabellenkatalog

Die vollständigen Feldlisten mit Feldnummer, Datentyp, Länge und Tabellenrelation
stehen im interaktiven Objekt-Designer (Artifact „OpenBeatz Objekt-Designer“). Die
Kurzfassung:

| Nr.   | Name                          | Caption                      | Bereich     | Quelle                                                  |
| ----- | ----------------------------- | ---------------------------- | ----------- | ------------------------------------------------------- |
| 50000 | OB Source System              | Herkunftssystem              | Einrichtung | GET, TICKETPAY, SSO                                     |
| 50001 | OB Source Record              | Herkunftsdatensatz           | Integration | jede Quellzeile als HMAC                                |
| 50002 | OB Source Link                | Stammdatenverknüpfung        | Integration | Quelle → Debitor/Artikel/Veranstaltung                  |
| 50003 | OB Source Bridge              | Systembrücke                 | Integration | TicketPAY-Ticket ↔ GET-Ticket                           |
| 50004 | OB Import Run                 | Importlauf                   | Integration | Sync-Läufe mit Fence                                    |
| 50010 | OB Customer                   | Debitor                      | Stammdaten  | SSO, GET-Firma, manuell                                 |
| 50011 | OB Customer Identity          | Debitoridentität             | Stammdaten  | SSO-ID-HMAC (Migration 0006)                            |
| 50018 | OB Identity Edge              | Match-Kandidat               | Identität   | Regel-/Review-Entscheidung, append-only                 |
| 50019 | OB Customer Merge Log         | Zusammenführungsposten       | Identität   | Merge, Split, SSO-Zuordnung                             |
| 50020 | OB Event                      | Veranstaltung                | Stammdaten  | Festival-Edition, Test-, Neben-, sonstiges Event (0007) |
| 50021 | OB Festival                   | Festival                     | Stammdaten  | manuell (0007)                                          |
| 50022 | OB Venue                      | Veranstaltungsort            | Stammdaten  | manuell, Geschäftsadresse (0007)                        |
| 50023 | OB Event Day                  | Veranstaltungstag            | Stammdaten  | Festivaltage, Anreise, Abreise (0007)                   |
| 50024 | OB Event Reference            | Veranstaltungsreferenz       | Integration | TicketPAY-Event/-Shop, GET-Projekt, Odoo (0007)         |
| 50030 | OB Item                       | Artikel                      | Stammdaten  | ein Artikelstamm über alle Quellen (0008)               |
| 50031 | OB Item Variant               | Artikelvariante              | Stammdaten  | finanzneutrale Merkmale, Code 20 (0008)                 |
| 50032 | OB Item Reference             | Artikelreferenz              | Integration | Quellschlüssel je Edition (0008)                        |
| 50033 | OB Item Category              | Artikelkategorie             | Stammdaten  | Kategoriebaum ERL, GEB, DUR, MIN, TEC (0008)            |
| 50034 | OB Item Attribute             | Merkmal                      | Stammdaten  | geschlossene Wertelisten (0008)                         |
| 50035 | OB Item Attribute Value       | Merkmalswert                 | Stammdaten  | (0008)                                                  |
| 50036 | OB Item Mapping Rule          | Zuordnungsregel              | Integration | versioniert, Vier-Augen-Freigabe (0008)                 |
| 50037 | OB Item Mapping Review        | Prüfliste                    | Integration | Nummernserie AP (0008)                                  |
| 50038 | OB Source Category Mapping    | Quellkategoriezuordnung      | Integration | Artikelgruppe, Buchungskategorie (0008)                 |
| 50039 | OB Item Variant Attribute     | Merkmal der Variante         | Stammdaten  | (0008)                                                  |
| 50040 | OB Location                   | Verkaufsstelle               | Stammdaten  | GET-Site/-Unit (noch nicht umgesetzt)                   |
| 50041 | OB Item Sales Price           | Verkaufspreis                | Stammdaten  | Listenwerte je Edition, Kanal, Preisstufe (0008)        |
| 50042 | OB Item Package Component     | Paketbestandteil             | Stammdaten  | (0008)                                                  |
| 50043 | OB Price Phase                | Preisphase                   | Stammdaten  | Phasenklasse berechnet (0008)                           |
| 50044 | OB Allotment                  | Kontingent                   | Stammdaten  | manuell (0008)                                          |
| 50045 | OB Unit of Measure            | Einheit                      | Einrichtung | (0008)                                                  |
| 50046 | OB Issue Type                 | Ausgabeart                   | Einrichtung | (0008)                                                  |
| 50055 | OB Product Posting Group      | Produktbuchungsgruppe        | Finanzen    | Finanzbehandlung, Freigabe (0008)                       |
| 50056 | OB VAT Product Posting Group  | Umsatzsteuer-Produktgruppe   | Finanzen    | (0008)                                                  |
| 50057 | OB Business Posting Group     | Geschäftsbuchungsgruppe      | Finanzen    | Kanal und Ausgabeart (0008)                             |
| 50058 | OB VAT Business Posting Group | Geschäfts-Umsatzsteuergruppe | Finanzen    | INLAND, UNENTGELTLICH (0008)                            |
| 50059 | OB General Posting Setup      | Buchungsmatrix               | Finanzen    | Edition vor Vorgabe (0008)                              |
| 50060 | OB VAT Posting Setup          | Umsatzsteuer-Buchungsmatrix  | Finanzen    | (0008)                                                  |
| 50061 | OB Identity Observation       | Identitätsbeobachtung        | Identität   | Käufer, Inhaber, GET-Inhaber, Chip, SSO                 |
| 50062 | OB Identity Key               | Identitätsschlüssel          | Identität   | HMAC-Schlüssel je Beobachtung                           |
| 50063 | OB Identity Key Stat          | Schlüsselstatistik           | Identität   | E-Mail-/Telefon-Schlüssel je Lauf                       |
| 50064 | OB Identity Cannot-Link       | Trennvermerk                 | Identität   | Review-Ablehnung, SSO-Konflikt                          |
| 50065 | OB Identity Cluster           | Identitätscluster            | Identität   | Person je Generation → Debitor                          |
| 50066 | OB Identity Cluster Member    | Clustermitglied              | Identität   | Nachweis der `rule_verified`-Verknüpfung                |
| 50100 | OB Sales Header               | Verkaufskopf                 | Beleg       | TicketPAY `shop_orders`                                 |
| 50101 | OB Sales Line                 | Verkaufszeile                | Beleg       | TicketPAY Tickets/Artikel/Gebühren                      |
| 50102 | OB Payment                    | Zahlung                      | Beleg       | TicketPAY `transactions`                                |
| 50110 | OB Admission Ticket           | Eintrittskarte               | Beleg       | TicketPAY `tickets` + GET `tickets`                     |
| 50111 | OB Chip Session               | Chip-Session                 | Beleg       | GET-Tag-Session je Projekt, Projektor (0009)            |
| 50120 | OB POS Entry                  | Kassenbeleg                  | Beleg       | GET `transactions`                                      |
| 50121 | OB POS Entry Line             | Kassenbelegzeile             | Beleg       | GET `finances` → `get.get_transaction_item`             |
| 50200 | OB Cust. Ledger Entry         | Debitorenposten              | Posten      | aus 50100, 50102, 50120                                 |
| 50201 | OB Item Ledger Entry          | Artikelposten                | Posten      | aus 50101, 50110, 50121                                 |
| 50202 | OB Value Entry                | Wertposten                   | Posten      | Beträge zu 50201                                        |
| 50203 | OB Credit Ledger Entry        | Guthabenposten               | Posten      | aus 50120                                               |

Reserviert: 50005–50009 und 50012–50017 (Debitor, Segmentplan), 50050–50054
(Segmente). Die Nummern 50021–50046 und 50055–50060 folgen dem Artikelplan
(`docs/openbeatz-article-structure-plan.md` §3.1); 50040 (Verkaufsstelle) ist
noch nicht umgesetzt. 50111 (Chip-Session) kommt mit Migration 0009
(`multi_hop_links`) vor den übrigen Belegen, weil die mehrstufige Linkprüfung
und der Projektor sie brauchen; 50100–50110 und 50120–50121 folgen mit den
Belegen (T-35).

**Befüllung:** `@openbeatz/openbeatz-projector` schreibt 50001–50004, 50020–50024,
50030–50046 (Artikel nur aus der geprüften OB26-Zuordnung und als
Systemartikel; alles andere als Vorschlag in 50037) und 50111. Die
Identitätstabellen 50011, 50018, 50019 und 50061–50066 schreibt
`@openbeatz/identity-resolution` nach dem Projektor.

## Konsistenzregeln

1. **Eigene Nummern:** Jede Stammdaten- und Belegtabelle erhält eine Nummernserie
   (KU, AR, VA, VK, TK). Externe IDs stehen nur in Referenz- und Brückentabellen.
2. **Nur verifizierte Verknüpfungen:** `Source Verified` braucht einen
   quellbelegten Schlüssel aus K1–K4. `Manual Verified` braucht einen
   `Evidence Reference`. Pro Quelldatensatz gibt es höchstens eine aktive
   Verknüpfung.
3. **PII nur als HMAC:** Barcode, E-Mail, SSO-ID, Tag-Nummer und Belegnummer werden
   vor dem Speichern mit dem mandantenspezifischen HMAC-Schlüssel pseudonymisiert.
   Klartextnamen gibt es nur im führenden System.
4. **Posten sind unveränderlich:** Eine Stornierung erzeugt einen Gegenposten mit
   `Reversed by Entry No.`. Der Erstimport bucht Anfangsbestände
   (`opening_balance`) und keine rekonstruierte Historie.
5. **Beträge getrennt halten:** TicketPAY liefert Beträge in Euro als
   Dezimalzahl (`ticket.price`, `ticket.original_price`, `order.amount`,
   `fee.amount`); der Loader rechnet sie mit `cents()` in Cent um. **Ausnahme:**
   `ticket.ticket_fee` kommt bereits in Cent (490 = 4,90 EUR) und darf nicht noch
   einmal mit 100 multipliziert werden (bekannter Fehler im Loader, siehe
   Quellen-Audit 6.1). `tp_fee` sind Abrechnungsposten zwischen TicketPAY und
   Veranstalter mit gemischten Vorzeichen, keine Kundengebühr. Die Auftragssumme
   setzt sich zusammen aus Σ (Preis + Ticketgebühr) minus Codeabzug plus
   Premium-Zusatz. GET liefert Credits (real/gift) und `currencyValueGross`.
   Credits werden erst nach verifizierter Normalisierung in Cent umgerechnet
   (`Normalization State`), bis dahin nur im Guthabenposten geführt.
6. **Finanzstatus:** `Source Observed → Awaiting Reconciliation → Reconciled |
Variance`. Es gibt keine Hauptbuchbuchung, bevor die Buchhaltung abgestimmt hat.
7. **GET-Transaktionspositionen:** Die Positionen stammen aus dem offiziellen
   GET-OpenAPI-Vertrag (`https://api.get.systems/spec/projects/openapiv3.json`,
   `TransactionModel.finances` → `FinanceModel`). Der GET-Client validiert sie,
   der GET-Store spiegelt sie in `get.get_transaction_item` (Migration
   `0005_transaction_items.sql`). Produkt, Variante und Buchungskategorie werden
   nur über ihre GET-IDs verbunden.

## Nächste Umsetzungsschritte

1. Erledigt: `openbeatz-store/0005_source_bridge.sql` (Systembrücke) und
   `get-store/0005_transaction_items.sql` (Transaktionspositionen, Chip-HMAC).
2. Erledigt: `ob_customer_identity` (0006), Veranstaltungsstamm (0007) und
   Artikelkatalog mit Buchungsgruppen (0008). Offen: Verkaufsstelle (50040).
3. Offen: Belegtabellen 50100–50121 als typisierte Projektionen aus TicketPAY-
   und GET-Store (T-35). Voraussetzung: `ticket_fee_cents` im Loader korrigieren
   (Quellen-Audit 6.1) und die Auftragssumme je Regel prüfen.
4. Offen: Postensichten 50200–50203 über `openbeatz_ledger.ob_posting_line`.
5. Erledigt: Der Brücken-Job und der Import der Quelldatensätze und Relationen
   laufen im Paket `openbeatz-projector` (Jobs `source_projection`, `bridge`,
   `event_master`, `item_catalog`, `openbeatz-store/0009_multi_hop_links`).
   Offen: der erste Volllauf gegen die lokalen Quell-Stores (bei der letzten
   Prüfung noch in der Stufe `source_projection`) und der Identitätslauf danach.
