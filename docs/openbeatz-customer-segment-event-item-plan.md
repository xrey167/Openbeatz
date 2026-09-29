# OpenBeatz: Kunde, Segmente, Event- und Artikel-Mapping – Umsetzungsplan

**Stand:** 28. September 2026
**Status:** Plan, nicht umgesetzt. Keine Migration, kein Code und keine Konfiguration wurde geändert.
**Bezug:** [Gemeinsames Datenmodell (Navision-Stil)](openbeatz-unified-data-model.md),
[JUNE-to-Odoo-Parity-Register](june-to-odoo-parity-register.md),
[JUNE zu Odoo Deep Competitor Research](../research/JUNE_to_Odoo_Deep_Competitor_Research.md),
[Delivery-Acceptance-Runbook](runbooks/june-odoo-delivery-acceptance.md),
[OB26-Produktkatalog](odoo-ob26-product-catalog.md),
[TicketPAY-Ticketverkauf in Odoo](odoo-ticketpay-ticket-sales-workflow.md).
**Abhängigkeit:** Die Identitätsauflösung (Multi-Matching, nachträgliche SSO-Zuordnung, Merge)
wird in einem separaten Design-Workflow erarbeitet. Dieser Plan nutzt dessen Ergebnis
(Tabelle 50011 und die reservierten Nummern 50018/50019) nur über eine definierte Schnittstelle.

---

## 0. Zusammenfassung

Der Plan erweitert das gemeinsame Datenmodell um drei Bereiche:

1. **Kunde (Debitor) als pseudonymes Analyseprofil:** Merkmale als unveränderliche Posten,
   Kennzahlen als versionierte Snapshots, Consent nur als Projektion aus Odoo, ein
   Datenschutz-Vorgang mit Löschfunktion. Segmente werden als Daten definiert
   (Kopf und Regelzeilen) und über ein Zugehörigkeits-Ledger mit Gültigkeit geführt.
2. **Event-Mapping:** Festival (Reihe) → Festival-Edition (bestehende 50020) → Tage und
   Veranstaltungsort, dazu eine Referenztabelle für TicketPAY-Events, GET-Projekte,
   Odoo-Events, analytische Konten und Analytics-IDs mit Rolle, Gültigkeit und Nachweis.
3. **Artikel-Mapping:** kanonische Artikel mit Kategoriebaum, Merkmalen (Tag, Preisstufe,
   Preisart), Varianten je Edition, Referenzen zu TicketPAY, GET und Odoo, einem
   Regelwerk (manuell und regelbasiert) und einer Prüf-Warteschlange.

Leitentscheidungen:

- **Odoo bleibt Kontakt- und Consent-Master** (Parity-Register, „Contact and organization
  master“, „Consent and suppression“). Der OpenBeatz-Store hält keine Klarnamen, keine
  E-Mail-Adressen und kein Geburtsdatum. Er rechnet pseudonyme Kennzahlen und
  Segmentzugehörigkeiten und exportiert sie nach Odoo. Die Versandentscheidung trifft
  weiterhin ausschließlich das Consent-Ledger in Odoo (`delivery_block_reason`).
- **Keine zweite generische Kundendatenbank:** Jedes Merkmal braucht eine Definition mit
  Zweck, Rechtsgrundlage, Aufbewahrung und Vergröberungsregel (Parity-Register,
  „Generic data databases“; Research, „Wesentliche Leitplanken“).
- **Nur quellbelegte oder freigegebene Verknüpfungen:** Die bestehende Regel des
  Datenmodells („kein Fuzzy-Matching“) bleibt für Belege und Posten gültig. Neu ist die
  Methode `rule_verified` für Artikel- und Kategoriezuordnungen: Sie ist nur zulässig,
  wenn eine **freigegebene, versionierte Regel** den Treffer erzeugt hat; die Regel-ID und
  -Version sind der Nachweis.
- **Belege und Posten sind Voraussetzung:** Der OpenBeatz-Store ist heute leer (siehe 0.2).
  Kennzahlen und Segmente setzen die Projektion der Belege 50100–50121 und der Posten
  50200–50203 voraus (Schritt 3–5 im Datenmodell-Dokument).

### 0.1 Evidenzbasis

| Quelle              | Gelesen                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Dokumente           | `docs/openbeatz-unified-data-model.md`, `research/JUNE_to_Odoo_Deep_Competitor_Research.md`, `docs/june-to-odoo-parity-register.md`, `docs/runbooks/june-odoo-delivery-acceptance.md`, `infra/odoo-test/README.md`, `docs/odoo-ob26-product-catalog.md`, `docs/odoo-ticketpay-ticket-sales-workflow.md`, `docs/ticketpay-local-data-model-proposal.md`                                                                                                        |
| Stores              | `packages/openbeatz-store` (Migrationen 0000–0005, `schema.ts`, `migrations.test.ts`), `packages/ticketpay-store` (0000–0003), `packages/get-store` (0000–0005)                                                                                                                                                                                                                                                                                               |
| Loader/Journey      | `packages/source-store-loader` (`pseudonym.ts`, `ticketpay-mapping.ts`, `get-mapping.ts`, README), `packages/customer-journey` (`match.ts`, `model.ts`)                                                                                                                                                                                                                                                                                                       |
| Clients             | `packages/ticketpay-client/src/models/index.ts`, `packages/get-client/src/models/get-schemas.ts`, `packages/sso-client/src/models/index.ts`                                                                                                                                                                                                                                                                                                                   |
| Analytics/Marketing | `packages/analytics-core`, `packages/analytics-store` (Migration 0001), `packages/ticketpay-to-analytics`, `packages/marketing-ingestion`, `packages/ticketpay-to-odoo`, `packages/get-to-odoo`, `packages/source-sync-service` (README)                                                                                                                                                                                                                      |
| Odoo-Addons         | `openbeatz_marketing_core` (`consent_ledger.py`, `external_identity.py`, `dedupe_review.py`, `ingestion.py`, `res_partner.py`), `openbeatz_event_marketing` (`engagement.py`, `ingestion.py`), `openbeatz_marketing_campaigns` (`segment.py`, `campaign.py`), `openbeatz_marketing_forms` (`form.py`), `openbeatz_marketing_inventory` (`marketing_inventory.py`), `openbeatz_marketing_workspace` (`res_partner.py`), `openbeatz_analytics` (`analytics.py`) |
| Daten               | lokale PostgreSQL-Stores `tpstore`, `getstore`, `obstore` (nur aggregierte Abfragen, Mandant `openbeatz`, Abfragezeit 28.09.2026 ca. 14:55–15:10 UTC; während der Abfragen liefen Loader-Läufe, GET-Transaktionszahlen sind daher ein Zwischenstand)                                                                                                                                                                                                          |

Es wurden keine E-Mail-Adressen, Namen, Anschriften, Telefonnummern, IP-Adressen, Barcodes
oder HMAC-Werte gelesen oder ausgegeben. In GET vorkommende Ticket-Typnamen, die
Firmen- oder Personennamen enthalten (Händler- und Personalzugänge), sind in diesem Dokument
nur gezählt, nicht genannt.

### 0.2 Befunde aus den echten Daten, die den Plan bestimmen

| Nr. | Befund (aggregiert)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Folge für den Plan                                                                                                                                                                                |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| B1  | `obstore` ist leer: 0 Herkunftsdatensätze, 0 Debitoren, 0 Posten. Es gibt im Repo kein Paket, das `openbeatz-store` befüllt (Suche nach `ob_source_record`/`@openbeatz/openbeatz-store` außerhalb des Pakets: kein Treffer).                                                                                                                                                                                                                                                                                                                                              | Ein Projektor TicketPAY-/GET-Store → OpenBeatz-Store ist Voraussetzung (Teilaufgabe T2).                                                                                                          |
| B2  | `ticketpay.tp_shop_order` hat **keine** Kundenschlüssel-Spalte (keine E-Mail-HMAC, keine SSO-HMAC, keine Anschrift, kein Geburtsdatum). Die Loader-Allowlist verwirft diese Felder bewusst (`ticketpay-mapping.ts`). Laut Auftrag haben 0 von 29.710 OB26-Aufträgen eine `sso_user_id`.                                                                                                                                                                                                                                                                                   | Ohne neue pseudonyme Schlüssel ist **kein** kundenbezogenes Segment berechenbar. Neue Identitäts-Tabellen in den Quell-Stores (T3) und die Identitätsauflösung (Abhängigkeit) sind Pflicht.       |
| B3  | Der bestehende Odoo-Weg legt Kontakte nur mit `sso_user_id` an (`ticketpay-to-odoo-sync.ts`, `syncOrder`). Engagements ohne Partner gehen in die Review-Queue (`unresolved_partner`).                                                                                                                                                                                                                                                                                                                                                                                     | Die heutigen Odoo-Segmente (`openbeatz.marketing.segment`) bleiben für OB26 praktisch leer.                                                                                                       |
| B4  | Nur Event 118605 (OB26) hat Aufträge im Store: 29.710 Aufträge, 53.888 Tickets, 206 Produkte, 16.426 Zahlungen, 126.940 Gebührenzeilen, 127 Stornos, 98 Gutscheine, 9 Kampagnen. Die Events 2022–2025 und OB27 haben 0 Aufträge im Store.                                                                                                                                                                                                                                                                                                                                 | RFM, „Anzahl Festivals“ und Rückkehrer-Segmente brauchen den historischen Import (T1).                                                                                                            |
| B5  | GET-Store: ein Projekt (OB26, `110b2730-…`, Kurz-ID `AASI`, 24.–26.07.2026), 54.028 Tickets, 50.187 Tag-Zuordnungen (alle `TicketScan/Ok`), 30 Buchungskategorien, 4 Steuersätze. Während der Analyse lief ein GET-Load: zu Beginn 0 Produkte/Sites/Units, um 15:10 UTC 1.405 Produkte (1.395 `Debit`, 10 `Credit`), 1.405 Varianten, 186 Sites, 72 Units, 0 Produktlisten, 0 Firmen; Transaktionen bis dahin nur bis 24.07.2026 (Zwischenstand siehe 4.1). OB25 (`676af5b6-…`) ist nicht geladen. 79.406 von 224.257 Verkaufs-/Top-up-Positionen haben keine Produkt-ID. | GET-Katalog und OB25 vollständig laden (T1); Positionen ohne Produkt-ID brauchen ein Mapping über Positionsname und Buchungskategorie.                                                            |
| B6  | 53.888 der 54.028 GET-Tickets tragen `sourceName = "TicketpayNewApi_118605"`; das sind exakt so viele wie TicketPAY-Tickets für Event 118605.                                                                                                                                                                                                                                                                                                                                                                                                                             | Quellbelegter Nachweis für die Event-Zuordnung TicketPAY 118605 ↔ GET-Projekt OB26 (Methode `source_verified`).                                                                                   |
| B7  | TicketPAY-Tickets: `checked_in = true` bei 46.277 von 53.888 (85,9 %), aber `checked_in_at` bei 0 Tickets gesetzt; `paid` ist bei allen 53.888 `false`, obwohl 26.068 Aufträge `paid = true` sind.                                                                                                                                                                                                                                                                                                                                                                        | Check-in-Quote ist ableitbar, Check-in-Zeitpunkt nur aus GET. `tp_ticket.paid` ist für Kennzahlen unbrauchbar; bezahlt wird über den Auftrag bestimmt. Klärung mit TicketPAY (offene Frage F-D3). |
| B8  | Kampagnen existieren nur als Aggregat (Klicks, Verkäufe). Weder Auftrag noch Ticket tragen eine Kampagnen-Referenz im Store oder im Client-Schema. Gutscheine (98) haben keine Einlöse-Referenz; der Gutscheinkauf ist über die Gebühr `voucher_fee` an 94 Aufträgen erkennbar.                                                                                                                                                                                                                                                                                           | „Kampagne je Kunde“ fehlt quellseitig; Attribution nur über Odoo-Tracking-Token (`openbeatz.marketing.campaign.attribution`, `last_touch`) für künftige Käufe.                                    |
| B9  | Produktnamen kodieren Preisstufe, Verkaufsart und Freikarten: 130 von 206 Produkten mit „(Preisstufe n/m)“, 8 mit „(Tageskasse)“, 13 Frei-/Gewinnspiel-/Sonderkarten; 83 Basisnamen; `article_variant` ist bei allen 206 leer; Artikelgruppen „WEEKEND TICKET“ und „WEEKEND TICKETS“ existieren parallel.                                                                                                                                                                                                                                                                 | Regelbasiertes Mapping mit Namensmustern ist nötig und ergiebig; Preisstufe wird Variante bzw. Merkmal, nicht eigener Artikel.                                                                    |

---

## 1. Inventar der Segmentierungen, Zielgruppen, Filter und Kundenmerkmale aus JUNE

### 1.1 Quellenlage

Das Repository enthält **keinen JUNE-Export** und keinen Zugang zur JUNE-Instanz. Das
Research-Dokument bewertet JUNE ausdrücklich als „öffentlich dokumentierte Produktparität“
(Abschnitt „Evidenz und Grenzen“), und das Parity-Register nennt das Live-Inventar als
maßgeblich (Einleitung, „The live JUNE inventory remains authoritative“). Die konkreten
JUNE-Segmente (Namen, Regeln, Größen) sind deshalb **nicht** bekannt. Sie werden im
Inventory-Gate erhoben (Research, Abschnitt „Inventory-Gate vor der finalen Schätzung“,
Zeile „Marketing: Kampagnen, Templates, Segmente …“; Odoo-Addon
`openbeatz_marketing_inventory/models/marketing_inventory.py`, Bereich
`marketing` = „Campaigns, segments and templates“).

Das folgende Inventar enthält daher drei Gruppen:

- **A – JUNE-Mechanismen**, die in den Repo-Dokumenten beschrieben sind und Zielgruppen oder
  Kundenmerkmale erzeugen;
- **B – der bereits gebaute Odoo-Nachbau** (Felder des Segment- und Engagement-Modells);
- **C – fachliche Kundenmerkmale**, die für den Ersatz benötigt werden (Auftrag) und die in
  den Dokumenten als Trigger, Kennzahl oder Segmentbasis genannt sind.

Legende **Verfügbarkeit**: _vorhanden_ = heute im Modell abfragbar; _ableitbar_ = aus
vorhandenen Store-Daten mit Logik berechenbar; _ableitbar nach IR_ = berechenbar, sobald die
Identitätsauflösung Belege einem Debitor zuordnet; _fehlt (Quelle da)_ = Quelle liefert es,
der Store speichert es nicht; _fehlt_ = keine Quelle bekannt.

Legende **Quelle**: TP = TicketPAY, GET = GET Cashless/Einlass, SSO = OpenBeatz-Keycloak,
MKT = Marketing-/Versand-Ereignisse, ODOO = Odoo-Addons.

### 1.2 Gruppe A – JUNE-Mechanismen laut Dokumenten

| ID  | Mechanismus / Merkmal                                                             | Fundstelle (Datei → Abschnitt)                                                                                                                  | Definition                                                             | Benötigte Quellattribute                                 | Quelle                                                                                 | Verfügbarkeit heute                                                                                                                                                                       | Lücke                                                                                                                                                                              |
| --- | --------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- | -------------------------------------------------------- | -------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A01 | Datenbank-/Listenzugehörigkeit (statische Liste)                                  | Research → „Capability-Matrix“, Zeile „Kontakt-Datenbank und Custom Fields“ [S1]; Research → Quellen S5 („dynamische Listen“)                   | Kontakt ist Mitglied einer frei angelegten JUNE-Datenbank/Liste.       | Listen-ID, Kontakt-Schlüssel, Aufnahmezeitpunkt          | JUNE-Export → ODOO                                                                     | fehlt                                                                                                                                                                                     | Kein Export vorhanden. Ziel: statisches Segment (50050 Typ `static`) mit manuellen Zugehörigkeitsposten (50052) und Nachweis; kein zweiter Kontakt-Master.                         |
| A02 | Custom Fields (frei modellierbare Kontaktattribute)                               | Research → „Capability-Matrix“, „Kontakt-Datenbank und Custom Fields“; Parity → „Decision matrix“, „Generic data databases“                     | Beliebige Feld-/Listenwerte je Kontakt, als Segmentfilter nutzbar.     | je Feld                                                  | JUNE → ODOO                                                                            | fehlt                                                                                                                                                                                     | Bewusst **nicht** generisch nachgebaut. Jedes übernommene Feld wird eine Merkmaldefinition 50006 mit Zweck und Aufbewahrung. Entscheidung je Feld im Inventory-Gate.               |
| A03 | Unique Key / Kontaktidentität, Multichannel-Stitching E-Mail + Telefon            | Research → „Capability-Matrix“, „Identität und Stitching“ [S6]; Research → „Abnahme“, T2                                                        | Zusammenführung von Datensätzen über E-Mail und Telefonnummer.         | E-Mail normalisiert, Telefon normalisiert, externe IDs   | TP, GET, SSO, ODOO                                                                     | ableitbar nach IR (Odoo: `openbeatz_marketing_email_normalized`, `…_phone_normalized` in `res_partner.py`; Auto-Match nur bei `emailVerified`/`phoneVerified`)                            | Stores haben keine Identitätsschlüssel (B2). Abhängigkeit Identitätsauflösung; Store-Seite: 50011 plus Quell-Identitätstabellen (T3).                                              |
| A04 | Subscription-Status je Datenbank                                                  | Research → „Consent und Abmeldung“ [S7]; Parity → „Consent and suppression“                                                                     | subscribed/unsubscribed je Liste.                                      | Kanal, Zweck, Status, Nachweis                           | ODOO (Consent-Ledger)                                                                  | vorhanden in Odoo (`openbeatz.marketing.consent.ledger`, Status granted/denied/revoked/unknown, `evidence_status`)                                                                        | Im Store nicht sichtbar. Ziel: nur Projektion 50013 für Zielgruppen-Vorschau; Versandentscheidung bleibt in Odoo.                                                                  |
| A05 | Dynamische Segmente (regelbasiert, laufend aktualisiert)                          | Research → „Dynamische Segmente“ [S5]; Parity → „Segmentation“                                                                                  | Regelmenge über Attribute und Aktivitäten, automatische Neuberechnung. | alle Merkmale aus C                                      | alle                                                                                   | teilweise vorhanden (Odoo-Segment über Engagements, siehe B01–B08)                                                                                                                        | Keine Kunden-Kennzahlen, keine Merkmale, keine Historie der Zugehörigkeit. Ziel: 50050–50054 und Export nach Odoo.                                                                 |
| A06 | Kampagnen-Zielgruppe mit Pre-Actions                                              | Research → „Newsletter und E-Mail-Kampagnen“ [S4]; Research → Quellen S4 („Segmente, Pre-Actions“)                                              | Vor dem Versand wird die Zielgruppe gefiltert oder angereichert.       | Segment, Consent, Suppression                            | ODOO                                                                                   | vorhanden (`openbeatz.marketing.campaign` mit `segment_id`, `channel`, `purpose`, Revision, Freigabe, Empfänger-Snapshot)                                                                 | Pre-Action-Semantik unbekannt (Inventory). Segment aus dem Store muss als Quelle wählbar sein (T12).                                                                               |
| A07 | A/B-Testgruppe                                                                    | Research → „A/B-Tests“; Parity → „A/B tests“                                                                                                    | Zufällige Teilung der Zielgruppe.                                      | Segment, Zufallsschlüssel                                | ODOO                                                                                   | fehlt (nur bei nachgewiesener Nutzung)                                                                                                                                                    | Kein Store-Thema; Odoo-Standard, Inventory-Gate.                                                                                                                                   |
| A08 | Journey-/Workflow-Zustand je Kontakt                                              | Research → „Journey-Automation“ [S2]; Parity → „Cross-channel journeys“, „Main usability gaps“ Nr. 2                                            | Kontakt befindet sich in einem Journey-Schritt; Folgeaktion.           | Trigger, Zustand, Zeit                                   | ODOO                                                                                   | fehlt (P2)                                                                                                                                                                                | Kein Store-Thema; Trigger-Fakten (C-Gruppe) werden geliefert.                                                                                                                      |
| A09 | Zustellstatus: Soft-/Hard-Bounce                                                  | Research → „E-Mail-Antworten und Bounces“ [S1]; Runbook → „Staging acceptance“, Zeile „Bounce“                                                  | Hard-Bounce führt zur Sperre.                                          | Delivery-Event, Provider-Referenz                        | MKT → ODOO                                                                             | vorhanden in Odoo (`openbeatz.marketing.delivery.event`, `openbeatz.marketing.suppression`)                                                                                               | Als Segmentfilter nur „ist gesperrt/ist zustellbar“ nötig; kommt über 50013 (Suppression als Status `suppressed`).                                                                 |
| A10 | Antwort/Interaktion (IMAP-Inbox)                                                  | Research → „E-Mail-Antworten und Bounces“; Runbook → „Reply Queue“                                                                              | Kontakt hat geantwortet.                                               | Reply-Event                                              | MKT → ODOO                                                                             | vorhanden in Odoo (Reply Queue)                                                                                                                                                           | Nicht segmentrelevant im Store.                                                                                                                                                    |
| A11 | Formularherkunft, Hidden Fields, Prefill, UTM                                     | Research → „Conditional Multi-Step Embedded Forms“ [S3], „Basic Forms“; Parity → „Standard web forms“, „Conditional multi-step forms“           | Kontakt stammt aus Formular X mit Kampagnenparametern.                 | Formular, UTM, Consent-Text-Version                      | ODOO (`openbeatz.marketing.form.submission`: `utm_*`, `campaign_id`, Consent-Snapshot) | vorhanden in Odoo                                                                                                                                                                         | Im Store nicht nötig; Segmentregel „Formular-Lead“ wird in Odoo-Domain abgebildet oder als Merkmal `LEAD_SOURCE` projiziert (optional).                                            |
| A12 | WhatsApp-Opt-in, Interaktions-Trigger, segmentierbare Inbox                       | Research → „WhatsApp Templates und Inbox“ [S6]; Parity → „WhatsApp templates and inbox“                                                         | Kontakt ist per WhatsApp erreichbar und hat interagiert.               | Kanal-Consent `whatsapp`, Interaktion                    | ODOO                                                                                   | teilweise (Consent-Kanal `whatsapp` im Ledger)                                                                                                                                            | WABA nicht konfiguriert (Parity). Store: nur Kanal-Erreichbarkeit über 50013.                                                                                                      |
| A13 | Ticketbasierte Trigger: Kauf, Storno, Check-in, Eventstart/-ende, Produkt, Umsatz | Research → „Ticketbasierte Trigger“; Research → „P0-Datenmodell“, „Event Engagement“; Research → „Abnahme“, T4; Parity → „Event communications“ | Ereignis aus Ticketing löst Segmentwechsel oder Kommunikation aus.     | Auftrag (paid), Storno, Check-in, Event, Produkt, Betrag | TP, GET → ODOO                                                                         | teilweise: Odoo-Engagement-Typen vorhanden; TicketPAY liefert nur `purchase` für bezahlte Aufträge mit SSO-ID; GET liefert keine Engagements (`get-to-odoo`: nur Projekt, Firma, Produkt) | Storno, Check-in, Produkt je Kauf und Cashless fehlen in der Odoo-Projektion; ohne Kundenschlüssel keine Zuordnung (B2, B3).                                                       |
| A14 | RFM-Analyse                                                                       | Research → „RFM-Analyse“ [S12], Backlog P2 „RFM und Spezialanalytik“; Parity → „RFM and customer scoring“                                       | Recency, Frequency, Monetary als Score und Segment.                    | Kauf-/Besuchsdaten je Kunde über Jahre                   | TP, GET                                                                                | fehlt                                                                                                                                                                                     | Kein Job, keine Historie (B4), kein Kundenschlüssel (B2). Ziel: 50007, 50015. Abnahme laut Research: „Score ist aus Testbestellungen reproduzierbar und gegen Rohdaten erklärbar.“ |
| A15 | Link-Tracking, Kampagnenklick, Umsatzattribution                                  | Research → „Link Tracking und Kampagnenreporting“ [S13], „Abnahme“, T6; Parity → „Attribution and reporting“                                    | Kontakt hat über Kampagne X gekauft.                                   | Tracking-Token, Auftrag, Betrag                          | ODOO, TP                                                                               | teilweise (Odoo: `openbeatz.marketing.campaign.attribution`, nur `last_touch`; TicketPAY-Kampagnen nur aggregiert: 9 Kampagnen)                                                           | Kampagne je Auftrag fehlt quellseitig (B8).                                                                                                                                        |
| A16 | DSGVO-Sperre/Löschung                                                             | Research → „DSGVO-Auskunft und Löschung“, „Abnahme“, T7; Datenmodell → ER-Diagramm `Privacy_Blocked`                                            | Kontakt ist gesperrt oder gelöscht und fällt aus allen Zielgruppen.    | Datenschutzvorgang                                       | ODOO, manuell                                                                          | fehlt im Store (nur als Feldidee im ER-Diagramm)                                                                                                                                          | Ziel: 50014 und Löschfunktion (Abschnitt 2.6).                                                                                                                                     |
| A17 | Kanal-Erreichbarkeit (E-Mail/SMS/WhatsApp) je Zweck                               | Research → „P0-Datenmodell“, „Consent Ledger“; Runbook → „Final consent gate“                                                                   | Kontakt darf auf Kanal K für Zweck Z angeschrieben werden.             | Consent-Ledger, Suppression                              | ODOO                                                                                   | vorhanden in Odoo (`is_sendable`)                                                                                                                                                         | Store nur Vorschau (50013).                                                                                                                                                        |

### 1.3 Gruppe B – vorhandener Odoo-Nachbau (Segment- und Engagement-Modell)

Fundstelle: `odoo_addons/openbeatz_marketing_campaigns/models/segment.py`
(`openbeatz.marketing.segment`, `_engagement_domain`) und
`odoo_addons/openbeatz_event_marketing/models/engagement.py`
(`openbeatz.marketing.event.engagement`).

| ID  | Filter                                          | Definition                                                                                                                          | Quellattribute                                                                               | Quelle  | Verfügbarkeit                                                                                                                              | Lücke                                                                             |
| --- | ----------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------- |
| B01 | `engagement_type = purchase`                    | Kontakt hat einen Kauf-Engagement-Datensatz.                                                                                        | TP-Auftrag `paid = true`, `sso_user_id`                                                      | TP      | vorhanden, aber für OB26 faktisch leer (0 SSO-IDs)                                                                                         | Kundenschlüssel ohne SSO (IR).                                                    |
| B02 | `engagement_type = cancellation`                | Storno-Engagement.                                                                                                                  | TP `cancellations` (127 in OB26: Ticket/deactivate 124, ShopOrder/refund 2, Ticket/refund 1) | TP      | fehlt in der Odoo-Projektion                                                                                                               | Mapping fehlt in `ticketpay-to-odoo`.                                             |
| B03 | `engagement_type = check_in`                    | Check-in-Engagement.                                                                                                                | TP `checked_in`, GET `TicketScan`                                                            | TP, GET | fehlt in der Projektion                                                                                                                    | Mapping und Kundenschlüssel fehlen.                                               |
| B04 | `engagement_type = event_started / event_ended` | Lebenszyklus der Veranstaltung.                                                                                                     | Event-Start/-Ende                                                                            | TP, GET | fehlt in der Projektion                                                                                                                    | kanonisches Event (Abschnitt 3).                                                  |
| B05 | `engagement_type = product`                     | Produktaktivität.                                                                                                                   | Produkt je Kauf                                                                              | TP, GET | fehlt in der Projektion                                                                                                                    | kanonischer Artikel (Abschnitt 4).                                                |
| B06 | `event_id`                                      | Einschränkung auf ein Odoo-Event.                                                                                                   | Event-Identität                                                                              | TP, GET | vorhanden, aber je Quelle ein eigenes Odoo-Event möglich (`get-to-odoo` und `ticketpay-to-odoo` binden jeweils eigene External Identities) | Kanonische Event-Referenz (50024) muss genau ein Odoo-Event je Edition festlegen. |
| B07 | `product_id`                                    | Einschränkung auf ein Produkt.                                                                                                      | Produkt-Identität                                                                            | TP, GET | vorhanden (Einzelprodukt)                                                                                                                  | Keine Kategorien/Gruppen; ein Segment „alle Camper“ bräuchte alle Varianten.      |
| B08 | `minimum_revenue`, `occurred_since/until`       | Umsatz je Engagement und Zeitraum.                                                                                                  | Betrag, Zeitpunkt                                                                            | TP      | vorhanden                                                                                                                                  | Kein kumulierter Kundenumsatz, kein Cashless-Umsatz.                              |
| B09 | Kampagnen-Kanal/-Zweck-Gate                     | `openbeatz.marketing.campaign` prüft `is_sendable(partner, channel, purpose)` beim Vorbereiten, Beanspruchen und Versenden.         | Consent-Ledger, Suppression                                                                  | ODOO    | vorhanden                                                                                                                                  | keine.                                                                            |
| B10 | Profilzähler am Kontakt                         | `res_partner.py` im Workspace-Addon: `newsletter_sendable`, Zähler für Consent, Suppression, Engagements, Zustellungen, Identitäten | Odoo-intern                                                                                  | ODOO    | vorhanden                                                                                                                                  | Keine fachlichen Kennzahlen (Festivals, RFM usw.).                                |

### 1.4 Gruppe C – fachliche Kundenmerkmale und Segmentbasen

Belegwerte aus `tpstore`/`getstore` (OB26, aggregiert). „Rolle“: K = Käufer (bestellende
Person), I = Ticketinhaber, C = Chip-Nutzer.

| ID  | Merkmal                                                                                 | Fundstelle / Bedarf                                                                                                  | Definition (Vorschlag)                                                                                                                     | Quellattribute                                                                                                                                               | Quelle       | Verfügbarkeit                                  | Lücke / Beleg aus den Daten                                                                                                                                                                                              |
| --- | --------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------ | ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| C01 | Erstkauf, Letztkauf                                                                     | Research „RFM-Analyse“; Auftrag                                                                                      | Zeitpunkt des ersten/letzten bezahlten Hauptauftrags (Kanal `shop`, `manager`; Folgeaufträge `addon` zählen zum Elternauftrag).            | `tp_shop_order.source_created_at`, `paid`, `channel`, `parent_order_source_id`                                                                               | TP           | ableitbar nach IR                              | 26.068 von 29.710 Aufträgen bezahlt; 2.358 Aufträge mit Elternauftrag.                                                                                                                                                   |
| C02 | Anzahl Festivals (gekauft / besucht)                                                    | Research „Ticketbasierte Trigger“; Auftrag                                                                           | Anzahl Editionen mit bezahltem Ticket (gekauft) bzw. mit Check-in (besucht).                                                               | Auftrag→Event, Ticket-Check-in, GET-TicketScan                                                                                                               | TP, GET      | ableitbar nach IR und nach historischem Import | Nur OB26 im Store (B4).                                                                                                                                                                                                  |
| C03 | Recency / Frequency / Monetary                                                          | Research „RFM-Analyse“                                                                                               | siehe 2.4                                                                                                                                  | C01, C02, C04, C05                                                                                                                                           | TP, GET      | ableitbar nach IR                              | Job fehlt.                                                                                                                                                                                                               |
| C04 | Umsatz Ticket (brutto, netto nach Storno, Gebühren getrennt)                            | Research „Ticketbasierte Trigger“ („Umsatz“); Parity „Attribution“ („do not infer revenue from product list prices“) | Summe `amount_cents` bezahlter Aufträge abzüglich Erstattungen (TP-Transaktion `Refund`, 50 Stück); Gebühren (`tp_fee`) separat.           | Auftrag, Transaktion, Gebühr                                                                                                                                 | TP           | ableitbar nach IR                              | Nicht aus Listenpreisen ableiten.                                                                                                                                                                                        |
| C05 | Umsatz Gastro/Cashless (Credits, Top-up, Auszahlung, Pfand)                             | Auftrag; Datenmodell „Konsistenzregeln“ Nr. 5                                                                        | Summe Positionen `SellProduct` je Chip-Session nach Artikelkategorie; Top-up und Pfand getrennt; Credits erst nach Normalisierung in Cent. | `get_transaction`, `get_transaction_item`, Tag-Session, Brücke K2–K4                                                                                         | GET          | ableitbar nach IR und Brücke                   | Viele Positionen haben `item_currency_value_gross = 0` (Zahlung in Credits); Normalisierung Credits→Cent fehlt.                                                                                                          |
| C06 | Check-in-Quote                                                                          | Research „Ticketbasierte Trigger“                                                                                    | eingecheckte eigene Tickets / gültige eigene Tickets (Rolle I), zusätzlich Käufer-Sicht (Rolle K).                                         | TP `checked_in`, GET `TicketScan`                                                                                                                            | TP, GET      | ableitbar                                      | TP: 46.277 von 53.888 `checked_in`; `checked_in_at` fehlt (B7); GET: 50.187 TicketScan.                                                                                                                                  |
| C07 | Frühbucher                                                                              | Auftrag                                                                                                              | Erstauftrag der Edition ≤ N Tage nach Vorverkaufsstart **oder** gekaufte Preisstufe ≤ k.                                                   | Auftragsdatum, Vorverkaufsstart, Preisstufe aus Produktname                                                                                                  | TP           | ableitbar                                      | OB26: Vorverkauf ab 29.07.2025 (4.334 Aufträge im Juli 2025); Tickets je Preisstufe: 1 → 7.123, 2 → 5.523, 3 → 3.971, 4 → 2.995, 5 → 4.603, 6 → 5.279, 7 → 5.241, 8 → 5.371, 9 → 2.027, 10 → 1.422, ohne Stufe → 10.333. |
| C08 | Gruppenbesteller                                                                        | Auftrag                                                                                                              | größte Ticketanzahl in einem Auftrag ≥ 4 (Grenze Fachbereich).                                                                             | Tickets je Auftrag                                                                                                                                           | TP           | ableitbar nach IR                              | Aufträge mit 1 Ticket: 13.492; 2: 10.106; 3–4: 3.288; 5–9: 970; 10+: 182 (2.776 Tickets); 1.672 Aufträge ohne Ticket (Zusatz-/Gebührenaufträge).                                                                         |
| C09 | Bevorzugte Artikelkategorien                                                            | Auftrag; Research „Ticketbasierte Trigger“ („Produkt“)                                                               | Kategorie mit dem höchsten Anteil an Menge/Umsatz je Kunde, plus Flags (VIP, Camping, Tagesticket, Schließfach, Erlebnis).                 | Artikelkategorie (Abschnitt 4)                                                                                                                               | TP, GET      | ableitbar nach Artikel-Mapping                 | Kategorien heute nur als TP-Artikelgruppe (19 Gruppen) und GET-Buchungskategorie.                                                                                                                                        |
| C10 | VIP-Gast                                                                                | Auftrag                                                                                                              | mindestens ein Ticket aus VIP-Kategorien je Edition.                                                                                       | Artikelkategorie                                                                                                                                             | TP           | ableitbar                                      | VIP WEEKEND 1.527, VIP DAY 524, VIP TWO DAYS 129, VIP UPGRADE OPTIONEN 51 Tickets.                                                                                                                                       |
| C11 | Camper                                                                                  | Auftrag                                                                                                              | Camping-Kategorie gekauft oder gehalten.                                                                                                   | Artikelkategorie                                                                                                                                             | TP           | ableitbar                                      | CAMPING OPTIONEN 11.045, EASY CAMPING 178, DELUXE CAMPING 34, PICK UP 36 Tickets.                                                                                                                                        |
| C12 | Tagesgast / Tagesticket-Tage                                                            | Auftrag                                                                                                              | nur Tagestickets; welche Tage.                                                                                                             | Artikelmerkmal „Tag“                                                                                                                                         | TP, GET      | ableitbar                                      | DAY TICKETS 16.793, TWO DAYS 1.136 Tickets.                                                                                                                                                                              |
| C13 | Kanal (Shop, Manager/Backoffice, Add-on, Umpersonalisierung, Weiterverkauf, Tageskasse) | Auftrag                                                                                                              | Kanal des Auftrags bzw. Tageskassen-Produkt.                                                                                               | `tp_shop_order.channel`, Produktname „(Tageskasse)“                                                                                                          | TP           | ableitbar                                      | `shop` 21.386, `manager` 3.707, `addon` 2.358, `personalization_payment` 1.522, `resale_payment` 737.                                                                                                                    |
| C14 | Zahlart                                                                                 | Auftrag (Kanal/Kampagne/Gutschein)                                                                                   | häufigste Zahlart je Kunde.                                                                                                                | `tp_shop_order.payment_method_code` (primär, für OB22–OB25 die einzige Quelle); Beschriftung aus `tp_transaction.payment_method_label`/`payment_method_code` | TP           | ableitbar nach IR                              | Stripe Kreditkarte 8.095, Klarna Pay Later 3.774, Klarna Pay Now 2.260, SEPA 1.546, Klarna Pay over time 747, Vorkasse 4.                                                                                                |
| C15 | Kampagne je Kunde                                                                       | Auftrag; Research T6                                                                                                 | Auftrag entstand über Kampagne X.                                                                                                          | Kampagnen-Referenz am Auftrag                                                                                                                                | TP, ODOO     | fehlt                                          | TP liefert nur Aggregat (9 Kampagnen, z. B. „Corporate Benefits“ 8.465 Klicks/664 Verkäufe). Odoo-Tracking nur für künftige Links.                                                                                       |
| C16 | Gutschein gekauft / eingelöst                                                           | Auftrag                                                                                                              | Kauf: Auftrag mit Gebühr `voucher_fee`; Einlösung: fehlt.                                                                                  | `tp_fee.fee_type`, Gutschein-Referenz                                                                                                                        | TP           | Kauf ableitbar; Einlösung fehlt                | 94 Aufträge mit `voucher_fee`; 98 Gutscheine (96 `initialized`, 2 `deactivated`) ohne Auftragsbezug.                                                                                                                     |
| C17 | Freikarte / Gästeliste / Gewinnspiel / Akkreditierung                                   | Auftrag; Ticket-Workflow „Erlöspositionen“                                                                           | Ticket aus FREE TICKETS, Status `invited`, GET-Akkreditierung.                                                                             | Artikelkategorie, Ticketstatus, GET-Tickettyp                                                                                                                | TP, GET      | ableitbar                                      | FREE TICKETS 5.605 Tickets; Ticketstatus `invited` 5.420; GET-Zugänge ohne TicketPAY-Herkunft (Crew, Artist, Influencer, Worker, Händler-/Personalzugänge) 141 Tickets (84 ohne `sourceName`, 57 manuell angelegt).      |
| C18 | Premium-Ticket, Geschenkverpackung, Postversand                                         | Auftrag                                                                                                              | Gebühren- bzw. Tickettyp am Auftrag.                                                                                                       | `tp_ticket.ticket_type`, `tp_fee.fee_type`                                                                                                                   | TP           | ableitbar nach IR                              | `premium_ticket` 5.887 Tickets; Druckgebühr Premiumticket in 2.777 Aufträgen; Geschenkverpackung 220 Aufträge; Versand DE 2.751, EU 16, außerhalb EU 10 Aufträge.                                                        |
| C19 | Umpersonalisierung / Weiterverkauf (Inhaber ≠ Käufer)                                   | Ticket-Workflow „Kunden und personenbezogene Daten“ Nr. 2                                                            | Ticket wurde umpersonalisiert oder weiterverkauft; Rolle I ohne Kauf.                                                                      | Ticketstatus `repersonalized`, Gebühren                                                                                                                      | TP           | ableitbar (Ticket), Personenbezug nach IR      | Status `repersonalized` 1.495 Tickets; Umpersonalisierungsgebühr 1.820 Aufträge; Weiterverkaufsgebühr 737 Aufträge.                                                                                                      |
| C20 | Land                                                                                    | Auftrag (Region)                                                                                                     | Land der Zahlung bzw. Anschrift.                                                                                                           | `tp_transaction.country`; Anschrift-Land (API)                                                                                                               | TP, GET      | ableitbar (Zahlungsland je Auftrag)            | DE 16.067, AT 118, CH 110, FR 30, weitere 24 Länder mit ≤ 17.                                                                                                                                                            |
| C21 | Region / PLZ-Gebiet                                                                     | Auftrag                                                                                                              | PLZ-Leitregion (2 Stellen) → Bundesland, Entfernungsband zum Veranstaltungsort.                                                            | PLZ (Käufer TP, Inhaber GET `zipCode`)                                                                                                                       | TP, GET      | fehlt (Quelle da)                              | Loader verwirft Anschriften (B2).                                                                                                                                                                                        |
| C22 | Altersgruppe                                                                            | Auftrag                                                                                                              | Altersband am Eventstart aus Geburtsdatum.                                                                                                 | TP Geburtsdatum (laut Schema-Check), GET `dateOfBirth` (Tag-Zuordnung)                                                                                       | TP, GET      | fehlt (Quelle da)                              | Loader verwirft Geburtsdatum; nur Band speichern, nie das Datum.                                                                                                                                                         |
| C23 | Geschlecht                                                                              | Auftrag                                                                                                              | Code F/M/D/U aus Quellwert, **nie** aus dem Vornamen geschätzt.                                                                            | GET `gender` (Ticket, Tag-Zuordnung; Enum `Unknown/Female/Male/Various`, laut Client auch weitere Werte); TP-Feld zu bestätigen                              | GET, TP      | fehlt (Quelle da)                              | Loader verwirft.                                                                                                                                                                                                         |
| C24 | Cashless-Verhalten (Top-up-Höhe, Auszahlung, Pfand, Bier vs. Spirituosen, Merch)        | Auftrag                                                                                                              | Kennzahlen je Kategorie aus GET-Positionen.                                                                                                | GET-Positionen, Buchungskategorie                                                                                                                            | GET          | ableitbar nach Brücke und IR                   | Top-up-Produkte „TopUp 10/20/30/50/80/100/(custom)“; Pfandartikel (Becher, PET, Bierkrug, Zeltkaution).                                                                                                                  |
| C25 | Parken                                                                                  | Auftrag                                                                                                              | Parkartikel gekauft.                                                                                                                       | GET-Positionen „Weekend Parking“, „Day Parking“                                                                                                              | GET          | ableitbar                                      | „Weekend Parking“ 4.294, „Day Parking“ 1.199 Positionen (Zwischenstand).                                                                                                                                                 |
| C26 | Newsletter-/Kanal-Erreichbarkeit                                                        | Ticket-Workflow Nr. 3 („Newsletter-Einwilligung nie aus einem Kauf … ableiten“)                                      | siehe A17                                                                                                                                  | Consent-Ledger                                                                                                                                               | ODOO         | vorhanden in Odoo                              | Store-Projektion 50013.                                                                                                                                                                                                  |
| C27 | SSO-Konto vorhanden                                                                     | Datenmodell K1; Auftrag                                                                                              | Debitor hat eine SSO-Identität.                                                                                                            | `sub` (OIDC `subject`), `email`, `emailVerified`                                                                                                             | SSO          | fehlt                                          | 0 von 29.710 OB26-Aufträgen mit SSO-ID; nachträgliche Zuordnung über IR.                                                                                                                                                 |
| C28 | Datenschutzsperre / Widerspruch Profiling                                               | Research T7                                                                                                          | Kunde widerspricht Profiling oder ist gesperrt.                                                                                            | Datenschutzvorgang                                                                                                                                           | ODOO/manuell | fehlt                                          | 50014.                                                                                                                                                                                                                   |

---

## 2. Ausbau des Kunden (Debitor)

### 2.1 Nummernvergabe

Belegt laut `docs/openbeatz-unified-data-model.md` („Tabellenkatalog“) und Repo-Suche
nach 500xx: 50000–50004, 50010, 50011, 50020, 50030–50032, 50040, 50100–50102,
50110, 50111, 50120, 50121, 50200–50203. Keine weiteren Nummern im Repo vergeben.

Neu vergeben in diesem Plan:

| Bereich             | Nummern     | Verwendung                                                                                                                     |
| ------------------- | ----------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Einrichtung         | 50005–50009 | Verarbeitungszweck, Merkmaldefinition, Kennzahlen-Berechnungsversion, Berechnungslauf, PLZ-Gebiet                              |
| Debitor             | 50012–50017 | Merkmalposten, Consent-Projektion, Datenschutzvorgang, Kennzahlen-Snapshot, Festivalstatistik, Festival-Kategoriestatistik     |
| Identitätsauflösung | 50018–50019 | **umgesetzt** (Migration `0006`): Match-Kandidat `ob_identity_edge`, Zusammenführungsposten `ob_customer_merge_log`            |
| Identitätsauflösung | 50061–50066 | **umgesetzt** (Migration `0006`): Beobachtung, Schlüssel, Schlüsselstatistik, Cannot-Link, Cluster, Clustermitglied            |
| Veranstaltung       | 50021–50024 | Festival (Reihe), Veranstaltungsort, Veranstaltungstag, Veranstaltungsreferenz                                                 |
| Artikel             | 50033–50038 | Artikelkategorie, Artikelmerkmal, Artikelmerkmalzuordnung, Artikelzuordnungsregel, Artikel-Prüfposten, Quellkategoriezuordnung |
| Segmente            | 50050–50054 | Segmentkopf, Segmentregelzeile, Segmentzugehörigkeitsposten, Segmentexportposten, Segmentfeldkatalog                           |

Der Artikelplan (`docs/openbeatz-article-structure-plan.md`) belegt zusätzlich 50039, 50041–50046 und 50055–50060.

Danach frei: 50025–50029, 50047–50049, 50067–50099, 50103–50109, 50112–50119,
50122–50199.

### 2.2 Grundsätze für den Kunden

1. **Pseudonymes Profil:** 50010 enthält keinen Klarnamen. `display_name` wird für Personen
   auf einen neutralen Wert gesetzt (z. B. „Debitor KU-000123“); Organisationen (GET-Firmen)
   dürfen ihren Firmennamen behalten.
2. **Rollen trennen:** Käufer (TicketPAY-Auftrag), Ticketinhaber (TicketPAY-Ticket,
   GET-Ticket), Chip-Nutzer (GET-Tag-Zuordnung) und SSO-Konto sind unterschiedliche Rollen.
   Ein Debitor kann alle Rollen haben; die Identitätsauflösung entscheidet, ob Rollen zu
   einer Person gehören. Kennzahlen weisen die Rolle aus.
3. **Merkmale als Posten, Kennzahlen als Snapshot:** Beobachtete Merkmale (Altersband,
   Geschlecht, PLZ-Gebiet, Land, Sprache) werden als unveränderliche Merkmalposten mit
   Quelle und Zeitpunkt geführt. Berechnete Kennzahlen sind Snapshots je Stichtag und
   Berechnungsversion. Nichts wird überschrieben.
4. **Zweckbindung technisch erzwungen:** Jede Merkmaldefinition und jedes Segmentfeld hat
   einen Zweck (50005). Ein Segment darf nur Felder verwenden, die sein Zweck erlaubt
   (Prüfung per Trigger beim Freigeben).
5. **Odoo ist Master für Kontakt und Consent:** Der Store importiert Consent nur als
   Projektion und exportiert Segmentzugehörigkeiten; Odoo entscheidet über den Versand.

### 2.3 Tabellen

Alle Tabellen folgen den Konventionen des `openbeatz-store`: `row_id uuid`, `tenant_key`,
`UNIQUE (tenant_key, row_id)`, zusammengesetzte Fremdschlüssel über `tenant_key`,
`mapping_version`, `FORCE ROW LEVEL SECURITY` mit Policy `tenant_isolation`, Text-Enums per
`CHECK`, Hash-Felder per `CHECK (… ~ '^[a-f0-9]{64}$')`, Posten append-only per Trigger
(Muster `reject_posting_mutation`).

#### 50005 OB Processing Purpose (Verarbeitungszweck) – `openbeatz.ob_processing_purpose`

| Feld                                              | Typ                         | Beschreibung                                                                                                       |
| ------------------------------------------------- | --------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `purpose_code`                                    | code20, PK mit `tenant_key` | z. B. `FIN_RECON`, `EVENT_OPS`, `ANALYTICS_AGG`, `MKT_SEGMENT`, `MKT_PERSONAL`, `SUPPORT`                          |
| `description`                                     | text                        | Beschreibung                                                                                                       |
| `legal_basis`                                     | option                      | `contract` (Art. 6 Abs. 1 lit. b), `legal_obligation` (lit. c), `legitimate_interest` (lit. f), `consent` (lit. a) |
| `odoo_consent_purpose`                            | text, null                  | Odoo-Zweck im Consent-Ledger (z. B. `newsletter`), wenn Versand an Consent gebunden ist                            |
| `profiling`                                       | boolean                     | Zweck umfasst Profiling (Art. 4 Nr. 4, Widerspruch Art. 21)                                                        |
| `retention_days`                                  | integer                     | Aufbewahrung der unter diesem Zweck gespeicherten Merkmale/Kennzahlen                                              |
| `min_age_years`                                   | integer, null               | Mindestalter für Einbezug (z. B. 16 für Marketing; siehe F-P4)                                                     |
| `status`                                          | option                      | `draft`, `approved`, `retired`; `approved` nur mit `approval_evidence`                                             |
| `approved_by`, `approved_at`, `approval_evidence` | text, timestamptz, text     | Freigabe durch Datenschutz/Fachbereich                                                                             |

#### 50006 OB Customer Attribute Definition (Merkmaldefinition) – `openbeatz.ob_customer_attribute_def`

| Feld                | Typ        | Beschreibung                                                                                                            |
| ------------------- | ---------- | ----------------------------------------------------------------------------------------------------------------------- |
| `attribute_code`    | code20, PK | `AGE_BAND`, `GENDER`, `POSTAL_AREA2`, `COUNTRY`, `LANGUAGE`, `SSO_ACCOUNT`, `LEAD_SOURCE`                               |
| `caption`           | text       | Beschriftung                                                                                                            |
| `value_type`        | option     | `code`, `integer`, `decimal`, `date`, `boolean`                                                                         |
| `allowed_values`    | text[]     | Werteliste für `code` (z. B. `AGE_BAND`: `U16`, `16-17`, `18-20`, `21-24`, `25-29`, `30-34`, `35-44`, `45+`, `UNKNOWN`) |
| `purpose_code`      | FK 50005   | Zweck                                                                                                                   |
| `sensitivity`       | option     | `low`, `quasi_identifier`, `restricted`                                                                                 |
| `coarsening_rule`   | text       | fachliche Regel, z. B. „Altersband am Eventstart; Geburtsdatum wird nicht gespeichert“                                  |
| `source_precedence` | text[]     | Rangfolge bei widersprüchlichen Quellen, z. B. `{sso_profile, ticketpay_buyer, get_holder, get_chip_user}`              |
| `retention_days`    | integer    | überschreibt 50005, wenn kürzer                                                                                         |
| `status`            | option     | `draft`, `approved`, `retired`                                                                                          |

#### 50007 OB KPI Calculation Version (Kennzahlen-Berechnungsversion) – `openbeatz_analytics.ob_kpi_calc_version`

| Feld                                              | Typ                                                                                   | Beschreibung                                                 |
| ------------------------------------------------- | ------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| `calc_version_code`                               | code20, PK                                                                            | z. B. `KPI-2026.1`                                           |
| `description`                                     | text                                                                                  | Änderungsbeschreibung                                        |
| `recency_basis`                                   | option                                                                                | `last_paid_order`, `last_attended_edition`                   |
| `recency_thresholds`                              | integer[5]                                                                            | Grenzen in Tagen oder Editionen für R-Score 5…1              |
| `frequency_basis`                                 | option                                                                                | `editions_purchased`, `editions_attended`, `orders`          |
| `frequency_thresholds`                            | integer[5]                                                                            | Grenzen für F-Score                                          |
| `monetary_basis`                                  | option                                                                                | `ticket_net`, `ticket_net_plus_cashless`                     |
| `monetary_window_editions`                        | integer                                                                               | z. B. 3 Editionen                                            |
| `monetary_thresholds_cents`                       | bigint[5]                                                                             | Grenzen für M-Score                                          |
| `early_bird_days_after_presale_start`             | integer                                                                               | z. B. 60                                                     |
| `early_bird_max_price_tier`                       | integer                                                                               | z. B. 2                                                      |
| `group_min_tickets`                               | integer                                                                               | z. B. 4                                                      |
| `age_band_scheme`                                 | code20                                                                                | Verweis auf die Altersband-Werteliste                        |
| `rfm_segment_map`                                 | eigene Zeilentabelle `ob_kpi_calc_version_rfm_map` (Version, RFM-Muster, Segmentcode) | z. B. `5[45][45]` → `CHAMPION`                               |
| `status`                                          | option                                                                                | `draft`, `approved`, `retired`; Snapshots nur mit `approved` |
| `approved_by`, `approved_at`, `approval_evidence` |                                                                                       | Freigabe                                                     |

Feste Grenzwerte statt Quantilen: Ein Score bleibt dadurch zwischen Läufen vergleichbar und
aus Rohdaten erklärbar (Research, Backlog P2 „RFM und Spezialanalytik“, Abnahme).

#### 50008 OB Calculation Run (Berechnungslauf) – `openbeatz_sync.ob_calc_run`

| Feld                                        | Typ                                                             | Beschreibung                                                                                                                                                                             |
| ------------------------------------------- | --------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `row_id`                                    | uuid                                                            |                                                                                                                                                                                          |
| `job_code`                                  | option                                                          | `event_mapping`, `item_mapping`, `customer_attributes`, `customer_event_stats`, `customer_kpi`, `segment_eval`, `segment_export`, `consent_import`, `privacy_execute`, `retention_purge` |
| `as_of`                                     | timestamptz                                                     | fachlicher Stichtag                                                                                                                                                                      |
| `calc_version_code`                         | FK 50007, null                                                  | nur für Kennzahlenjobs                                                                                                                                                                   |
| `input_import_run_row_ids`                  | uuid[]                                                          | verarbeitete, veröffentlichte Importläufe (50004)                                                                                                                                        |
| `fence`                                     | bigint                                                          | Fencing-Token wie in `ob_import_run`                                                                                                                                                     |
| `status`                                    | option                                                          | `running`, `published`, `failed`, `superseded`                                                                                                                                           |
| `started_at`, `finished_at`, `published_at` | timestamptz                                                     | gleiche Zustandsregeln wie `ob_import_run`                                                                                                                                               |
| `row_counts`                                | integer-Spalten je Ergebnis (`inserted`, `unchanged`, `review`) | nur Zahlen, keine Schlüssel                                                                                                                                                              |
| `error_code`                                | text                                                            | ohne personenbezogene Inhalte                                                                                                                                                            |

#### 50009 OB Postal Area (PLZ-Gebiet) – `openbeatz.ob_postal_area`

Referenzdaten, keine Personendaten: `country_code`, `postal_area2` (zweistellige Leitregion),
`state_code` (Bundesland/Kanton), `region_label`, `distance_band_km` zum Standard-Veranstaltungsort
(aus 50022), `source_reference` (Lizenz/Herkunft der Referenzdaten), `valid_from`/`valid_to`.

#### 50010 OB Customer (Debitor) – Erweiterung von `openbeatz.ob_customer`

| Feld                            | Änderung                                                                                             |
| ------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `customer_kind`                 | bleibt `person`, `organization`, `unknown`                                                           |
| `status`                        | erweitert um `restricted` (Einschränkung Art. 18) und `erased` (Löschung ausgeführt)                 |
| `privacy_blocked`               | neu, boolean; `true` bei `restricted`/`erased` oder Widerspruch Profiling                            |
| `profiling_objection_at`        | neu, timestamptz, null                                                                               |
| `first_seen_at`, `last_seen_at` | neu, aus Belegen abgeleitet (Job)                                                                    |
| `identity_confidence`           | neu, option `verified`, `probable`, `single_source` – gesetzt von der Identitätsauflösung            |
| `source_of_truth`               | erweitert um `sso`, `odoo`                                                                           |
| `display_name`                  | Regel: bei Personen neutraler Wert (Check per Trigger: kein `@`, keine Ziffernfolge mit ≥ 6 Stellen) |

#### 50011 OB Customer Identity (Debitoridentität) – Schnittstelle zur Identitätsauflösung

Wird vom IR-Workflow geliefert. Für diesen Plan werden nur folgende Eigenschaften vorausgesetzt:

- Identitätstypen mindestens `SSO_USER`, `EMAIL_HMAC`, `PHONE_HMAC`, `NAME_DOB_HMAC`,
  `ODOO_PARTNER`, `GET_COMPANY`; `identity_hmac` UK je `tenant_key`, Typ;
- `key_version` für HMAC-Schlüsselrotation;
- `attach_method` (`source_verified`, `rule_verified`, `manual_verified`, `sso_login_verified_email`) und `evidence_reference`;
- Gültigkeit (`valid_from`, `superseded_at`) und Zusammenführungsposten (50018/50019);
- für die nachträgliche SSO-Ergänzung: eine SSO-Identität wird einem bestehenden Debitor
  zugeordnet, sobald der IR-Workflow einen sicheren Treffer liefert (z. B. SSO-Login mit
  `emailVerified = true` und gleicher E-Mail-HMAC).

Der Debitor-Kennzahlenjob liest nur `v_customer_identity_current` und die Verknüpfungen
Beleg → Debitor (50002 bzw. `customer_row_id` in den Belegen 50100/50110/50111).

#### 50012 OB Customer Attribute Entry (Merkmalposten) – `openbeatz.ob_customer_attribute_entry`

Append-only.

| Feld                                                                   | Typ             | Beschreibung                                            |
| ---------------------------------------------------------------------- | --------------- | ------------------------------------------------------- |
| `entry_no`                                                             | bigint, Sequenz | Lfd. Nr.                                                |
| `customer_row_id`                                                      | FK 50010        |                                                         |
| `attribute_code`                                                       | FK 50006        |                                                         |
| `entry_type`                                                           | option          | `observed`, `cleared`, `correction`, `erased`           |
| `value_code` / `value_int` / `value_dec` / `value_date` / `value_bool` | typisiert       | genau ein Wert gesetzt, passend zu `value_type` (Check) |
| `source_system`                                                        | option          | `ticketpay`, `get`, `sso`, `odoo`, `manual`, `derived`  |
| `source_role`                                                          | option          | `buyer`, `holder`, `chip_user`, `profile`               |
| `source_record_row_id`                                                 | FK 50001, null  | Herkunftsdatensatz (HMAC-Ebene)                         |
| `event_row_id`                                                         | FK 50020, null  | Bezug z. B. „Altersband am Eventstart OB26“             |
| `observed_at`                                                          | timestamptz     | Quellzeitpunkt                                          |
| `calc_run_row_id`                                                      | FK 50008        | erzeugender Lauf                                        |
| `purpose_code`                                                         | FK 50005        | übernommen aus 50006, für Löschung                      |
| `retention_until`                                                      | date            | berechnet                                               |
| `reverses_entry_no`                                                    | bigint, null    | für `correction`/`cleared`                              |

Aktueller Wert: Sicht `openbeatz_analytics.v_customer_attribute_current` nimmt je Debitor und
Merkmal den jüngsten nicht aufgehobenen Posten der höchstrangigen Quelle
(`source_precedence`). Konflikte (z. B. zwei Geschlechtswerte aus verschiedenen Quellen)
werden in der Sicht `v_customer_attribute_conflict` gezeigt und nicht still aufgelöst.

#### 50013 OB Customer Consent Projection (Consent-Projektion) – `openbeatz.ob_customer_consent_projection`

Append-only; Import aus Odoo (`openbeatz.marketing.consent.ledger` und
`openbeatz.marketing.suppression`).

| Feld              | Typ         | Beschreibung                                            |
| ----------------- | ----------- | ------------------------------------------------------- |
| `entry_no`        | bigint      |                                                         |
| `customer_row_id` | FK 50010    | über Identität `ODOO_PARTNER`                           |
| `channel`         | option      | `email`, `sms`, `whatsapp`                              |
| `odoo_purpose`    | text        | z. B. `newsletter`                                      |
| `status`          | option      | `granted`, `denied`, `revoked`, `unknown`, `suppressed` |
| `evidence_status` | option      | `verified`, `legacy_unverified`                         |
| `odoo_changed_at` | timestamptz | Zeitpunkt im Ledger                                     |
| `odoo_reference`  | text        | Odoo-Datensatzreferenz (Modell + ID), keine Inhalte     |
| `calc_run_row_id` | FK 50008    |                                                         |

Sicht `v_customer_consent_current`: letzter Status je Kanal/Zweck. **Nur** für
Zielgruppen-Vorschau und Größenabschätzung. Der Export nach Odoo überträgt alle
Segmentmitglieder; Odoo filtert beim Vorbereiten, Beanspruchen und Versenden erneut
(`campaign.py`, `delivery_block_reason`).

#### 50014 OB Customer Privacy Request (Datenschutzvorgang) – `openbeatz.ob_privacy_request`

| Feld                                                 | Typ                       | Beschreibung                                                                                                                                |
| ---------------------------------------------------- | ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `request_no`                                         | code20, Nummernserie `DS` |                                                                                                                                             |
| `customer_row_id`                                    | FK 50010                  |                                                                                                                                             |
| `request_type`                                       | option                    | `access` (Art. 15), `rectification` (16), `erasure` (17), `restriction` (18), `objection_profiling` (21), `objection_marketing` (21 Abs. 2) |
| `scope`                                              | option                    | `marketing_profile`, `all_non_financial`                                                                                                    |
| `received_at`, `due_at`                              | timestamptz               | `due_at` = Eingang + 1 Monat (Art. 12 Abs. 3), verlängerbar mit Begründung                                                                  |
| `origin`                                             | option                    | `odoo`, `manual`, `sso`                                                                                                                     |
| `odoo_reference`                                     | text, null                |                                                                                                                                             |
| `status`                                             | option                    | `received`, `identity_verified`, `in_progress`, `completed`, `rejected`                                                                     |
| `executed_run_row_id`                                | FK 50008, null            | Lauf des Jobs `privacy_execute`                                                                                                             |
| `result_counts`                                      | integer-Spalten           | gelöschte Merkmalposten, Snapshots, Zugehörigkeiten, Identitäten, Verknüpfungen                                                             |
| `evidence_reference`, `completed_at`, `completed_by` |                           | Nachweis                                                                                                                                    |

#### 50015 OB Customer KPI Snapshot (Debitorenkennzahlen) – `openbeatz_analytics.ob_customer_kpi_snapshot`

Append-only; Schlüssel `(tenant_key, customer_row_id, as_of_date, calc_version_code)` unique.

| Feldgruppe   | Felder                                                                                                                                                                                                                                                                                                                                           |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Kopf         | `customer_row_id`, `as_of_date`, `calc_version_code`, `calc_run_row_id`, `identity_confidence` (Kopie), `data_coverage` (Flags: `has_ticketpay`, `has_get_ticket`, `has_chip`, `has_cashless_normalized`)                                                                                                                                        |
| Lebenszyklus | `first_paid_order_at`, `last_paid_order_at`, `first_edition_event_no`, `last_edition_event_no`, `editions_purchased_count`, `editions_attended_count`, `editions_purchased` (bigint[] der `event_no`), `consecutive_editions_attended`                                                                                                           |
| Ticket       | `orders_count`, `tickets_bought_count`, `tickets_held_count`, `ticket_gross_cents`, `ticket_refund_cents`, `ticket_net_cents`, `fee_cents`, `free_tickets_count`                                                                                                                                                                                 |
| Cashless     | `chip_sessions_count`, `pos_transactions_count`, `cashless_spend_credits`, `cashless_spend_cents` (null bis Normalisierung), `topup_cents`, `payout_cents`, `deposit_net_cents`                                                                                                                                                                  |
| Verhalten    | `checkin_rate_holder_pct`, `checkin_rate_buyer_pct`, `early_bird_flag`, `min_price_tier`, `avg_days_before_event`, `max_group_size`, `group_buyer_flag`, `vip_flag`, `camping_flag`, `day_ticket_only_flag`, `box_office_flag`, `premium_ticket_flag`, `gift_package_flag`, `voucher_purchase_flag`, `resale_seller_flag`, `repersonalized_flag` |
| Präferenzen  | `preferred_item_category_code` (FK 50033), `preferred_category_share_pct`, `top_categories` (code20[3]), `preferred_channel`, `preferred_payment_method`                                                                                                                                                                                         |
| Stamm        | `country_code`, `postal_area2`, `age_band`, `gender_code` (Kopie aus 50012 zum Stichtag)                                                                                                                                                                                                                                                         |
| RFM          | `recency_days`, `recency_editions`, `frequency_value`, `monetary_cents`, `r_score`, `f_score`, `m_score` (1–5), `rfm_code` (z. B. `545`), `rfm_segment_code`                                                                                                                                                                                     |
| Erklärung    | `explain_inputs` als **typisierte** Zählerspalten (`orders_considered`, `tickets_considered`, `positions_considered`, `excluded_test_event_rows`), keine freie JSON-Struktur (Research, Leitplanke „Keine freien JSON-Profile“)                                                                                                                  |
| Aufbewahrung | `retention_until`                                                                                                                                                                                                                                                                                                                                |

Sichten: `v_customer_kpi_latest` (jüngster Snapshot je Debitor und aktiver Version),
`v_customer_kpi_history` (Monatsultimo-Snapshots).

#### 50016 OB Customer Event Statistic (Debitor-Festivalstatistik) – `openbeatz_analytics.ob_customer_event_stat`

Ein Satz je Debitor, Festival-Edition und Berechnungslauf (append-only, aktuelle Sicht wie oben).

Felder: `customer_row_id`, `event_row_id`, `calc_run_row_id`, Rollen-Flags (`is_buyer`,
`is_holder`, `is_chip_user`, `is_accredited`), `orders_count`, `tickets_bought`,
`tickets_held`, `first_order_at`, `days_after_presale_start`, `days_before_event`,
`min_price_tier`, `price_tier_denominator`, `box_office`, `free_ticket`,
`ticket_gross_cents`, `ticket_refund_cents`, `fee_cents`, `checked_in`,
`checkin_days_count`, `first_checkin_at` (aus GET), `chip_sessions_count`,
`pos_transactions_count`, `cashless_spend_credits`, `cashless_spend_cents`, `topup_cents`,
`payout_cents`, `age_band_at_event`, `repersonalized_in`, `repersonalized_out`,
`resale_out`, `channel_primary`, `payment_method_primary`.

#### 50017 OB Customer Event Category Statistic (Festival-Kategoriestatistik) – `openbeatz_analytics.ob_customer_event_category_stat`

Ein Satz je Debitor, Edition, Artikelkategorie (50033) und Lauf: `quantity`,
`gross_cents`, `credits`, `positions_count`, `revenue_class` (siehe 4.2). Grundlage für
„bevorzugte Kategorien“ und Kategorie-Segmente, ohne JSON-Spalten.

### 2.4 Kennzahlen-Definitionen (Vorschlag, Freigabe durch Fachbereich)

| Kennzahl                    | Definition                                                                                                                                                                           | Quelle im Store |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------- |
| Bezahlter Hauptauftrag      | 50100 mit Quell-Status `approved` oder `free` und `paid = true`, Kanal ≠ `personalization_payment`, `resale_payment`; `addon`-Aufträge werden dem Elternauftrag zugerechnet          | 50100, 50102    |
| Erstkauf/Letztkauf          | min/max `order_date` bezahlter Hauptaufträge über alle nicht-Test-Editionen                                                                                                          | 50100           |
| Festivals gekauft           | Anzahl Editionen mit ≥ 1 bezahltem Ticket als Käufer                                                                                                                                 | 50016           |
| Festivals besucht           | Anzahl Editionen mit ≥ 1 Check-in als Inhaber (TP `checked_in` oder GET `TicketScan/Ok`)                                                                                             | 50016           |
| Ticketumsatz netto          | Σ Auftragsbeträge − Σ Erstattungen (TP-Transaktion `Refund`), Gebühren separat                                                                                                       | 50100, 50102    |
| Cashless-Ausgaben           | Σ Positionen `SellProduct` mit Erlösklasse `FNB_*`, `MERCH`, `SERVICE`, `PARKING` je Chip-Session; in Credits, in Cent erst nach Normalisierung                                      | 50120, 50121    |
| Top-up / Auszahlung / Pfand | Positionen `TopupProduct` bzw. Auszahlungs-/Pfandkategorien, getrennt, **kein Umsatz**                                                                                               | 50121, 50203    |
| Check-in-Quote Inhaber      | eingecheckte gehaltene Tickets / gehaltene gültige Tickets (Status nicht `deactivated`, `refunded`, `timedout`, `uninvited`)                                                         | 50110, 50111    |
| Frühbucher                  | erster bezahlter Auftrag der Edition ≤ `early_bird_days_after_presale_start` nach Vorverkaufsstart (50020 `presale_starts_at`) **oder** `min_price_tier ≤ early_bird_max_price_tier` | 50016           |
| Gruppenbesteller            | `max_group_size ≥ group_min_tickets` in einem Hauptauftrag                                                                                                                           | 50100, 50110    |
| Bevorzugte Kategorie        | Kategorie mit dem größten Anteil an `gross_cents + credits_normalized` der letzten `monetary_window_editions`; Gleichstand → höhere Menge                                            | 50017           |
| Recency                     | Tage zwischen `as_of` und letztem bezahlten Auftrag bzw. Anzahl Editionen seit letztem Besuch (Version)                                                                              | 50015           |
| Frequency                   | Editionen gekauft (Standard)                                                                                                                                                         | 50015           |
| Monetary                    | Ticketumsatz netto (+ Cashless, wenn normalisiert) der letzten n Editionen                                                                                                           | 50015           |
| RFM-Segment                 | Abbildung der Scores über `ob_kpi_calc_version_rfm_map`, z. B. `CHAMPION`, `LOYAL`, `NEW`, `AT_RISK`, `HIBERNATING`, `LOST`                                                          | 50015           |
| Altersband                  | Alter am Eventstart der jeweiligen Edition, Band laut 50006                                                                                                                          | 50012, 50016    |
| Region                      | `postal_area2` → 50009 (Bundesland, Entfernungsband)                                                                                                                                 | 50012, 50009    |

Testevents (50020 `event_kind = test`) und Akkreditierungen (Artikelkategorie
`ACCREDITATION`) gehen in keine Kennzahl ein; die ausgeschlossenen Zeilen werden in
`excluded_test_event_rows` gezählt.

### 2.5 Segmente als Daten

#### 50050 OB Segment Header (Segmentkopf) – `openbeatz.ob_segment_header`

| Feld                                                       | Typ                           | Beschreibung                                                   |
| ---------------------------------------------------------- | ----------------------------- | -------------------------------------------------------------- |
| `segment_code`                                             | code20                        | Schlüssel mit `version`                                        |
| `version`                                                  | integer                       | jede fachliche Änderung erzeugt eine neue Version              |
| `description`                                              | text                          |                                                                |
| `segment_type`                                             | option                        | `static` (manuelle Zugehörigkeit), `dynamic` (Regelauswertung) |
| `purpose_code`                                             | FK 50005                      | bestimmt erlaubte Felder                                       |
| `status`                                                   | option                        | `draft`, `approved`, `active`, `suspended`, `archived`         |
| `refresh_mode`                                             | option                        | `after_import`, `daily`, `manual`                              |
| `valid_from`, `valid_to`                                   | date                          | Lebensdauer des Segments                                       |
| `event_scope_default`                                      | option                        | `any`, `current_edition`, `last_n_editions`, `specific`        |
| `exclude_privacy_blocked`                                  | boolean, immer `true` (Check) |                                                                |
| `min_age_years`                                            | integer, null                 | überschreibt Zweck, nur strenger                               |
| `export_to_odoo`                                           | boolean                       |                                                                |
| `odoo_channel`, `odoo_purpose`                             | text                          | Zielkanal/-zweck der Kampagnen, informativ                     |
| `owner`, `approved_by`, `approved_at`, `approval_evidence` |                               | Freigabe                                                       |
| `min_export_size`                                          | integer                       | Mindestgröße für Zählausgaben in Berichten (z. B. 5)           |

Regeln: Ein `approved`/`active` Segment ist unveränderlich (Trigger); Änderungen nur über
neue Version. Freigabe prüft per Funktion `openbeatz.validate_segment_version()`, dass
jedes Regelfeld im Feldkatalog aktiv ist und der Zweck es erlaubt.

#### 50051 OB Segment Rule Line (Segmentregelzeile) – `openbeatz.ob_segment_rule_line`

| Feld                                 | Typ            | Beschreibung                                                                                                                |
| ------------------------------------ | -------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `segment_code`, `version`, `line_no` | PK             |                                                                                                                             |
| `group_no`                           | integer        | Zeilen gleicher Gruppe sind UND-verknüpft; Gruppen sind ODER-verknüpft (disjunktive Normalform, erklärbar)                  |
| `field_code`                         | FK 50054       |                                                                                                                             |
| `operator`                           | option         | `eq`, `ne`, `lt`, `le`, `gt`, `ge`, `between`, `in`, `not_in`, `is_true`, `is_false`, `exists`, `not_exists`, `within_days` |
| `value_1`, `value_2`                 | text           | typisiert geprüft gegen Feldtyp                                                                                             |
| `value_list`                         | text[]         | für `in`/`not_in`                                                                                                           |
| `event_scope`                        | option         | `inherit`, `any`, `specific`, `current_edition`, `last_n_editions`                                                          |
| `event_row_id`                       | FK 50020, null | bei `specific`                                                                                                              |
| `last_n`                             | integer, null  | bei `last_n_editions`                                                                                                       |
| `negate`                             | boolean        | Ausschlusszeile                                                                                                             |

#### 50052 OB Segment Membership Entry (Segmentzugehörigkeitsposten) – `openbeatz.ob_segment_membership_entry`

Append-only.

| Feld                      | Typ            | Beschreibung                                             |
| ------------------------- | -------------- | -------------------------------------------------------- |
| `entry_no`                | bigint         |                                                          |
| `segment_code`, `version` | FK 50050       |                                                          |
| `customer_row_id`         | FK 50010       |                                                          |
| `entry_type`              | option         | `join`, `leave`, `manual_add`, `manual_remove`, `erased` |
| `effective_at`            | timestamptz    | fachlicher Gültigkeitsbeginn des Zustands                |
| `calc_run_row_id`         | FK 50008, null | bei dynamischer Auswertung                               |
| `matched_groups`          | integer[]      | welche Regelgruppen gegriffen haben (Erklärbarkeit)      |
| `evidence_reference`      | text           | Pflicht bei `manual_*`                                   |

Sicht `v_segment_membership_interval`: `valid_from` = `effective_at` eines `join`/`manual_add`,
`valid_to` = `effective_at` des folgenden `leave`/`manual_remove`/`erased` (sonst offen).
Sicht `v_segment_member_current`: alle offenen Intervalle der aktiven Version.

#### 50053 OB Segment Export Entry (Segmentexportposten) – `openbeatz_sync.ob_segment_export_entry`

`segment_code`, `version`, `calc_run_row_id`, `target` (`odoo`), `audience_hash` (SHA-256
über sortierte Debitornummern), `member_count`, `added_count`, `removed_count`,
`odoo_run_reference`, `status` (`sent`, `accepted`, `rejected`, `partial`), `sent_at`.

#### 50054 OB Segment Field Catalog (Segmentfeldkatalog) – `openbeatz.ob_segment_field`

`field_code`, `caption`, `source_view` (nur Sichten in `openbeatz_analytics`), `column_name`,
`data_type`, `allowed_operators`, `event_scoped` (boolean), `attribute_code` (FK 50006, null),
`allowed_purpose_codes` (code20[]), `status`. Der Auswerter baut SQL ausschließlich aus
diesem Katalog (keine frei eingegebenen Ausdrücke, keine SQL-Injection).

Startkatalog: alle Kennzahlen aus 50015, Flags aus 50016, Kategorien aus 50017,
`AGE_BAND`, `GENDER`, `POSTAL_AREA2`, `STATE_CODE`, `DISTANCE_BAND`, `COUNTRY`,
`CONSENT_EMAIL_NEWSLETTER` (nur Vorschau), `SSO_ACCOUNT`, `IDENTITY_CONFIDENCE`.

#### Beispielsegmente (als Seed-Vorschläge, Freigabe durch Marketing)

| Code            | Typ       | Regel (Gruppen ODER, Zeilen UND)                                                       |
| --------------- | --------- | -------------------------------------------------------------------------------------- |
| `STAMMGAST`     | dynamisch | `editions_attended_count ≥ 3`                                                          |
| `RUECKGEW27`    | dynamisch | Gruppe 1: `checked_in` = wahr für Edition OB26 UND nicht `exists` Auftrag Edition OB27 |
| `FRUEHBUCH`     | dynamisch | `early_bird_flag` = wahr in `last_n_editions = 2`                                      |
| `GRUPPE`        | dynamisch | `max_group_size ≥ 5`                                                                   |
| `VIP`           | dynamisch | `vip_flag` = wahr in `last_n_editions = 2`                                             |
| `CAMPER`        | dynamisch | Kategorie `CAMPING*` exists in `current_edition`                                       |
| `NOSHOW`        | dynamisch | `tickets_held ≥ 1` UND `checked_in` = falsch für `specific` Edition                    |
| `CASHLESS-HI`   | dynamisch | `m_score ≥ 4` UND `has_cashless_normalized`                                            |
| `RFM-CHAMP`     | dynamisch | `rfm_segment_code = CHAMPION`                                                          |
| `REGION-BY`     | dynamisch | `state_code = BY`                                                                      |
| `GEWINNSPIEL26` | statisch  | manuelle Zugehörigkeit mit Nachweis (Importdatei-Referenz)                             |

### 2.6 Consent, Zweckbindung, Pseudonymisierung und Löschkonzept

**Pseudonymisierung.**

- Alle Identitätsschlüssel sind HMAC-SHA-256 mit mandantenspezifischem Schlüssel und
  Domänentrennung, wie `packages/source-store-loader/src/pseudonym.ts`
  (`${tenantKey}\0${domain}\0${value}`).
- Neue Domänen: `identity-email`, `identity-phone`, `identity-sso`, `identity-name-dob`,
  `identity-name-postal`. Sie verwenden einen **eigenen** Schlüssel
  (`OPENBEATZ_IDENTITY_HMAC_SECRET`, ≥ 32 Zeichen) mit `key_version`, getrennt vom
  Quell-HMAC-Schlüssel. Rotation: Doppelberechnung alter/neuer Version während eines
  Übergangslaufs, danach Löschen der alten Version.
- HMAC ist Pseudonymisierung (Art. 4 Nr. 5 DSGVO), keine Anonymisierung. Alle Tabellen mit
  HMAC oder Merkmalen bleiben personenbezogen: RLS, eigene Rollen, Zweck, Aufbewahrung.
- Klartext (E-Mail, Name, Geburtsdatum, Telefon, Anschrift) verlässt nie den Loader-Prozess.
  Der Loader berechnet HMACs und vergröberte Werte (Altersband, PLZ-2, Land, Geschlechtscode)
  im Speicher.

**Rollen.**

| Rolle                        | Rechte                                                                                                                     |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `openbeatz_profile_writer`   | Schreibt 50012, 50013, 50015–50017, 50052, 50053 über Jobs                                                                 |
| `openbeatz_segment_admin`    | Pflegt 50050, 50051, 50054 im Status `draft`; Freigabe über Funktion                                                       |
| `openbeatz_marketing_reader` | Liest nur Sichten ohne HMAC-Spalten (`v_customer_kpi_latest`, `v_segment_member_current` mit Debitornummer, Segmentgrößen) |
| `openbeatz_privacy_officer`  | Führt `openbeatz.execute_privacy_request(request_no)` aus                                                                  |

**Zweckbindung.** Jeder Merkmalposten erbt den Zweck seiner Definition; ein Segment kann nur
freigegeben werden, wenn alle Felder für seinen Zweck zugelassen sind. Zweck `MKT_SEGMENT`
mit Profiling benötigt eine Entscheidung der Datenschutzorganisation zur Rechtsgrundlage
(berechtigtes Interesse mit Widerspruchsmöglichkeit oder Einwilligung; offene Frage F-P1).
Der Widerspruch gegen Profiling (50014) setzt `profiling_objection_at` und schließt den
Debitor aus allen Segmenten mit `profiling = true` aus (hartes Filter im Auswerter).

**Löschkonzept.**

| Datenart                         | Aufbewahrung (Vorschlag)                                                       | Löschung                                                                                             |
| -------------------------------- | ------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------- |
| Merkmalposten 50012              | 36 Monate nach letzter Aktivität (letzter Kauf/Besuch), je Merkmal ggf. kürzer | Job `retention_purge` löscht über Sicherheitsfunktion (umgeht Append-only-Trigger nur mit Protokoll) |
| Kennzahlen-Snapshots 50015–50017 | letzter Snapshot plus Monatsultimo 24 Monate                                   | `retention_purge`                                                                                    |
| Segmentzugehörigkeit 50052       | 24 Monate nach Austritt                                                        | `retention_purge`                                                                                    |
| Consent-Projektion 50013         | solange der Debitor existiert; Master bleibt Odoo                              | mit Debitor                                                                                          |
| Identitäten 50011                | bis Löschung oder 36 Monate Inaktivität                                        | IR-Workflow                                                                                          |
| Belege/Posten 50100–50203        | 10 Jahre (§ 147 AO, § 257 HGB)                                                 | nicht gelöscht; nach Löschung des Debitors nur noch mit Tombstone verbunden                          |

Ablauf `execute_privacy_request` für `erasure` (Scope `all_non_financial`):

1. Identitäten 50011 des Debitors löschen (inkl. SSO- und E-Mail-HMAC).
2. Kunden-Quellverknüpfungen (50002) auf `rejected` setzen und neue Ableitungen sperren
   (Sperreintrag über die Quell-HMACs der betroffenen Belege, damit ein erneuter Import den
   Debitor nicht wieder aufbaut).
3. Merkmalposten, Snapshots, Festival- und Kategoriestatistiken löschen; Segmentposten
   `erased` schreiben und alle früheren Zugehörigkeitsposten löschen.
4. Debitor auf `status = erased`, `privacy_blocked = true`, neutralen `display_name` setzen
   (Tombstone). Posten behalten `customer_row_id` des Tombstones; ohne Identität und ohne
   Merkmale ist er nicht mehr einer Person zuordenbar.
5. Export einer „Leave“-Meldung nach Odoo und Rückmeldung an den Odoo-Datenschutzvorgang.
6. Ergebniszahlen in 50014 schreiben.

Auskunft (`access`) liefert einen Export aller Merkmale, Kennzahlen, Segmente und
Consent-Projektionen des Debitors (ohne HMAC-Werte) an den Odoo-Vorgang.

### 2.7 Berechnungsjobs

Neues Paket `packages/openbeatz-projector` (Name zur Entscheidung, F-T1) mit CLI
`openbeatz-projector run <job> [--as-of] [--calc-version]`. Jeder Job schreibt einen
Berechnungslauf 50008 mit Fence, ist idempotent (gleicher Input + gleiche Version →
keine neuen Posten) und läuft nur auf veröffentlichten Importläufen.

| Reihenfolge | Job                                     | Liest                               | Schreibt                                                | Takt                  |
| ----------- | --------------------------------------- | ----------------------------------- | ------------------------------------------------------- | --------------------- |
| 1           | `source_projection` (Voraussetzung, T2) | TicketPAY-/GET-Store                | 50001, 50004, Beobachtungen, Belege 50100–50121, Posten | nach jedem Quell-Load |
| 2           | `bridge_k2_k3` (Datenmodell-Schritt 5)  | Tickets, Tag-Zuordnungen            | 50003                                                   | nach 1                |
| 3           | `event_mapping`                         | 50020–50024, Quell-Events/-Projekte | 50002 (Event), Prüfposten                               | nach 1                |
| 4           | `item_mapping`                          | Regeln 50036, 50038, Quellartikel   | 50031, 50032, 50035, 50002 (Artikel), 50037             | nach 1                |
| 5           | Identitätsauflösung (Abhängigkeit)      | Quell-Identitätstabellen            | 50011, 50018/50019, Debitor-Verknüpfungen               | nach 1                |
| 6           | `customer_attributes`                   | Quell-Identitätstabellen, 50011     | 50012                                                   | nach 5                |
| 7           | `consent_import`                        | Odoo (Ingestion-Export)             | 50013                                                   | täglich               |
| 8           | `customer_event_stats`                  | Belege, Brücken, Artikelkategorien  | 50016, 50017                                            | nach 2, 4, 5          |
| 9           | `customer_kpi`                          | 50016, 50017, 50012, 50007          | 50015                                                   | nach 8                |
| 10          | `segment_eval`                          | Feldkatalog-Sichten, 50050/50051    | 50052                                                   | nach 9 bzw. täglich   |
| 11          | `segment_export`                        | 50052                               | 50053, Odoo                                             | nach 10               |
| 12          | `privacy_execute`                       | 50014                               | alle Kundentabellen                                     | stündlich/auf Anstoß  |
| 13          | `retention_purge`                       | Aufbewahrungsfristen                | Löschungen                                              | wöchentlich           |

---

## 3. Event-Mapping

### 3.1 Befund aus den Daten

TicketPAY (`ticketpay.tp_event`, Shop 11523 „Open Beatz Festival GmbH“):

| TicketPAY-Event | Name                         | Status   | Zeitraum          | Aufträge im Store              | Tickets | Produkte                                                 |
| --------------- | ---------------------------- | -------- | ----------------- | ------------------------------ | ------- | -------------------------------------------------------- |
| 33962           | Open Beatz Festival 2022     | occurred | 28.07.–31.07.2022 | 0                              | 0       | 0                                                        |
| 79556           | Open Beatz Festival 2023     | occurred | 27.07.–30.07.2023 | 0                              | 0       | 0                                                        |
| 108756          | Test Event                   | archived | 19.07.–20.07.2024 | 0                              | 0       | 0                                                        |
| 94978           | Open Beatz Festival 2024     | occurred | 26.07.–28.07.2024 | 0                              | 0       | 0                                                        |
| 109459          | Open Beatz Festival 2025     | occurred | 25.07.–27.07.2025 | 0                              | 0       | 0                                                        |
| 109885          | - Open Beatz Festival 2025 - | occurred | 25.07.–27.07.2025 | 0                              | 0       | 0                                                        |
| 118605          | Open Beatz Festival 2026     | occurred | 24.07.–26.07.2026 | 29.710 (29.07.2025–26.07.2026) | 53.888  | 206                                                      |
| 125447          | Open Beatz Festival 2027     | active   | 23.07.–25.07.2027 | 0                              | 0       | 0 (laut Produktkatalog-Dokument 330 Produkte in der API) |

Alle Events tragen `location_name = "Open Beatz Festival"`; ein Venue-Stamm existiert nicht.

GET (`get.get_project`): nur `110b2730-…` „Open Beatz Festival 2026“, Kurz-ID `AASI`,
Währungssymbol €, 24.07.–26.07.2026. `676af5b6-…` (OB25) ist nicht geladen.

Nachweis TicketPAY ↔ GET: 53.888 GET-Tickets mit `sourceName = "TicketpayNewApi_118605"`
(identisch zur TicketPAY-Ticketzahl). Weitere GET-Tickets: 84 ohne `sourceName`
(Händler- und Personalzugänge mit Typnamen „<Firma> Manager“), 57 manuell angelegt
(`sourceName` „Added …“), darunter ein als Test gekennzeichnetes Ticket.

Odoo (Dokumente): analytisches Konto `OB26-FESTIVAL`, Bereich `OB26-AREA-15 Einnahmen`,
Budget „Festivalbudget OB26 2026“ (`docs/odoo-ob26-product-catalog.md`,
`docs/odoo-ticketpay-ticket-sales-workflow.md`). Odoo-Events (`event.event`) entstehen heute
getrennt je Quelle über die Ingestion (`get-to-odoo.syncProject`,
`ticketpay-to-odoo.syncEvent`, jeweils eigene External Identity).

Analytics-Store: `analytics.tp_event_dim (source_system = 'ticketpay', source_id)`.

### 3.2 Zielmodell

```mermaid
erDiagram
  OB_FESTIVAL ||--o{ OB_EVENT : "Edition"
  OB_VENUE ||--o{ OB_EVENT : "findet statt in"
  OB_EVENT ||--o{ OB_EVENT_DAY : "hat Tage"
  OB_EVENT ||--o{ OB_EVENT_REFERENCE : "referenziert"
  OB_EVENT ||--o{ OB_EVENT_SOURCE_LINK : "Quellsatz (HMAC)"
  OB_EVENT ||--o{ OB_ITEM_VARIANT : "Variante je Edition"
```

#### 50021 OB Festival (Festival) – `openbeatz.ob_festival`

`festival_code` (code20, z. B. `OPENBEATZ`), `description`, `default_venue_code` (FK 50022),
`status`.

#### 50022 OB Venue (Veranstaltungsort) – `openbeatz.ob_venue`

`venue_code`, `description`, `address_line`, `postal_code`, `city`, `country_code`,
`latitude`, `longitude` (für Entfernungsbänder 50009), `source_reference`. Geschäftsadresse,
keine Personendaten; Pflege manuell (F-E4).

#### 50020 OB Event (Veranstaltung = Festival-Edition) – Erweiterung `openbeatz.ob_event`

| Feld                                   | Änderung                                                                                           |
| -------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `festival_code`                        | neu, FK 50021, null bei `event_kind` ≠ `festival_edition`                                          |
| `edition_year`                         | neu, integer (2022 …)                                                                              |
| `edition_code`                         | neu, code10, eindeutig je Festival (z. B. `OB26`)                                                  |
| `event_kind`                           | neu, option `festival_edition`, `test`, `side_event`, `other`                                      |
| `venue_code`                           | neu, FK 50022                                                                                      |
| `timezone`                             | neu, Standard `Europe/Berlin`                                                                      |
| `presale_starts_at`, `presale_ends_at` | neu; Frühbucher-Basis. OB26: erster Auftrag am 29.07.2025 (Quelle für Vorschlag, Bestätigung F-E2) |
| `status`                               | wie bisher (`planned`, `active`, `completed`, `cancelled`, `unknown`)                              |
| `starts_at`, `ends_at`                 | wie bisher; Quelle: Hauptreferenz                                                                  |

Checks: `event_kind = 'festival_edition'` ⇒ `festival_code`, `edition_year`, `edition_code`
gesetzt; `UNIQUE (tenant_key, festival_code, edition_year) WHERE event_kind = 'festival_edition'`.

#### 50023 OB Event Day (Veranstaltungstag) – `openbeatz.ob_event_day`

`event_row_id`, `day_date`, `day_code` (`FR`, `SA`, `SO`, zusätzlich `ANREISE` für Camping),
`is_festival_day`. Grundlage für das Artikelmerkmal „Tag“ und die Check-in-Tage.

#### 50024 OB Event Reference (Veranstaltungsreferenz) – `openbeatz_link.ob_event_reference`

| Feld                                      | Typ         | Beschreibung                                                                                                                                       |
| ----------------------------------------- | ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `row_id`                                  | uuid        |                                                                                                                                                    |
| `event_row_id`                            | FK 50020    |                                                                                                                                                    |
| `reference_system`                        | option      | `ticketpay_event`, `ticketpay_shop`, `get_project`, `odoo_event`, `odoo_analytic_account`, `odoo_project`, `odoo_budget`, `analytics_tp_event_dim` |
| `reference_no`                            | text        | externe ID im Klartext (Event-/Projekt-IDs sind keine Personendaten)                                                                               |
| `reference_label`                         | text        | Name zum Zeitpunkt der Verknüpfung, z. B. „- Open Beatz Festival 2025 -“                                                                           |
| `role`                                    | option      | `primary_ticketing`, `secondary_ticketing`, `cashless_access`, `accreditation`, `finance`, `marketing`, `test`                                     |
| `is_primary`                              | boolean     | höchstens eine Hauptreferenz je Event, System und Rolle                                                                                            |
| `valid_from`, `valid_to`                  | timestamptz | fachliche Gültigkeit (z. B. Vorverkaufsfenster eines zweiten TicketPAY-Events)                                                                     |
| `link_method`                             | option      | `source_verified`, `manual_verified`                                                                                                               |
| `evidence_reference`                      | text        | Pflicht bei `manual_verified`; bei `source_verified` die Regel, z. B. `get.ticket.sourceName=TicketpayNewApi_118605 (53888/53888)`                 |
| `link_status`                             | option      | `active`, `superseded`, `rejected`                                                                                                                 |
| `linked_by`, `linked_at`, `superseded_at` |             | Nachvollziehbarkeit (Muster wie 50002)                                                                                                             |

Constraints:

- `EXCLUDE USING gist (tenant_key WITH =, reference_system WITH =, reference_no WITH =,
tstzrange(valid_from, valid_to) WITH &&) WHERE (link_status = 'active')` – eine externe ID
  zeigt in einem Zeitraum auf genau ein Event (Erweiterung `btree_gist`).
- partieller Unique-Index auf `(tenant_key, event_row_id, reference_system, role) WHERE is_primary AND link_status = 'active'`.
- Trigger: `role = 'test'` nur, wenn `event_kind = 'test'`; ein Test-Event darf keine
  Referenz mit Rolle `primary_ticketing` einer Festival-Edition tragen.
- 50002 `ob_event_source_link` bleibt die HMAC-Verknüpfung für Belege; der Job
  `event_mapping` erzeugt sie aus 50024 (Referenz-ID → `source_record_hmac`), damit Posten
  weiter über die bestehende Methodenprüfung laufen.

### 3.3 Startbelegung (Seed-Vorschlag, per Seed-Skript mit Nachweis, nicht als Migration)

| Event                      | Kind             | Referenzen (System: ID → Rolle, Methode)                                                                                                                                                                                                                                                        |
| -------------------------- | ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `OB22` (2022, 28.–31.07.)  | festival_edition | ticketpay_event 33962 → primary_ticketing, manual_verified (Name/Datum, Nachweis Fachbereich)                                                                                                                                                                                                   |
| `OB23` (2023, 27.–30.07.)  | festival_edition | ticketpay_event 79556 → primary_ticketing, manual_verified                                                                                                                                                                                                                                      |
| `OB24` (2024, 26.–28.07.)  | festival_edition | ticketpay_event 94978 → primary_ticketing, manual_verified                                                                                                                                                                                                                                      |
| `OB25` (2025, 25.–27.07.)  | festival_edition | ticketpay_event 109459 → primary_ticketing; ticketpay_event 109885 → Rolle offen (F-E1); get_project 676af5b6-… → cashless_access, source_verified sobald `sourceName`-Nachweis im geladenen OB25-Projekt vorliegt                                                                              |
| `OB26` (2026, 24.–26.07.)  | festival_edition | ticketpay_event 118605 → primary_ticketing; get_project 110b2730-… → cashless_access, source_verified (B6); odoo_analytic_account `OB26-FESTIVAL` → finance, manual_verified; odoo_budget „Festivalbudget OB26 2026“ → finance; odoo_event → marketing (genau ein kanonisches Odoo-Event, F-E3) |
| `OB27` (2027, 23.–25.07.)  | festival_edition | ticketpay_event 125447 → primary_ticketing; GET-Projekt ausstehend                                                                                                                                                                                                                              |
| `TEST-2024`                | test             | ticketpay_event 108756 → test                                                                                                                                                                                                                                                                   |
| `GET-ACCR-OB26` (optional) | –                | keine eigene Veranstaltung: GET-Akkreditierungen bleiben Teil von OB26, Artikelkategorie `ACCREDITATION`                                                                                                                                                                                        |

### 3.4 Folgeänderungen

- `ticketpay-to-odoo` und `get-to-odoo`: `eventIdentity` künftig als kanonische Identität
  (`source: "openbeatz"`, `entityType: "event"`, `externalId: edition_code`) senden; die
  Quell-Identitäten bleiben als zusätzliche External Identities am selben `event.event`.
  Verhindert doppelte Odoo-Events je Edition.
- `customer-journey`: `ticketpayEventIds` und `getProjectId` aus 50024 lesen statt aus
  Konfiguration (optional, CLI bleibt kompatibel).
- `source-store-loader`: Event-Allowlist aus 50024 ableitbar machen
  (`TICKETPAY_EVENT_IDS_JSON`, `OPENBEATZ_GET_PROJECT_IDS_JSON`).

---

## 4. Artikel-Mapping

### 4.1 Befund aus den Daten

**TicketPAY OB26 (206 Produkte; 205 `EventTicket`, 1 `EventPackage`; Status 205 `expired`,
1 `stopped`; MwSt. 7 % → 139, 19 % → 53, 0 % → 14; `article_variant` bei allen leer).**

Artikelgruppen mit Produkten, Tickets und eingecheckten Tickets:

| TicketPAY-Artikelgruppe     | Produkte | Tickets | davon eingecheckt | Basisnamen (ohne Preisstufe/Tageskasse)                                                                                                                                                                          |
| --------------------------- | -------- | ------- | ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| DAY TICKETS                 | 27       | 16.793  | 15.533            | Dayticket Friday / Saturday / Sunday                                                                                                                                                                             |
| CAMPING OPTIONEN            | 32       | 11.045  | 9.856             | Regular Camping Pass, Green Camping Pass, Car Camping                                                                                                                                                            |
| WEEKEND TICKETS             | 5        | 7.850   | 7.083             | Weekend Ticket                                                                                                                                                                                                   |
| WEEKEND TICKET              | 6        | 6.413   | 5.964             | Weekend Ticket                                                                                                                                                                                                   |
| FREE TICKETS                | 15       | 5.605   | 3.574             | Weekend/Day/VIP/Camping/Car Camping (Free), Backstage Guest (Free), Riesenradflatrate (Free), Weekend Ticket (Gewinnspiel), Weekend Ticket (Handicapped), Paket „Weekend mit Regular Camping und Lotus Belle 2P“ |
| VIP WEEKEND TICKET          | 10       | 1.527   | 1.397             | VIP Weekend Ticket                                                                                                                                                                                               |
| TWO DAYS TICKET             | 18       | 1.136   | 1.050             | Two Days Ticket Fr+Sa, Two Days Ticket Sa+So                                                                                                                                                                     |
| ZUSATZARTIKEL CAMPING       | 4        | 725     | 160               | Battery Box (Campground), Beer Pre Order, Private Dixi Car Camping, Private Dixi Regular Camping                                                                                                                 |
| SCHLIESSFÄCHER FESTIVAL     | 12       | 700     | 429               | Locker Small/Large + Powerbank, Locker Volt + 230V Adapter (je ganzes Wochenende oder Friday/Saturday/Sunday, Infield)                                                                                           |
| ZUSATZARTIKEL FESTIVAL      | 3        | 593     | 457               | Hubschrauberrundflug, Riesenradflatrate, Tandemfallschirmsprung (Saturday & Sunday)                                                                                                                              |
| VIP DAY TICKETS             | 24       | 524     | 465               | VIP Dayticket Friday/Saturday/Sunday                                                                                                                                                                             |
| SCHLIESSFÄCHER CAMPING      | 2        | 297     | 9                 | Locker Small + 2x USB + 230V Adapter (Campground), Locker Large + 230V Adapter (Campground)                                                                                                                      |
| EASY CAMPING                | 9        | 178     | 0                 | Easy Tent 2P/4P (+ Luftmatratzen), Add on: Easy Chair/Pavillon/Sleepingbag/Table, Add on: Zzz Luftmatratze                                                                                                       |
| BREAKFAST CLUB GRÜNER STADL | 1        | 172     | 137               | Breakfast Club – Das exklusive Sunday Upgrade beim Open Beatz                                                                                                                                                    |
| VIP TWO DAYS TICKET         | 16       | 129     | 113               | VIP 2 Days Ticket Fr+Sa, VIP 2 Days Ticket Sa+Su                                                                                                                                                                 |
| UPGRADES                    | 1        | 80      | 1                 | Ticket Upgrade                                                                                                                                                                                                   |
| VIP UPGRADE OPTIONEN        | 10       | 51      | 45                | VIP Tisch / VIP Stehtisch (Freitag-, Samstag-, Sonntagnachmittag/-abend)                                                                                                                                         |
| PICK UP (FOR CAMPER)        | 7        | 36      | 0                 | Basic Camping Upgrade: Easy Chair/Pavillon/Sleepingbag/Table, Pick Up Easy Tent Basic/small, Zzz Luftmatratze                                                                                                    |
| DELUXE CAMPING              | 4        | 34      | 4                 | Lodge 2P, Lotus Belle 2P/4P/6P                                                                                                                                                                                   |

Häufigste Produkte: „Weekend Ticket (Preisstufe 1/10)“ 3.150 Tickets (159,00 €),
„Weekend Ticket (Preisstufe 2/10)“ 3.088 (169,00 €), „Weekend Ticket (Free)“ 2.076,
„Regular Camping Pass (Preisstufe 1/10)“ 1.656 (70,00 €), „Regular Camping Pass
(Preisstufe 2/10)“ 1.578, „Dayticket Saturday (Preisstufe 6/8)“ 1.385. Preisstufen laufen
bei Wochenend-, VIP- und Camping-Produkten über 10, bei Tagestickets über 8 Stufen;
„(Tageskasse)“ ist jeweils eine eigene Stufe (z. B. „Dayticket Saturday (Tageskasse)“
119,00 €, 631 Tickets).

**TicketPAY-Gebühren (126.940 Zeilen, keine Artikel im Ticket-Sinn):** `ticket_fee`
„Ticketgebühr“ 70.821, `booking_fee` 23.892, `printing_fee_premium_ticket` 5.554,
`shipping_fee_de` 5.502, `commission_fee` (Zahlungsabwicklung je Zahlart) 14.792 zusammen,
`repersonalization_fee` 3.742, `resale_percentage_fee` 2.028, `gift_package` 437,
`voucher_fee` 98, `shipping_fee_eu` 32, `shipping_fee_non_eu` 20, `refund_fee` 17 zusammen,
`accessibility_fee` 1.

**GET OB26 – Tickettypen (`get_ticket.ticket_type_name`, 161 verschiedene Werte):**
59 Typnamen stimmen exakt mit einem TicketPAY-Basisnamen überein und decken 52.196 von
54.028 Tickets (96,6 %). Abweichungen mit Volumen: „2 Days Ticket Fr+Sa“ (851, TicketPAY:
„Two Days Ticket Fr+Sa“), „Battery Box“ (520, TicketPAY: „Battery Box (Campground)“),
„2 Days Ticket Sa+Su“ (286, TicketPAY: „Two Days Ticket Sa+So“), „Add on: Easy Chair“
(19, doppeltes Leerzeichen), „Private Dixi“ (17, TicketPAY: zwei Produkte Car/Regular
Camping), „VIP Tisch Sonntagnachmittag / -abend“ (5), „Tandemfallschirmsprung“ (5),
„VIP Stehtisch Sonntag“ (2). Ohne TicketPAY-Herkunft: 83 Typnamen der Form „<Firma> Manager“
(85 Tickets), „Global Worker“ 21, „GET Admint“ 7, „0 Test Ticket“ 5, „Artist“ 2, sowie
Einzeltypen „Crew Standard“, „Crew mit Backstage / AAA“, „Influencer“, „InfluencerFerry“,
„influencerCreatorCamp“, „VIP Upgrade“, „WeekendAndCamping“.

**GET OB26 – Transaktionspositionen (Zwischenstand 28.09.2026, 15:10 UTC, Load lief noch;
199.113 Transaktionen, 281.107 Positionen, Transaktionen bis 24.07.2026):**

| `item_type`                       | Positionen | Bedeutung für das Mapping                         |
| --------------------------------- | ---------- | ------------------------------------------------- |
| `SellProduct`                     | 213.300    | Verkauf (Gastro, Merch, Service, Pfand) → Artikel |
| `TicketValidation`                | 39.869     | Einlass, kein Artikel (`TECHNICAL`)               |
| `TopupProduct`                    | 10.957     | Aufladung (`CSH-TOPUP`), kein Umsatz              |
| `TicketDeliveryValueActivation`   | 8.968      | Guthaben aus Ticket (`CSH-PRELOAD`)               |
| `OnlineDeliveryValueActivation`   | 7.655      | Online-Vorab-Guthaben (`CSH-PRELOAD`)             |
| `TagRestoreToNewTagSrc` / `…Dest` | 142 / 142  | Chiptausch, technisch                             |
| `ApiChange`                       | 72         | technisch                                         |
| `TicketOnlineValueActivation`     | 2          | Guthaben, zu prüfen                               |

Verkaufs- und Top-up-Positionen nach Buchungskategorie: Pfand 102.942, Speise 28.282,
Bier 17.924, Alkoholfreies Getränk divers 12.861, TopUp 10.957, Dienstleistung 10.110,
Spirituosen Mix 8.191, Wasser 6.426, Spirituosen Mix Energydrink 5.101, Wein Mix 3.673,
Frühstück 3.148, Handelsware 2.707, Spirituosen Shot 2.337, Alkoholisches Getränk divers
2.014, Merchandise 1.698, Energydrink 1.476, Beilage/Snack 1.468, Gebühr 1.118, Tabak 618,
Wein 464, Kaffee/Tee 364, Trinkgeld 160, Softdrink 107, Topping 74, Schaumwein 37.
1.426 verschiedene Positionsnamen, 1.442 Produkt-IDs, 79.406 Positionen ohne Produkt-ID.
Steuersätze der Positionen: 0 % 134.138, 19 % 73.607, 7 % 33.209, ohne 40.153.

Häufigste Positionsnamen: „Becherpfand 2€“ 43.776, „Becher Retour“ 21.796,
„Becherpfand 2€ Retour“ 21.779, „Grüner 0,5l“ 11.138 (Bier), „PET Pfand 0,25“ 9.892,
„Vio Wasser 0,5l“ 4.919, „Vodka Red Bull 0,3l“ 4.387, „Weekend Parking“ 4.294,
„Longdrink 0,3l“ 3.589, „TopUp 100“ 3.396, „TopUp 50“ 3.029, „Coca-Cola“ 2.451,
„GRUENER VOLLBIER 0,5L“ 1.810, „Radler 0,5l“ 1.781, „Day Parking“ 1.199,
„Bierkrugpfand 5€“ 1.123. Gleiche Artikel erscheinen mit unterschiedlichen Schreibweisen
(„Grüner 0,5l“, „GRUENER VOLLBIER 0,5L“, „Bier 0,5l“) – Aufgabe für Regeln und Synonyme.
Pfand ist nach Anzahl die größte Positionsgruppe und darf nicht als Umsatz zählen.

GET-Produktvarianten (1.405) nach Buchungskategorie: Speise 489, Handelsware 180,
Alkoholfreies Getränk divers 152, Merchandise 122, Beilage/Snack 86, Dienstleistung 72,
Frühstück 66, Spirituosen Mix 51, Kaffee/Tee 33, weitere ≤ 22.

Transaktionstypen: `Pos` 96.035, `AcCheck` 33.309, `TicketValidation` 31.679, `Info` 21.096,
`BusinessCaseTo` 16.631, `PosRefund` 160, Chiptausch 297, `ApiOrder` 72,
`DeviceReturned` 18; 19.572 Chip-Sessions mit POS-Transaktionen.

Buchungskategorien (30, `get_accounting_category`): `common.ticket`,
`common.service`, `common.topup`, `common.voucher`, `common.tip`, `common.pawn`,
`common.donation`, `common.fee`, `common.discount`, `food.breakfast`, `food.snack`,
`food.main`, `food.topping`, `goods.general`, `goods.merchandise`, `goods.tobacco`,
`bev.alcoholic.beer`, `bev.alcoholic.mix_spirits`, `bev.alcoholic.mix_spirits.energydrink`,
`bev.alcoholic.mix_wine`, `bev.alcoholic.other`, `bev.alcoholic.sparkling_wine`,
`bev.alcoholic.spirits.bottle`, `bev.alcoholic.spirits.shot`, `bev.alcoholic.wine`,
`bev.nonalcoholic.energydrink`, `bev.nonalcoholic.other`, `bev.nonalcoholic.softdrink`,
`bev.nonalcoholic.water`, `bev.nonalcoholic.coffee_tea`. Steuersätze: 0 %, 7 %, 7,8 %, 19 %.

**Odoo:** Kategorie „OpenBeatz / Ticketkatalog“ mit 20 nicht verkaufbaren Artikelstämmen
und 125 Varianten; OB27-Abgleich 330 Produkte (291 hoch, 29 mittel, 10 ungeklärt);
Arbeitsmappe `OpenBeatz_Ticketartikel_Stamm_und_Mapping.xlsx` mit 194 eindeutigen exakten
Namenstreffern für 205 OB26-Angebote (`docs/odoo-ob26-product-catalog.md`,
`docs/odoo-ticketpay-ticket-sales-workflow.md`).

### 4.2 Kategoriebaum und Erlösklassen

#### 50033 OB Item Category (Artikelkategorie) – `openbeatz.ob_item_category`

`category_code` (code20), `parent_category_code` (Baum), `description`, `revenue_class`,
`default_vat_basis_points` (Hinweis, keine Steuerentscheidung), `odoo_category_ref`,
`odoo_revenue_position` (Vorschlag, z. B. `OB26-26-15-023`), `excluded_from_customer_kpi`
(z. B. Akkreditierung), `status`.

`revenue_class`: `TICKET_ADMISSION`, `TICKET_CAMPING`, `TICKET_VIP`, `TICKET_UPGRADE`,
`TICKET_ADDON`, `EXPERIENCE`, `PARKING`, `MERCH`, `FNB_BEVERAGE`, `FNB_FOOD`, `FNB_OTHER`,
`SERVICE`, `DEPOSIT` (kein Umsatz), `CASHLESS_TOPUP` (kein Umsatz, Guthaben),
`CASHLESS_PAYOUT` (kein Umsatz), `CASHLESS_PRELOAD`, `FEE`, `TIP`, `DONATION`, `VOUCHER`,
`DISCOUNT`, `ACCREDITATION`, `TECHNICAL`.

Vorschlag Baum (Ebene 1 → Ebene 2 → Ebene 3):

| Ebene 1                 | Ebene 2                                                                   | Ebene 3 / Beispiele aus den Daten                                                           | Erlösklasse                        |
| ----------------------- | ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- | ---------------------------------- |
| `TICKET` Festivalticket | `TKT-WEEKEND`                                                             | Weekend Ticket                                                                              | TICKET_ADMISSION                   |
|                         | `TKT-DAY`                                                                 | Dayticket Friday/Saturday/Sunday                                                            | TICKET_ADMISSION                   |
|                         | `TKT-2DAYS`                                                               | Two Days Ticket Fr+Sa/Sa+So                                                                 | TICKET_ADMISSION                   |
| `VIP`                   | `VIP-WEEKEND`, `VIP-DAY`, `VIP-2DAYS`                                     | VIP Weekend/Dayticket/2 Days                                                                | TICKET_VIP                         |
|                         | `VIP-TABLE`                                                               | VIP Tisch, VIP Stehtisch                                                                    | TICKET_UPGRADE                     |
| `CAMPING`               | `CMP-REGULAR`, `CMP-GREEN`, `CMP-CAR`                                     | Regular/Green Camping Pass, Car Camping                                                     | TICKET_CAMPING                     |
|                         | `CMP-DELUXE`                                                              | Lodge 2P, Lotus Belle 2P/4P/6P                                                              | TICKET_CAMPING                     |
|                         | `CMP-EASY`                                                                | Easy Tent, Add on: Easy …, Pick Up Easy Tent                                                | TICKET_ADDON                       |
|                         | `CMP-ADDON`                                                               | Battery Box, Private Dixi, Schließfach Campground                                           | TICKET_ADDON                       |
| `UPGRADE`               | `UPG-TICKET`                                                              | Ticket Upgrade                                                                              | TICKET_UPGRADE                     |
|                         | `UPG-BREAKFAST`                                                           | Breakfast Club                                                                              | TICKET_UPGRADE                     |
| `ADDON`                 | `ADD-LOCKER`                                                              | Locker Small/Large/Volt (Infield)                                                           | TICKET_ADDON                       |
|                         | `ADD-PREORDER`                                                            | Beer Pre Order                                                                              | FNB_BEVERAGE (Vorbestellung)       |
| `EXPERIENCE`            | `EXP-RIDE`                                                                | Riesenradflatrate, Hubschrauberrundflug, Tandemfallschirmsprung                             | EXPERIENCE                         |
| `PARKING`               | `PRK-WEEKEND`, `PRK-DAY`                                                  | GET „Weekend Parking“, „Day Parking“                                                        | PARKING                            |
| `MERCH`                 | `MER-GENERAL`                                                             | GET `goods.merchandise`                                                                     | MERCH                              |
| `FNB` Gastro            | `FNB-BEER`, `FNB-SPIRITS`, `FNB-WINE`, `FNB-SOFT`, `FNB-WATER`, `FNB-HOT` | GET `bev.*`                                                                                 | FNB_BEVERAGE                       |
|                         | `FNB-FOOD`, `FNB-SNACK`, `FNB-BREAKFAST`                                  | GET `food.*`                                                                                | FNB_FOOD                           |
|                         | `FNB-GOODS`, `FNB-TOBACCO`                                                | GET `goods.general`, `goods.tobacco` (Supermarkt)                                           | FNB_OTHER                          |
| `DEPOSIT` Pfand         | `DEP-CUP`, `DEP-BOTTLE`, `DEP-MUG`, `DEP-EQUIP`                           | Becherpfand 2 €, PET Pfand 0,25, Bierkrugpfand 5 €, Kaution Zelt                            | DEPOSIT                            |
| `CASHLESS`              | `CSH-TOPUP`                                                               | TopUp 10/20/30/50/80/100/(custom)                                                           | CASHLESS_TOPUP                     |
|                         | `CSH-PRELOAD`                                                             | GET `TicketDeliveryValueActivation`, `OnlineDeliveryValueActivation`                        | CASHLESS_PRELOAD                   |
|                         | `CSH-PAYOUT`                                                              | Auszahlung/Erstattung                                                                       | CASHLESS_PAYOUT                    |
| `SERVICE`               | `SRV-GENERAL`                                                             | „Haftungsreduzierung“, „+ Addon VIP Area“                                                   | SERVICE                            |
| `FEE`                   | `FEE-TICKETPAY-*`                                                         | Ticket-, Buchungs-, Druck-, Versand-, Zahlungs-, Umpersonalisierungs-, Weiterverkaufsgebühr | FEE                                |
|                         | `FEE-GET`                                                                 | GET `common.fee`                                                                            | FEE                                |
| `OTHER`                 | `TIP`, `DONATION`, `VOUCHER`, `DISCOUNT`                                  | GET `common.tip`, `common.donation`, `common.voucher`, `common.discount`                    | jeweilige Klasse                   |
| `ACCREDITATION`         | `ACC-CREW`, `ACC-ARTIST`, `ACC-VENDOR`, `ACC-MEDIA`                       | GET Crew/Artist/Worker/Händler-/Influencer-Zugänge                                          | ACCREDITATION                      |
| `TECHNICAL`             | `TEC-GET`                                                                 | `TicketValidation`, `TagRestore*`, `ApiChange`                                              | TECHNICAL (kein Artikel im Posten) |

„Free“, „Gewinnspiel“, „Handicapped“ und „Tageskasse“ sind **keine** Kategorien, sondern
Merkmal `PRICE_TYPE` (siehe 4.3); der Artikel bleibt z. B. „Weekend Ticket“. Die
Erlöspositions-Vorschläge `OB26-26-15-023 Ticket Einnahmen` bzw.
`OB26-26-15-024 Ticket Einnahmen Free Tickets` (Ticket-Workflow, „Erlöspositionen“)
werden über `PRICE_TYPE` getrennt, nicht über eigene Artikel.

### 4.3 Artikel, Varianten, Merkmale

#### 50030 OB Item (Artikel) – Erweiterung `openbeatz.ob_item`

| Feld                 | Änderung                                                                                                                                                                |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `item_kind`          | erweitert: `admission`, `camping`, `upgrade`, `addon`, `experience`, `fnb`, `merchandise`, `deposit`, `credit`, `fee`, `service`, `accreditation`, `product`, `unknown` |
| `item_category_code` | neu, FK 50033                                                                                                                                                           |
| `festival_code`      | neu, FK 50021, null = festivalübergreifend (Standard für Tickets)                                                                                                       |
| `canonical_name`     | neu, normalisierter Basisname (z. B. „Weekend Ticket“)                                                                                                                  |
| `is_bundle`          | neu, für `EventPackage` (Paket „Weekend mit Regular Camping und Lotus Belle 2P“)                                                                                        |
| `bundle_components`  | eigene Tabelle `ob_item_bundle_line` (Artikel, Menge) statt Array                                                                                                       |

Ein kanonischer Artikel ist editionsübergreifend („Weekend Ticket“). Die Edition steckt in
der Variante.

#### 50031 OB Item Variant (Artikelvariante) – `openbeatz.ob_item_variant`

| Feld                        | Typ           | Beschreibung                                                                                                                     |
| --------------------------- | ------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `item_row_id`               | FK 50030      |                                                                                                                                  |
| `variant_code`              | code10        | Schema `<Edition>-<Preisart><Stufe>`, z. B. `26-P01`, `26-P10`, `26-BOX`, `26-FREE`, `26-WIN`, `26-HCP`; für GET-Gastro `26-STD` |
| `event_row_id`              | FK 50020      | Edition                                                                                                                          |
| `price_tier`                | integer, null | 1–10                                                                                                                             |
| `price_tier_count`          | integer, null | 8 oder 10                                                                                                                        |
| `price_type`                | option        | `tier`, `box_office`, `free`, `raffle`, `accessibility`, `standard`                                                              |
| `list_amount_cents`         | bigint, null  | Quell-Listenpreis, **nur Information**, kein Umsatz                                                                              |
| `vat_basis_points`          | integer, null | Quellwert, keine Steuerentscheidung                                                                                              |
| `valid_from`, `valid_until` | timestamptz   | Verkaufs-/Gültigkeitsfenster der Quelle                                                                                          |
| `status`                    | option        | `active`, `expired`, `blocked`                                                                                                   |

#### 50032 OB Item Reference (Artikelreferenz) – `openbeatz_link.ob_item_reference`

Erweitert den Katalogentwurf um weitere Referenztypen:

| `reference_type`          | `reference_no`                                                               | Granularität                       |
| ------------------------- | ---------------------------------------------------------------------------- | ---------------------------------- |
| `ticketpay_product`       | TicketPAY-Produkt-ID                                                         | Artikel + Variante                 |
| `ticketpay_article_group` | Gruppen-ID/-Slug                                                             | Kategorie-Hinweis, nicht Artikel   |
| `get_product`             | GET-Produkt-ID (je Projekt neu)                                              | Artikel + Variante                 |
| `get_product_variant`     | GET-Varianten-ID                                                             | Artikel + Variante                 |
| `get_ticket_type`         | normalisierter Typname je Projekt                                            | Artikel + Variante `<Edition>-STD` |
| `get_position_name`       | normalisierter Positionsname je Projekt (nur für Positionen ohne Produkt-ID) | Artikel                            |
| `odoo_product_template`   | Odoo-Template-ID                                                             | Artikel                            |
| `odoo_product_variant`    | Odoo-Varianten-ID (Ticketkatalog)                                            | Artikel + Variante                 |

Weitere Felder: `event_row_id` (bei editionsgebundenen Referenzen), `link_method`
(`source_verified`, `rule_verified`, `manual_verified`), `rule_code`, `rule_version`,
`evidence_reference`, `link_status`, `valid_from`/`superseded_at`, `linked_by`, `linked_at`.
Unique: eine aktive Referenz je (`reference_type`, `reference_no`, `event_row_id`).

#### 50034 OB Item Attribute (Artikelmerkmal) / 50035 OB Item Attribute Value (Artikelmerkmalzuordnung)

Merkmale: `DAY` (FR/SA/SO/WE), `PRICE_TYPE`, `PRICE_TIER`, `AREA` (INFIELD/CAMPGROUND),
`PERSONS` (2P/4P/6P), `VIP` (ja/nein), `TICKET_MEDIUM` (print/premium). Zuordnung je
Artikel oder Variante mit Quelle (`rule`/`manual`) und Regelversion.

#### 50036 OB Item Mapping Rule (Artikelzuordnungsregel) – `openbeatz.ob_item_mapping_rule`

| Feld                                              | Typ                                                                                                                                                                                         | Beschreibung                                                                                                                                                   |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `rule_code`, `version`                            | PK                                                                                                                                                                                          |                                                                                                                                                                |
| `priority`                                        | integer                                                                                                                                                                                     | niedrig = zuerst                                                                                                                                               |
| `source_system`                                   | option                                                                                                                                                                                      | `ticketpay`, `get`                                                                                                                                             |
| `source_object`                                   | option                                                                                                                                                                                      | `product`, `ticket_type`, `transaction_item`, `fee`, `accounting_category`, `article_group`                                                                    |
| Bedingungen (UND)                                 | `article_group_in` text[], `product_type_in` text[], `name_regex` text, `accounting_category_prefix` text, `item_type_in` text[], `vat_basis_points_in` int[], `event_row_id` (null = alle) |                                                                                                                                                                |
| Ziel                                              | `target_item_row_id` oder `target_category_code`, `variant_template` (z. B. `{edition}-P{tier:02}`), Merkmal-Extraktionen (`tier_regex = 'Preisstufe (\d+)/(\d+)'`, `day_regex`)            |                                                                                                                                                                |
| `normalization`                                   | option-Menge                                                                                                                                                                                | `trim`, `collapse_spaces`, `casefold`, `strip_suffix_campground`, `synonym_map` (Verweis auf `ob_item_name_synonym`: „2 Days“ ↔ „Two Days“, „Sa+Su“ ↔ „Sa+So“) |
| `confidence`                                      | option                                                                                                                                                                                      | `high`, `medium`, `low` – `low` erzeugt immer einen Prüfposten                                                                                                 |
| `status`                                          | option                                                                                                                                                                                      | `draft`, `approved`, `retired`; nur `approved` erzeugt `rule_verified`                                                                                         |
| `approved_by`, `approved_at`, `approval_evidence` |                                                                                                                                                                                             |                                                                                                                                                                |

Regeln sind Daten; das Regelwerk ist versioniert. Eine Regeländerung erzeugt eine neue
Version; bestehende Referenzen der alten Version bleiben bis zur Neuauswertung aktiv und
werden dann `superseded`.

Beispielregeln (aus den Daten abgeleitet):

| Regel            | Bedingung                                                                                                                               | Ziel                                                                                                                |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `TP-WEEKEND`     | TP `product`, Gruppe in {`WEEKEND TICKET`, `WEEKEND TICKETS`}, Name `^Weekend Ticket`                                                   | Artikel „Weekend Ticket“, Variante `{edition}-P{tier}` bzw. `-BOX`                                                  |
| `TP-DAY`         | Gruppe `DAY TICKETS`, Name `^Dayticket (Friday                                                                                          | Saturday                                                                                                            | Sunday)`         | Artikel „Dayticket“, Merkmal `DAY`                                                               |
| `TP-2DAYS`       | Gruppe `TWO DAYS TICKET`                                                                                                                | Artikel „Two Days Ticket“, `DAY` = FR+SA bzw. SA+SO                                                                 |
| `TP-VIP-*`       | Gruppen `VIP WEEKEND TICKET`, `VIP DAY TICKETS`, `VIP TWO DAYS TICKET`                                                                  | VIP-Artikel                                                                                                         |
| `TP-FREE`        | Gruppe `FREE TICKETS`, Name `\((Free                                                                                                    | Gewinnspiel                                                                                                         | Handicapped)\)$` | Basisartikel aus dem Namen ohne Suffix, `PRICE_TYPE` = free/raffle/accessibility; Paket → Bundle |
| `TP-CAMP-*`      | Gruppen `CAMPING OPTIONEN`, `EASY CAMPING`, `DELUXE CAMPING`, `PICK UP (FOR CAMPER)`, `ZUSATZARTIKEL CAMPING`, `SCHLIESSFÄCHER CAMPING` | Camping-Kategorien                                                                                                  |
| `TP-LOCKER`      | Gruppe `SCHLIESSFÄCHER FESTIVAL`                                                                                                        | `ADD-LOCKER`, Merkmal `DAY` aus „- Friday/Saturday/Sunday“                                                          |
| `TP-EXP`         | Gruppe `ZUSATZARTIKEL FESTIVAL`                                                                                                         | `EXP-RIDE`                                                                                                          |
| `TP-UPG`         | Gruppen `UPGRADES`, `VIP UPGRADE OPTIONEN`, `BREAKFAST CLUB GRÜNER STADL`                                                               | Upgrade-Kategorien                                                                                                  |
| `GET-TT-FROM-TP` | GET `ticket_type`, `sourceName` beginnt mit `TicketpayNewApi_`                                                                          | über Brücke K2 die Variante des TicketPAY-Tickets übernehmen (`source_verified`); Typname nur Plausibilitätsprüfung |
| `GET-TT-ACCR`    | GET `ticket_type`, `sourceName` leer oder „Added …“                                                                                     | `ACCREDITATION`, Unterkategorie per Namensregel, sonst Prüfposten                                                   |
| `GET-AC-BEV`     | Position mit Buchungskategorie-Schlüssel `bev.*`                                                                                        | `FNB-*` nach zweitem Segment                                                                                        |
| `GET-AC-FOOD`    | `food.*`                                                                                                                                | `FNB-FOOD`/`FNB-SNACK`/`FNB-BREAKFAST`                                                                              |
| `GET-AC-PAWN`    | `common.pawn`                                                                                                                           | `DEPOSIT`; Unterkategorie per Name (Becher, PET, Bierkrug, Zelt)                                                    |
| `GET-IT-TOPUP`   | `item_type = TopupProduct`                                                                                                              | `CSH-TOPUP`                                                                                                         |
| `GET-IT-PRELOAD` | `item_type` in {`TicketDeliveryValueActivation`, `OnlineDeliveryValueActivation`}                                                       | `CSH-PRELOAD`                                                                                                       |
| `GET-IT-TECH`    | `item_type` in {`TicketValidation`, `TagRestoreToNewTagSrc`, `TagRestoreToNewTagDest`, `ApiChange`}                                     | `TECHNICAL`, kein Artikelposten                                                                                     |
| `GET-PARK`       | `common.service` und Name `Parking$`                                                                                                    | `PARKING`                                                                                                           |
| `TP-FEE`         | TP-Gebühr, `fee_type`                                                                                                                   | `FEE-TICKETPAY-<fee_type>`                                                                                          |

#### 50037 OB Item Mapping Review Entry (Artikel-Prüfposten) – `openbeatz_link.ob_item_mapping_review`

| Feld                                                                                              | Typ                       | Beschreibung                                                                                                                                                                                                                                                                                                                        |
| ------------------------------------------------------------------------------------------------- | ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `review_no`                                                                                       | code20, Nummernserie `AP` |                                                                                                                                                                                                                                                                                                                                     |
| `source_system`, `source_object`, `source_record_row_id`                                          |                           | geprüfter Quellartikel (bei GET-Positionsnamen: normalisierter Name + Projekt)                                                                                                                                                                                                                                                      |
| `event_row_id`                                                                                    | FK 50020                  |                                                                                                                                                                                                                                                                                                                                     |
| `reason`                                                                                          | option                    | `no_rule`, `multiple_rules`, `low_confidence`, `category_conflict` (z. B. TP-Gruppe vs. Name), `tax_conflict` (z. B. 0 % bei bezahltem Ticket, 7,8 % in GET), `name_drift` (neuer Name bei gleicher ID), `new_edition_id` (GET-Produkt-ID neu je Projekt), `missing_product_id` (GET-Position ohne Produkt-ID), `unexpected_amount` |
| `suggested_item_row_id`, `suggested_variant_code`, `suggested_category_code`, `suggested_by_rule` |                           | Vorschlag                                                                                                                                                                                                                                                                                                                           |
| `occurrences`, `affected_amount_cents`, `affected_credits`                                        |                           | Priorisierung (Volumen)                                                                                                                                                                                                                                                                                                             |
| `state`                                                                                           | option                    | `open`, `in_review`, `resolved_mapped`, `resolved_ignored`, `reopened`                                                                                                                                                                                                                                                              |
| `resolution_method`                                                                               | option                    | `manual_verified`, `new_rule` (erzeugt Regel-Entwurf)                                                                                                                                                                                                                                                                               |
| `assigned_to`, `resolved_by`, `resolved_at`, `evidence_reference`                                 |                           |                                                                                                                                                                                                                                                                                                                                     |

Regeln: Solange ein Quellartikel offen ist, bucht der Projektor seine Posten mit
`relation_resolution = unresolved` (bestehende Regel). Nach Auflösung werden **keine**
alten Posten geändert; der Projektor erzeugt für betroffene Belege Storno- und Neuposten
(append-only) oder – bei rein statistischen Sichten – nur eine neue Auswertung.

Wahrscheinliche Erstbelegung der Prüfwarteschlange (aus den Daten): GET-Positionen mit
Namen „2“, „1“, „0.5“ in Kategorie Gebühr; GET-Positionen ohne Produkt-ID; GET-Steuersatz
7,8 %; die 14 TicketPAY-Produkte mit 0 % MwSt. außerhalb der Freikarten; die doppelte
Artikelgruppe „WEEKEND TICKET“/„WEEKEND TICKETS“; das `EventPackage`.

#### 50038 OB Source Category Mapping (Quellkategoriezuordnung) – `openbeatz_link.ob_source_category_map`

Direktes Mapping stabiler Quellkategorien auf 50033: TicketPAY-Artikelgruppe (per
`name_de`/Slug), GET-Buchungskategorie (`category_key`), GET-`item_type`, TicketPAY-`fee_type`.
Felder: `source_system`, `source_kind`, `source_key`, `category_code`, `revenue_class`,
`link_method`, `evidence_reference`, `status`. Dient als Standard, wenn keine Artikelregel
greift (Kategorie bekannt, Artikel unbekannt → Prüfposten mit Kategorievorschlag).

### 4.4 Mapping über die Systeme

```text
TicketPAY product (ID, Gruppe, Name, MwSt.) ──rule/manual──► 50030 Artikel + 50031 Variante (Edition, Preisstufe)
TicketPAY ticket ──product_source_id──► Variante
        │ K2 Brücke (Barcode-HMAC / External-Ticket-ID-HMAC)
GET ticket (ticket_type_name) ──übernimmt Variante des TicketPAY-Tickets (source_verified)
GET product/variant (je Projekt) ──rule (Buchungskategorie, Name)/manual──► Artikel + Variante `<Edition>-STD`
GET transaction item ──product_id──► GET product ──► Artikel;  ohne product_id ──► Positionsname-Referenz oder Prüfposten
Odoo product.template/product.product (Ticketkatalog) ◄──manual (Arbeitsmappe, Nachweis)── Artikel/Variante
```

Umgang mit den vorhandenen Odoo-Vorarbeiten: Die Arbeitsmappe
`OpenBeatz_Ticketartikel_Stamm_und_Mapping.xlsx` und der OB27-Abgleich werden als
**Vorschläge** importiert (Prüfposten mit `suggested_*`, Konfidenz aus der Mappe: hoch →
`medium` im Store, bis ein Mensch bestätigt). Kein automatischer `manual_verified` ohne
Personenfreigabe.

---

## 5. Umsetzung: Migrationen, Loader, Jobs, Tests, Reihenfolge, offene Fragen

### 5.1 Migrationsliste

**`packages/openbeatz-store/migrations/`** (Drizzle-Journal `meta/_journal.json` fortschreiben,
`src/schema.ts` und `src/contracts.ts` ergänzen):

| Datei                                      | Inhalt                                                                                                                                                                                                                                                                                                                                                                                         | Abhängig von |
| ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------ |
| `0006_event_master.sql`                    | 50021, 50022, 50023, 50024; Erweiterung `ob_event` (Festival, Edition, Art, Venue, Vorverkauf, Zeitzone); `CREATE EXTENSION IF NOT EXISTS btree_gist`; Exclusion-Constraint; Trigger Test-Event-Regel; RLS für neue Tabellen                                                                                                                                                                   | 0005         |
| `0007_item_catalog.sql`                    | 50033–50038, `ob_item_name_synonym`, `ob_item_bundle_line`, 50031, 50032 (sofern nicht bereits vom Katalogentwurf angelegt); Erweiterung `ob_item`; `link_method` in `ob_item_source_link` um `rule_verified` erweitern (Check: `rule_verified` ⇒ `evidence_reference` beginnt mit `rule:`); `validate_posting_origin` und Check `relation_resolution` der Posten um `rule_verified` erweitern | 0006         |
| `0008_customer_identity.sql`               | **Lieferung des IR-Workflows**: 50011, 50018, 50019; hier nur als Platzhalter/Nummer reserviert                                                                                                                                                                                                                                                                                                | 0005         |
| `0009_sales_and_pos_documents.sql`         | Belege 50100–50102, 50110, 50111, 50120, 50121 als typisierte Projektionen (Datenmodell-Schritt 3) inkl. `customer_row_id`, `item_row_id`, `variant_code`, `event_row_id`; 50040 Erweiterung um `site_class` (Einlass, Gastro, Merch, Parken, Top-up, Supermarkt, Service)                                                                                                                     | 0007, 0008   |
| `0010_customer_profile_privacy.sql`        | 50005, 50006, 50009, Erweiterung 50010, 50012, 50013, 50014; Check `display_name`; Rollen `openbeatz_profile_writer`, `openbeatz_privacy_officer`                                                                                                                                                                                                                                              | 0008         |
| `0011_customer_kpi.sql`                    | 50007 inkl. `ob_kpi_calc_version_rfm_map`, 50008, 50015, 50016, 50017; Sichten `v_customer_kpi_latest`, `v_customer_kpi_history`, `v_customer_event_stat_current`, `v_customer_attribute_current`, `v_customer_attribute_conflict`                                                                                                                                                             | 0009, 0010   |
| `0012_segments.sql`                        | 50050–50054; Funktion `validate_segment_version`; Sichten `v_segment_membership_interval`, `v_segment_member_current`, `v_segment_size` (mit Mindestgröße); Rollen `openbeatz_segment_admin`, `openbeatz_marketing_reader`                                                                                                                                                                     | 0011         |
| `0013_privacy_and_retention_functions.sql` | `execute_privacy_request`, `retention_purge` als `SECURITY DEFINER` mit Protokolltabelle `openbeatz_sync.ob_privacy_audit` (nur Zählwerte), Ausnahmepfad für Append-only-Trigger ausschließlich aus diesen Funktionen                                                                                                                                                                          | 0012         |

Hinweis zur Nummernfolge: Falls der IR-Workflow oder der Katalogentwurf (50031/50032/50040)
früher liefert, wird die Nummerierung vor dem ersten Merge abgestimmt; die Dateinamen oben
sind die vorgeschlagene Reihenfolge.

**`packages/ticketpay-store/migrations/`:**

| Datei                          | Inhalt                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `0004_ticket_bridge_keys.sql`  | `tp_ticket.external_ticket_id_hmac` (Domäne `ticket-external-id`, gleich der GET-Spalte `external_id_hmac`), Index; Check `^[a-f0-9]{64}$`                                                                                                                                                                                                                                                                                                |
| `0005_party_identity_keys.sql` | Schema `ticketpay_identity` mit eigener Leserolle; Tabellen `tp_order_party` (Käufer je Auftrag) und `tp_ticket_holder` (Inhaber je Ticket, sofern personalisiert): `email_hmac`, `phone_hmac`, `sso_user_hmac`, `name_dob_hmac`, `name_postal_hmac`, `key_version`, `age_band_at_event`, `gender_code`, `postal_area2`, `country_code`, `language_code`; RLS; Check gegen Klartextmuster (analog `analytics.tp_ingest_projection`-Check) |

**`packages/get-store/migrations/`:**

| Datei                             | Inhalt                                                                                                                                 |
| --------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `0006_attendee_identity_keys.sql` | Schema `get_identity` mit eigener Leserolle; `get_ticket_holder` und `get_tag_assignment_party` mit denselben pseudonymen Feldern; RLS |

**Odoo-Addons (mit Upgrade-Skripten und Tests in `infra/odoo-test`):**

| Addon                           | Änderung                                                                                                                                                                                                                                                                                                                                        |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `openbeatz_marketing_campaigns` | `openbeatz.marketing.segment.definition_source` (`engagement`, `openbeatz_store`), `store_segment_code`, `store_segment_version`; neues Modell `openbeatz.marketing.segment.member` (Partner, gültig ab/bis, Lauf-Referenz); `resolve_partners` vereinigt Engagement-Domain und aktuelle Store-Mitglieder; Ingestion-Route `segment_membership` |
| `openbeatz_marketing_core`      | Ingestion-Route `customer_profile` (nur freigegebene Kennzahlen: Festivals besucht, erstes/letztes Festival, RFM-Segment, Altersband, PLZ-Gebiet – je Feld mit Zweck); Export des Consent-Ledgers und der Suppressionen für den Store-Import (lesender Endpunkt oder Ingestion-Rückkanal); Datenschutzvorgang-Übergabe                          |
| `openbeatz_event_marketing`     | kanonische Event-Identität (`source = openbeatz`, `entityType = event`) bevorzugen; bestehende Quell-Identitäten an dasselbe `event.event` binden                                                                                                                                                                                               |

### 5.2 Loader- und Job-Änderungen

**`packages/source-store-loader`:**

1. `pseudonym.ts`: neue Domänen `identity-*`; zweiter Pseudonymizer mit
   `OPENBEATZ_IDENTITY_HMAC_SECRET` und `key_version`.
2. Neues Modul `normalize.ts`: E-Mail (trim, Unicode NFC, casefold), Telefon (E.164; ohne
   Ländervorwahl nur mit bekanntem Land, sonst kein HMAC – gleiche Vorsicht wie
   `_normalize_phone` in Odoo), Namen (NFKD, Diakritika entfernen, casefold, Leerraum
   zusammenfassen), Geburtsdatum (ISO-Validierung), PLZ (DE fünfstellig → Leitregion),
   Altersband am Eventstart, Geschlechtscode (Quellwert → F/M/D/U). Genaue Regeln legt der
   IR-Workflow fest; der Loader implementiert sie.
3. `ticketpay-mapping.ts`: `tp_order_party`, `tp_ticket_holder`,
   `tp_ticket.external_ticket_id_hmac`. Die PII-Feldnamen der TicketPAY-Aufträge/-Tickets
   (Vor-/Nachname, Straße, PLZ, Ort, Land, Geburtstag, Geschlecht, Telefon) sind im Client
   nur über `passthrough` erreichbar; sie werden als explizite, optionale Felder in
   `ticketpayOrderSchema`/`ticketpayTicketSchema` aufgenommen (`packages/ticketpay-client/src/models/index.ts`),
   nachdem der Source-Contract die Namen bestätigt hat (F-D1).
4. `get-mapping.ts`: `get_ticket_holder`, `get_tag_assignment_party` aus `givenName`,
   `familyName`, `email`, `phone`, `gender`, `zipCode`, `country`, `dateOfBirth`;
   GET-Produktlisten, Produkte, Varianten, Sites und Units je Projekt vollständig laden und prüfen (zu Beginn der Analyse 0 Zeilen, während eines laufenden Loads 1.405 Produkte/Varianten, Produktlisten weiterhin 0; B5).
5. `config.ts`: historische TicketPAY-Events (33962, 79556, 94978, 109459, 109885, 125447)
   und GET-Projekt OB25 (`676af5b6-…`) aufnehmen; `TICKETPAY_EXPORT_FROM` auf den Beginn
   des OB22-Vorverkaufs setzen (F-D2: API-Historie prüfen).
6. `verify.ts`: neue Prüfungen – Abdeckung Käufer-E-Mail-HMAC je Auftrag, Inhaber-HMAC je
   personalisiertem Ticket, Brückenabdeckung über `external_ticket_id_hmac`, Klartext-Wächter
   (kein `@`, keine Telefon-/Datumsmuster in Textspalten der Identitätsschemata), Anteil
   GET-Positionen mit Produkt-ID.

**Neues Paket `packages/openbeatz-projector`** (Jobs aus 2.7, 3, 4):
`source-projection.ts`, `bridge.ts` (nutzt `linkTickets` aus `@openbeatz/customer-journey`),
`event-mapping.ts`, `item-mapping/` (Regelmotor, Normalisierung, Prüfposten),
`customer-attributes.ts`, `customer-event-stats.ts`, `customer-kpi.ts`,
`segment-eval.ts` (SQL-Generator nur aus 50054), `segment-export.ts`
(über `@openbeatz/marketing-ingestion`), `consent-import.ts`, `privacy.ts`,
`retention.ts`, `cli.ts`, systemd-Unit analog `infra/systemd/openbeatz-source-sync.service`.

**Bestehende Pakete:**

| Paket                                                           | Änderung                                                                                                                                                                                                                                                   |
| --------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ticketpay-to-odoo`                                             | Engagements für Storno (aus `cancellations`), Check-in (aus Tickets), Produkt je Auftrag; Partner-Identität künftig kanonisch (`source: openbeatz`, `entityType: customer`, `externalId: customer_no`) statt nur `sso_user_id`; kanonische Event-Identität |
| `get-to-odoo`                                                   | kanonische Event-Identität; optional Check-in-Engagement aus TicketScan                                                                                                                                                                                    |
| `marketing-ingestion`                                           | neue `entityType`-Werte `segment_membership`, `customer_profile` (Typen, Parser, Tests)                                                                                                                                                                    |
| `customer-journey`                                              | Event-IDs aus 50024 lesen (optional); `linkTickets` als Bibliotheksfunktion für den Brücken-Job exportieren                                                                                                                                                |
| `analytics-core` / `analytics-store` / `ticketpay-to-analytics` | keine Änderung; bleiben personenfrei. Optional Dimension `item_category` in `analyticsQuerySchema` nach Artikel-Mapping                                                                                                                                    |
| `sso-client`                                                    | keine Änderung; Nutzung von `subject`, `email`, `emailVerified` durch den IR-Workflow                                                                                                                                                                      |

### 5.3 Tests

| Bereich                     | Tests                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Migrationen (Text)          | `migrations.test.ts` erweitern: neue Tabellen im richtigen Schema, keine `REFERENCES "get"`/`"ticketpay"`, RLS für alle neuen Tabellen, Append-only-Trigger für 50012, 50013, 50015–50017, 50052                                                                                                                                                                                                                                                                   |
| Migrationen (PostgreSQL 16) | neue Integrationstests `*.pg.test.ts`, aktiv nur mit `OPENBEATZ_TEST_DATABASE_URL`: Exclusion-Constraint 50024 (Überlappung abgelehnt), Test-Event-Regel, `rule_verified` ohne `rule:`-Nachweis abgelehnt, freigegebenes Segment unveränderlich, Segmentfreigabe mit unzulässigem Feld abgelehnt, `display_name` mit E-Mail-Muster abgelehnt, Löschfunktion (Zählwerte, Tombstone, keine verbleibenden Merkmale), Append-only-Ausnahme nur aus Sicherheitsfunktion |
| Loader                      | Normalisierung (Tabellentests), HMAC-Domänentrennung, kein Klartext in Zeilen (Fixture mit Test-PII), Altersband am Eventstart (Grenzfälle Geburtstag am Eventtag), Schlüsselrotation                                                                                                                                                                                                                                                                              |
| Artikel-Regelmotor          | Fixtures mit **echten Produktnamen** aus 4.1 (keine Personendaten): Preisstufe, Tageskasse, Free/Gewinnspiel/Handicapped, doppelte Gruppe, GET-Synonyme („2 Days“/„Two Days“, „Sa+Su“/„Sa+So“, „(Campground)“, doppeltes Leerzeichen), Mehrfachtreffer → Prüfposten, Regelversion → Supersede                                                                                                                                                                      |
| Event-Mapping               | `sourceName`-Nachweis (Zählvergleich), zweites TicketPAY-Event gleicher Edition, Test-Event ausgeschlossen                                                                                                                                                                                                                                                                                                                                                         |
| Kennzahlen                  | Golden-Tests mit synthetischen Aufträgen/Tickets/Positionen über drei Editionen: Erst-/Letztkauf, Festivals gekauft/besucht, Frühbucher, Gruppengröße, Check-in-Quote, RFM-Scores und -Segment reproduzierbar (Research: RFM-Abnahme), Idempotenz (zweiter Lauf erzeugt 0 Posten)                                                                                                                                                                                  |
| Segmente                    | DNF-Auswertung, Ausschlusszeilen, `last_n_editions`, Join/Leave-Posten bei Änderung, Intervalle, Privacy-Ausschluss, Mindestgröße in Berichten                                                                                                                                                                                                                                                                                                                     |
| Odoo                        | in `infra/odoo-test`: Segment-Mitglieder-Ingestion idempotent, `resolve_partners` Union, Consent-Gate bleibt final (Mitglied ohne Consent wird nicht versendet), Upgrade-Suite                                                                                                                                                                                                                                                                                     |
| Ende-zu-Ende                | anonymisierter Testlauf: Quell-Load → Projektion → IR (Stub) → Kennzahl → Segment → Export → Odoo-Kampagne (Research T1–T4, T7)                                                                                                                                                                                                                                                                                                                                    |

### 5.4 Teilaufgaben und Reihenfolge

| Nr. | Teilaufgabe                                                                                                                                                                                    | Ergebnis                                          | Abhängig von                     | Parallel zu |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- | -------------------------------- | ----------- |
| T0  | Fachentscheidungen (Abschnitt 5.5) für Zwecke, Kennzahlen-Grenzen, Kategorien einholen                                                                                                         | freigegebene 50005-/50007-Entwürfe, Kategoriebaum | –                                | T1          |
| T1  | Datenbasis vervollständigen: historische TicketPAY-Events, GET OB25, GET-Produktkatalog, GET-Transaktionen der Festivaltage vollständig, `tp_ticket.paid`/`checked_in_at` mit TicketPAY klären | vollständige Quell-Stores, `verify` grün          | –                                | T0          |
| T2  | Projektor-Grundgerüst + `source_projection` (50001, 50004, Beobachtungen)                                                                                                                      | befüllter `obstore`                               | T1                               | T3          |
| T3  | Quell-Identitätsschlüssel: ticketpay-store 0004/0005, get-store 0006, Loader-Erweiterung                                                                                                       | pseudonyme Käufer-/Inhaber-/Chip-Schlüssel        | Freigabe Datenschutz (F-P1/F-P2) | T2          |
| T4  | Event-Master: Migration 0006, Seed, Job `event_mapping`                                                                                                                                        | 50020–50024 belegt, OB26-Nachweis                 | T2                               | T5          |
| T5  | Artikelkatalog: Migration 0007, Regelwerk-Seed, Job `item_mapping`, Prüfwarteschlange                                                                                                          | Artikel/Varianten/Referenzen, offene Prüfposten   | T0, T2, T4                       | –           |
| T6  | Identitätsauflösung (externer Workflow): Migration 0008, IR-Job                                                                                                                                | 50011, Debitor-Verknüpfungen                      | T3                               | T4, T5      |
| T7  | Belege und Posten: Migration 0009, Projektion 50100–50121, Brücken-Job K2/K3                                                                                                                   | Belege mit Debitor/Artikel/Event                  | T4, T5, T6                       | –           |
| T8  | Kundenprofil und Datenschutz: Migration 0010, Jobs `customer_attributes`, `consent_import`                                                                                                     | 50012, 50013, 50014                               | T6, T0                           | T7          |
| T9  | Kennzahlen: Migration 0011, Jobs `customer_event_stats`, `customer_kpi`                                                                                                                        | 50015–50017                                       | T7, T8                           | –           |
| T10 | Segmente: Migration 0012, `segment_eval`, Beispielsegmente                                                                                                                                     | 50050–50054                                       | T9                               | T11         |
| T11 | Löschung/Aufbewahrung: Migration 0013, `privacy_execute`, `retention_purge`                                                                                                                    | Datenschutz-Abnahme T7 (Research)                 | T8                               | T10         |
| T12 | Odoo-Integration: Addon-Änderungen, `segment_export`, `ticketpay-to-odoo`/`get-to-odoo`-Anpassungen, `marketing-ingestion`                                                                     | Segmente in Odoo-Kampagnen nutzbar                | T10, T4                          | –           |
| T13 | Ende-zu-Ende-Abnahme mit Marketing (drei repräsentative JUNE-Kampagnen, Parity-Gate 4)                                                                                                         | Freigabe                                          | T12, T11, JUNE-Inventory         | –           |

Kritischer Pfad: T1 → T2 → T3 → T6 → T7 → T9 → T10 → T12 → T13.

### 5.5 Offene Fragen an den Fachbereich

**Datenschutz und Zweck**

- F-P1: Rechtsgrundlage für Segmentbildung/Profiling zu Marketingzwecken: berechtigtes
  Interesse mit Widerspruchsrecht oder Einwilligung? Gilt das auch für Käufer ohne
  Newsletter-Einwilligung (nur interne Auswertung, kein Versand)?
- F-P2: Welche Merkmale dürfen gespeichert werden (Altersband, Geschlecht, PLZ-Leitregion,
  Land)? Ist PLZ-2 ausreichend oder wird PLZ-3 benötigt?
- F-P3: Aufbewahrungsfristen für Merkmale, Kennzahlen und Segmentzugehörigkeit
  (Vorschlag 36/24/24 Monate) bestätigen.
- F-P4: Mindestalter für Marketingsegmente (16 nach Art. 8 DSGVO bzw. 18 für
  alkoholbezogene Kommunikation)?
- F-P5: Wer bearbeitet Datenschutzvorgänge, und ist Odoo das führende System für deren
  Eingang?

**Daten und Quellen**

- F-D1: Exakte PII-Feldnamen der TicketPAY-Aufträge und -Tickets (u. a. `birthday`,
  `gender`, `phone`) und ob Tickets personalisierte Inhaberdaten tragen – Source-Contract
  im Odoo-Bereich „Source Projection Contracts“ abschließen.
- F-D2: Reicht die TicketPAY-API-Historie bis 2022? Falls nicht: Gibt es Altexporte?
- F-D3: Warum ist `paid` bei allen TicketPAY-Tickets `false` und `checked_in_at` leer?
- F-D4: Liefert TicketPAY eine Kampagnen- oder Gutschein-Referenz je Auftrag (für C15/C16)?
- F-D5: Umrechnung GET-Credits in Euro (Kurs je Projekt, Gift-Credits) – wer gibt die
  Normalisierung frei (Datenmodell-Regel 5)?

**Events**

- F-E1: Welche Rolle hat TicketPAY-Event 109885 („- Open Beatz Festival 2025 -“) neben
  109459?
- F-E2: Vorverkaufsstart je Edition (OB26: erster Auftrag 29.07.2025) als Frühbucher-Basis
  bestätigen.
- F-E3: Welches Odoo-Event ist je Edition kanonisch, und dürfen vorhandene Duplikate
  zusammengelegt werden?
- F-E4: Stammdaten des Veranstaltungsorts (Adresse, Koordinaten) für Entfernungsbänder.

**Kennzahlen und Segmente**

- F-K1: Frühbucher-Definition: Tage nach Vorverkaufsstart, Preisstufe oder beides?
- F-K2: Gruppenbesteller ab wie vielen Tickets (Daten: 3–4: 3.288, 5–9: 970, 10+: 182 Aufträge)?
- F-K3: RFM: Recency in Tagen oder in Editionen; Frequency nach gekauften oder besuchten
  Editionen; Monetary mit oder ohne Cashless; Grenzwerte und Segmentnamen.
- F-K4: Altersbänder und Geschlechtscodes (inkl. `Various`) festlegen.
- F-K5: Zählen Freikarten, Gewinnspiel- und Gästelisten-Tickets als Festivalbesuch und für
  „Stammgast“?
- F-K6: Welche drei JUNE-Kampagnen und welche JUNE-Segmente werden als Referenz nachgebaut
  (Parity-Gate 4, Inventory-Gate)?

**Artikel**

- F-A1: Kategoriebaum und Erlösklassen bestätigen, insbesondere Zuordnung von Beer Pre Order,
  Breakfast Club, Battery Box und Private Dixi.
- F-A2: Sollen „WEEKEND TICKET“ und „WEEKEND TICKETS“ als ein Artikel gelten (unterschiedliche
  Kontingente?).
- F-A3: Steuerliche Behandlung der 0 %-Produkte außerhalb der Freikarten und des
  GET-Steuersatzes 7,8 %.
- F-A4: Werden Pfand, Top-up und Auszahlung in Kundenkennzahlen gezeigt (als eigene Werte,
  nicht als Umsatz)?
- F-A5: Wer pflegt Regeln und löst Prüfposten (Rolle, Reaktionszeit)?

**Technik**

- F-T1: Paketname und Betrieb des Projektors (`openbeatz-projector` als eigener Dienst oder
  Teil von `source-sync-service`, wie im Datenmodell-Dokument für den Brücken-Job erwähnt).
- F-T2: Abstimmung der Migrationsnummern mit dem IR-Workflow und dem Katalogentwurf
  (50031/50032/50040).
