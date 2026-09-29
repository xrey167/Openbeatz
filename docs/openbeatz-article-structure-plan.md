# Plan: Saubere Artikelstruktur für Open Beatz

**Stand:** 28.09.2026, geprüft um 15:55 Uhr. **Status:** Planungsdokument. Umsetzungsstand am 29.09.2026: Die Planstufen für Quell-Stores, Zielspeicher (`openbeatz-store` 0000 bis 0009), Projektor `openbeatz-projector` (Jobs `source_projection`, `bridge`, `event_master`, `item_catalog`) und Katalogstufe sind im Code umgesetzt. Die Tabellen zu Dateien und Migrationen unten beschreiben den Planstand beim Schreiben. Wo die tatsächlichen Namen abweichen, steht der Hinweis am Anfang des jeweiligen Abschnitts. Maßgeblich ist der Code, für die Datenlage `docs/openbeatz-source-resolution-audit.md` Abschnitt 6.
**Grundlage:**

- vier Inventare (TicketPAY-Artikel, GET-Artikel, aktuelles Modell im Repository, Anforderungen);
- drei Strukturentwürfe (Navision-Stil, Editionsvergleich, Finanz- und Odoo-Sicht) und zwei Gutachten dazu;
- ergänzende Nur-Lese-Abfragen auf `tpstore`, `getstore` und `obstore`;
- eine kritische Prüfung per SQL und gegen das Repository (Ergebnis im letzten Abschnitt „Korrekturen durch Prüfung“).

**Datenschutz:** Das Dokument enthält keine personenbezogenen Daten. Es gibt nur Artikel-, Produkt-, Kategorie- und Eventnamen sowie Aggregate wieder. Namen einzelner Managerkonten aus GET werden bewusst nicht wiedergegeben.

**Datenstand, den dieses Dokument voraussetzt:**

| Quelle                                   | Stand                                                                                                                                                                                                                                                                                                                                                                    |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| TicketPAY Open Beatz 2026 (Event 118605) | vollständig: 206 Produkte, 53 888 Tickets, Ticketpreissumme 5 849 271,90 Euro. Alle 206 Produkte sind in Abschnitt 4.2 zugeordnet, per SQL gegen die Datenbank abgeglichen.                                                                                                                                                                                              |
| TicketPAY Open Beatz 2022 (Event 33962)  | Durch einen parallelen Ladelauf sind 133 Produkte hinzugekommen. Bei allen ist `event_row_id` leer. Sie dienen hier nur als Regeltest.                                                                                                                                                                                                                                   |
| TicketPAY Gebühren                       | 126 972 Zeilen um 12:00 Uhr und unverändert um 15:55 Uhr. Das Inventar nannte 126 940, die README 126 969. Die Gebührenzahlen gelten weiter als vorläufig.                                                                                                                                                                                                               |
| GET                                      | **Stichprobe:** Stand 15:55 Uhr mit 1 033 904 Positionen in 468 152 Transaktionen. Geladen ist bis Sonntag, 26.07.2026, 19:05 Uhr (UTC). Die Ladung läuft noch (keine Zeile `exit` in `load-get.err`). Alle GET-Summen sind vorläufig. Seit etwa 15:04 Uhr fehlt bei neu geladenen Positionen die aufgelöste Buchungskategorie (siehe 2.4).                              |
| Kanonischer Speicher `obstore`           | Beim Schreiben des Plans waren `ob_item`, `ob_item_source_link`, `ob_event` und `ob_posting_line` leer (0 Zeilen). Stand 29.09.2026 füllt der Projektor `obstore` (erster Volllauf läuft noch, Zwischenstände im Audit, Abschnitt 6.2). Strukturänderungen brauchen deshalb jetzt Migrationen, die bestehende Zeilen mitnehmen.                                          |
| Abgestimmte Nachbardokumente             | `docs/openbeatz-customer-segment-event-item-plan.md` (Segmentplan, belegt die Nummern 50005 bis 50009, 50012 bis 50019, 50021 bis 50024, 50033 bis 50038, 50050 bis 50054) und `docs/openbeatz-identity-resolution-spec.md` (belegt 50018, 50019 und die Migration `0006_identity_resolution.sql`). Dieses Dokument ist mit beiden nummerngleich abgestimmt (siehe 3.1). |

---

## 1. Zusammenfassung der Entscheidungen

1. **Ein gemeinsamer Artikelstamm für alle Quellen und Editionen.**
   - Ein Artikel (Tabelle 50030) ist eine fachliche Leistung, zum Beispiel „Wochenendticket“ oder „Campingpass“. Er gilt über TicketPAY, GET und Odoo hinweg.
   - Der Artikel gilt auch über alle Editionen von Open Beatz 2022 bis 2027. Er hat keinen Veranstaltungsbezug. Einzige Ausnahme sind editionsgebundene Pakete.

2. **Grenze zwischen Artikel und Variante (Odoo-Template und Odoo-Variante).**
   - Ein eigener Artikel entsteht nur, wenn innerhalb derselben Geschäftsbuchungsgruppe eines von drei Dingen abweicht: die Umsatzsteuer-Produktgruppe, die Produktbuchungsgruppe oder die Erlösposition.
   - Merkmale ohne Finanzwirkung sind Varianten, zum Beispiel Standard oder VIP, Geltungstag, Kapazität, Ort, Größe und Zeitfenster.
   - Grund: In Odoo hängen Steuer (`taxes_id`) und Kategorie (`categ_id`) am Template.

3. **Preisstufe, Verkaufskanal, Edition und Kundenpreisgruppe sind weder Artikel noch Variante.**
   - Sie stehen im Verkaufspreis (50041) und in der Artikelreferenz (50032).
   - Das erfüllt Anforderung 11 (Preisstufe als externe Referenz) und verhindert, dass Odoo je Edition hunderte Varianten bekommt.
   - Zum Vergleich der Editionen gibt es Preisphasen mit Phasenklasse (50043) und Veranstaltungstage (50023, aus dem Segmentplan übernommen).
   - **Abweichung vom Segmentplan:** Dort ist die Variante als „Edition plus Preisstufe“ entworfen (`26-P01`, `26-FREE`). Dieser Plan ersetzt Abschnitt 4.3 des Segmentplans in diesem Punkt; die Abstimmung erfolgt in Schritt 0.

4. **Freitickets sind kein eigener Artikel, sondern eine Ausgabeart.**
   - „Weekend Ticket (Free)“ ist derselbe Artikel und dieselbe Variante wie „Weekend Ticket (Preisstufe 3/10)“, nur mit Ausgabeart FREI.
   - 0 Prozent Umsatzsteuer und die Erlösposition `OB26-26-15-024` ergeben sich wie in Business Central aus zwei Matrizen: der Buchungsmatrix (Geschäftsbuchungsgruppe FREIKONTINGENT mal Produktbuchungsgruppe mal Edition) und der Umsatzsteuer-Buchungsmatrix (Geschäfts-Umsatzsteuergruppe UNENTGELTLICH). In Odoo entspricht das einer Steuerzuordnung (Fiscal Position).
   - Damit bleiben Segmente wie „Inhaber Wochenendticket“ vollständig.
   - **Aus GET allein lassen sich Freiartikel nicht erkennen.** Der GET-Tickettyp trägt keinen Zusatz „(Free)“: 16 939 GET-Tickets heißen „Weekend Ticket“. Das entspricht den 14 263 bezahlten Wochenendtickets plus 2 076 „Free“, 531 „Gewinnspiel“ und 66 „Handicapped“ aus TicketPAY (zusammen 16 936). Die Ausgabeart kommt deshalb nur über die Ticketbrücke (50003) aus TicketPAY.

5. **Die Nummer bleibt technisch stabil.**
   - `ob_item.item_no` bleibt `bigint` aus der Folge `ob_item_no_seq`.
   - Neu ist `item_code` (Code 20, Nummernserie AR). Kuratierte Artikel bekommen sprechende Codes wie `AR-EIN-WE`. Automatisch angelegte GET-Artikel bekommen `AR-G000123`, erzeugt aus `item_no`.
   - Ein Typwechsel von `item_no` würde Folge, Prüfregel, Sicht und Verträge brechen.

6. **Jede Geldzeile bekommt einen Artikel.**
   - Wo die Quelle kein Produkt liefert, gibt es Systemartikel: Aufladung, Wertaktivierung, Warenpfand, Kaution, Trinkgeld, Foodmarke, Aktionsrabatt, Kunden- und Anbietergebühren, Gutschein und Freiguthaben.
   - Reine Technikbewegungen sind **Bewegungsarten** und keine Artikel: Ticketeinlass, Chipwechsel, Geldtransfer, Rechteänderung über Schnittstelle, Altersprüfung und die Kopfzeilen der Pfandrückgabe. Ausnahme: Geldwirksame Anteile solcher Bewegungen (Freiguthaben beim Einlass, Verzehrguthaben der VIP-Tische, Gift-Korrekturen über Schnittstelle) bekommen einen Artikel.

7. **Finanzbehandlung je Produktbuchungsgruppe mit Freigabestatus.**
   - Folgendes wird **nie** automatisch als Umsatz behandelt: Guthaben, Gutschein, Warenpfand, Kaution, Trinkgeld, Spende und Freiguthaben.
   - Ohne freigegebene Zeile in der Buchungsmatrix wird kein Artikel mit `sale_ok = true` oder mit Steuer nach Odoo geschrieben.

8. **Zuordnung nur über Referenzen mit Nachweis.**
   - Deterministische Schlüssel (`fee_type` mit Vorzeichen, `product_key`, `product_variant_key`, `item_type`) dürfen automatisch verknüpfen. Die Methode heißt wie im Segmentplan `rule_verified`; der Nachweis beginnt mit `rule:`.
   - Namens- und Gruppenregeln erzeugen **nur Vorschläge**. Die Bestätigung erfolgt in der Prüfliste (50037), auch als Sammelbestätigung je Regel und Edition.
   - Regeln gelten je Edition. Neue Editionen erzeugen immer Vorschläge.
   - Buchungszeilen ohne bestätigte Referenz bleiben beim Artikel `unresolved`. So bleibt die Regel „kein unscharfes Abgleichen“ gewahrt.

9. **Ergebnis für Open Beatz 2026:** Die 206 TicketPAY-Produkte ergeben **20 Artikel mit 66 Varianten**. Kein Produkt fehlt, keines ist doppelt zugeordnet (per SQL geprüft). Innerhalb eines Artikels gibt es keinen Konflikt zwischen den Steuergruppen. Die Summen stimmen mit dem Inventar überein.

---

## 2. Ist-Analyse

### 2.1 TicketPAY-Artikel Open Beatz 2026 (Event 118605, Shop 11523)

**Mengen je Tabelle:**

| Tabelle                                                                 |       Zeilen | Bemerkung                                                                                                                         |
| ----------------------------------------------------------------------- | -----------: | --------------------------------------------------------------------------------------------------------------------------------- |
| `tp_product`                                                            |          206 | 205 `EventTicket` mit Status `expired`, 1 `EventPackage` (61930) mit Status `stopped`                                             |
| `tp_ticket`                                                             |       53 888 | Alle Tickets lassen sich einem Produkt zuordnen. 204 von 206 Produkten haben Tickets. `source_item_type` ist immer `EventTicket`. |
| `tp_sold_article`                                                       |            0 | Im Client abgeschaltet (`ticketpaySoldArticlesDisabledContract`)                                                                  |
| `tp_shop_order`                                                         |       29 710 | Darunter 2 358 Nachkäufe mit übergeordnetem Auftrag (Kanal `addon`)                                                               |
| `tp_transaction`                                                        |       16 426 | Die Zahlungssumme liegt deutlich unter der Auftragssumme und ist kein vollständiger Zahlungsnachweis.                             |
| `tp_voucher` / `tp_campaign` / `tp_cancellation`                        | 98 / 9 / 127 | –                                                                                                                                 |
| `tp_donation`, `tp_employee`, `ticketpay_ledger`, `ticketpay_analytics` |            0 | –                                                                                                                                 |

**Ticketkennzahlen:**

- **Ticketstatus:**

  | Status           | Tickets | davon eingecheckt |
  | ---------------- | ------: | ----------------: |
  | approved         |  45 349 |            42 648 |
  | invited          |   5 420 |             3 579 |
  | repersonalized   |   1 495 |                 7 |
  | sold             |   1 000 |                 0 |
  | deactivated      |     426 |                 4 |
  | timedout         |      72 |                 0 |
  | free             |      40 |                28 |
  | refunded         |      34 |                 0 |
  | uninvited        |      21 |                 0 |
  | claimed          |      15 |                 0 |
  | payment_required |      14 |                11 |
  | reserved         |       2 |                 0 |

- **Gültige Tickets** (approved, repersonalized, sold, claimed, free): 47 899 Tickets mit zusammen 5 810 582,10 Euro.
- **Zutrittsberechtigte Tickets** (gültige plus invited): 53 319. Eingeladene Tickets sind faktisch ausgegeben: 3 579 von 5 420 wurden eingecheckt. Siehe 5.9.
- **Check-in:** 46 277 Tickets, also 85,9 Prozent. Aussagekräftig ist die Kennzahl nur bei Zutrittsartikeln.
- **Ticketarten:**

  | Ticketart      | Tickets |
  | -------------- | ------: |
  | print          |  47 999 |
  | premium_ticket |   5 887 |
  | self_choose    |       2 |

**Kennzahlen je TicketPAY-Artikelgruppe** (Umsatz ist die Summe der Ticketpreise über alle Status):

| Gruppen-ID | Artikelgruppe                       | Produkte | Tickets |  Umsatz Euro | Preise Euro     | Umsatzsteuer     |
| ---------- | ----------------------------------- | -------: | ------: | -----------: | --------------- | ---------------- |
| 313939     | FREE TICKETS                        |       15 |   5 605 |     4 851,00 | 0 (Paket 1 543) | 0 und 19 Prozent |
| 313930     | WEEKEND TICKETS / „WEEKEND TICKET “ |       11 |  14 263 | 2 484 764,00 | 159 bis 229     | 7 Prozent        |
| 315366     | TWO DAYS TICKET                     |       18 |   1 136 |   207 965,00 | 174 bis 219     | 7 Prozent        |
| 313932     | VIP WEEKEND TICKET                  |       10 |   1 527 |   376 020,00 | 239 bis 299     | 7 Prozent        |
| 313940     | VIP TWO DAYS TICKET                 |       16 |     129 |    30 529,00 | 239 bis 284     | 7 Prozent        |
| 313931     | DAY TICKETS                         |       27 |  16 793 | 1 594 483,00 | 79 bis 119      | 7 Prozent        |
| 313933     | VIP DAY TICKETS                     |       24 |     524 |    84 330,00 | 149 bis 204     | 7 Prozent        |
| 315432     | CAMPING OPTIONEN                    |       32 |  11 045 |   891 396,00 | 70 bis 199      | 7 Prozent        |
| 322897     | BREAKFAST CLUB GRÜNER STADL         |        1 |     172 |     6 743,10 | 39,90           | 19 Prozent       |
| 315435     | ZUSATZARTIKEL CAMPING               |        4 |     725 |    61 525,00 | 42 bis 269      | 19 Prozent       |
| 315425     | ZUSATZARTIKEL FESTIVAL              |        3 |     593 |    17 264,00 | 12 bis 280      | 19 Prozent       |
| 313945     | UPGRADES                            |        1 |      80 |     3 386,80 | 0 (dynamisch)   | 7 Prozent        |
| 315436     | VIP UPGRADE OPTIONEN                |       10 |      51 |    22 600,00 | 200 bis 1 000   | 19 Prozent       |
| 315431     | SCHLIESSFÄCHER FESTIVAL             |       12 |     700 |    11 475,00 | 8 bis 30        | 19 Prozent       |
| 315437     | SCHLIESSFÄCHER CAMPING              |        2 |     297 |     8 939,00 | 28 bis 35       | 19 Prozent       |
| 320699     | EASY CAMPING                        |        9 |     178 |    16 246,00 | 11 bis 224      | 19 Prozent       |
| 320700     | PICK UP (FOR CAMPER)                |        7 |      36 |       920,00 | 11 bis 100      | 19 Prozent       |
| 320659     | DELUXE CAMPING                      |        4 |      34 |    25 835,00 | 830 bis 2 505   | 19 Prozent       |

**Muster in den Produktnamen:**

- **Grundartikel:** Weekend, Two Days (Tagespaare Fr+Sa und Sa+So) und Dayticket (Friday, Saturday, Sunday), jeweils als Standard und VIP.
- **Preisstufen:** Sie sind eigene Produkte der Form „(Preisstufe n/N)“. Es gibt 10 Stufen bei Weekend, VIP Weekend und den drei Campingpässen, 8 Stufen bei Two Days, VIP Two Days, Dayticket und VIP Dayticket.
- **Tageskasse:** eigenes Produkt „(Tageskasse)“ für Weekend, Two Days, Dayticket, Regular und Green Camping. Es gibt keine Tageskasse für VIP und Car Camping.
- **Freiartikel:** „(Free)“, „(Gewinnspiel)“, „(Handicapped)“ und „Backstage Guest (Free)“. Die meisten dieser Tickets tragen den Status invited (5 324 von 5 605, Kanal manager).
- **Doppelte Verkaufsartikel:** Die fünf Ausrüstungsgegenstände existieren doppelt, einmal als „Add on: …“ (EASY CAMPING) und einmal als „Basic Camping Upgrade: …“ (PICK UP), jeweils zum gleichen Preis.
- **Paket:** Das einzige Paket 61930 kostet 1 543 Euro, hat 0 Tickets, keine verknüpften Bestandteile und liegt fachlich falsch in FREE TICKETS.
- **VIP-Tische enthalten Verzehrguthaben:** Beim Einlass werden über GET für die Tischnamen zusammen rund 21 600 Freiguthaben-Credits gebucht, bei 22 600 Euro TicketPAY-Umsatz der Gruppe (siehe 2.4 und 4.2).
- **Nicht vorhanden:** Merchandise, Pfand, Parken, Gruppenticket, Crew-Artikel, Early Bird (die Rolle übernimmt Preisstufe 1) und Testartikel.

**Umsatzsteuer der Produkte:**

- 139 Produkte mit 7 Prozent: alle Zutritts- und Campingpässe sowie das Ticket-Upgrade.
- 53 Produkte mit 19 Prozent: Zusatzartikel, Schließfächer, Easy und Deluxe Camping, VIP-Tische, Breakfast Club und das Paket.
- 14 Produkte mit 0 Prozent: die Freiartikel.

### 2.2 TicketPAY-Gebühren

**Vorzeichenlogik:**

- **Positiv:** TicketPAY stellt dem Veranstalter den Betrag in Rechnung. Das ist Aufwand.
- **Negativ:** Der Kunde hat einen Zuschlag bezahlt, den TicketPAY **netto** an den Veranstalter weiterreicht.

**Die Kundengebühr folgt dem Steuersatz der Hauptleistung. Sie ist nicht einheitlich mit 7 Prozent gerechnet.**

- Zu 7 Prozent: −4,58 = 4,90 / 1,07 (5 083 Zeilen), −6,45 = 6,90 / 1,07 (4 138 Zeilen), −3,64 = 3,90 / 1,07.
- Zu 19 Prozent: −3,28 = 3,90 / 1,19 (557 Zeilen), −2,44 = 2,90 / 1,19, −1,60 = 1,90 / 1,19, −5,80 = 6,90 / 1,19.
- Die Beträge −8,22, −9,16, −11,03, −12,90 und −16,45 sind Summen dieser Sätze je Auftrag (zum Beispiel −8,22 = (4,90 + 3,90) / 1,07).
- **Prüfung je Auftrag:** Bei Aufträgen mit nur einem Steuersatz stimmt die negative Ticketgebühr in 22 293 von 22 669 Fällen (98,3 Prozent) auf 2 Cent genau mit „Summe der Listen-Kundengebühren der Tickets geteilt durch 1 plus Steuersatz des Produkts“ überein; mit pauschal geteilt durch 1,07 nur in 21 330 Fällen.
- **Gemischte Aufträge:** 1 072 Aufträge enthalten Tickets zu 7 und zu 19 Prozent. Bei ihnen passt keine der beiden Formeln zuverlässig (29 beziehungsweise 21 Treffer). 7 Aufträge haben eine Kundengebühr ohne bepreistes Ticket.

Das Inventar ging von „durchgehend geteilt durch 1,07“ aus. Diese Annahme ist damit widerlegt.

**Gebühren nach Art** (Anzahl und Summe positiv sowie negativ aus dem Inventar):

| fee_type                              | Name                                | positiv (Anzahl / Summe Euro)               | negativ (Anzahl / Summe Euro)                 |
| ------------------------------------- | ----------------------------------- | ------------------------------------------- | --------------------------------------------- |
| ticket_fee                            | Ticketgebühr                        | 47 023 / 24 451,96 (0,52 je Ticket)         | 23 798 / −220 877,23 (563 verschiedene Sätze) |
| booking_fee                           | Buchungsgebühr                      | 23 892 / 117 119,51 (2 Prozent vom Volumen) | –                                             |
| commission_fee                        | Zahlungsabwicklung (neun Zahlarten) | 13 846 / 81 172,15                          | –                                             |
| printing_fee_premium_ticket           | Druckgebühr Premiumticket           | 2 778 / 3 844,75                            | 2 776 / −5 507,46                             |
| printing_fee_ (Typname abgeschnitten) | Druckgebühr                         | –                                           | 2 / −4,67                                     |
| shipping_fee_de / _eu / _non_eu       | Versand                             | 2 778 / 7 002,00                            | 2 776 / −7 764,59                             |
| shipping_fee_ (Typname abgeschnitten) | –                                   | –                                           | 2 / −5,52                                     |
| repersonalization_fee                 | Umpersonalisierung                  | 1 871 / 7 484,00                            | 1 871 / −17 217,58                            |
| resale_percentage_fee                 | Weiterverkauf                       | 1 014 / 5 976,18                            | 1 014 / −12 555,83                            |
| gift_package                          | Geschenkverpackung                  | 220 / 440,00                                | 217 / −503,84                                 |
| refund_fee                            | Rücküberweisung                     | 17 / 34,00                                  | –                                             |
| voucher_fee                           | (ohne Namen)                        | 98 / 97,02                                  | –                                             |
| accessibility_fee                     | (ohne Namen)                        | 1 / 34,90                                   | –                                             |

**Aktueller Ladestand je Gebührenart** (Stand 15:55 Uhr, vorläufig):

| fee_type                    | Zeilen | Summe positiv Euro | Summe negativ Euro |
| --------------------------- | -----: | -----------------: | -----------------: |
| ticket_fee                  | 70 842 |          24 459,24 |        −220 947,70 |
| booking_fee                 | 23 897 |         117 156,71 |                  – |
| commission_fee              | 14 792 |          81 172,15 |                  – |
| printing_fee_premium_ticket |  5 557 |           3 845,40 |          −5 510,26 |
| shipping_fee_de             |  5 505 |           6 827,44 |          −7 574,47 |
| repersonalization_fee       |  3 742 |           7 484,00 |         −17 217,58 |
| resale_percentage_fee       |  2 028 |           5 976,18 |         −12 555,83 |
| gift_package                |    437 |             440,00 |            −503,84 |
| voucher_fee                 |     98 |              97,02 |                  – |
| shipping_fee_eu             |     32 |              93,44 |            −102,89 |
| shipping_fee_non_eu         |     20 |              83,60 |             −92,75 |
| refund_fee                  |     17 |              34,00 |                  – |
| shipping_fee_               |      2 |                  – |              −5,52 |
| printing_fee_               |      2 |                  – |              −4,67 |
| accessibility_fee           |      1 |              34,90 |                  – |

**Datenqualität der Gebühren:** `status`, `currency_code` und `payout` sind leer. Das Feld `percentage` wird nicht gespeichert. Eine Gebühr trägt nur den Auftrag (`order_row_id`), kein Produkt.

### 2.3 TicketPAY-Gutscheine und -Kampagnen

- **Gutscheine:** 98 Stück, alle zu Event 118605.
  - 96 haben den Status initialized, mit einem offenen Saldo von zusammen 2 090,20 Euro.
  - 2 haben den Status deactivated, mit zusammen 150,00 Euro. Dieser Betrag ist kein offener Saldo.
  - Keiner ist erstattet. `valid_from` und `currency_code` sind leer.
  - Die 98 Gutscheingebühren zu je 0,99 Euro passen genau zu den 98 Gutscheinen.
  - Codes werden nicht ausgegeben.
- **Kampagnen:** 9 Stück.
  - Die gespeicherten Beträge sind um den Faktor 100 zu hoch, weil Cent-Werte doppelt skaliert wurden.
  - „Corporate Benefits“ existiert dreimal, mit Tippfehlern (9777, 9821, 9924).
  - Kampagnen sind **keine Artikel**, sondern eine Marketingdimension.

### 2.4 GET-Artikel und Buchungskategorien (Stichprobe, Stand 15:55 Uhr)

**Stammdaten und Felder:**

- Der OB26-Schlüssel liefert über die Schnittstelle **keine Produktstammdaten**. Artikel existieren nur als Positionen in `get_transaction_item`.
- Die Migration `get-store/0006_derived_master_data.sql` (committet in 65772c5) leitet Produkte und Varianten aus den Positionen ab: `get_product` enthält 1 405 Zeilen mit `derivation = transaction_items`, bei 1 566 verschiedenen Produkt-IDs in den Verkaufspositionen. 161 Produkt-IDs haben also noch keinen abgeleiteten Stammsatz.
- Stammsätze gibt es für 30 Buchungskategorien und 4 Steuersätze: 0, 7, 7,8 und 19 Prozent. Der Satz 7,8 Prozent wird in keiner Position benutzt.
- **Ladefehler:** 829 434 Positionen tragen `accounting_category_source_id` und `accounting_category_name`, aber kein `accounting_category_row_id`. Alle betroffenen Quell-IDs existieren in `get_accounting_category`. Betroffen ist alles, was ab etwa 15:04 Uhr geladen wurde. Die Auswertungen unten verbinden die Kategorie deshalb über `source_id`.
- Vorzeichen: Positiv heißt, Guthaben wurde vom Chip abgebucht (Verkauf). Negativ heißt, Guthaben wurde auf den Chip gebucht (Aufladung, Aktivierung, Geschenk).

**Positionsarten:**

| item_type                     | Positionen |      Summe total (Credits) |        ohne Produkt-ID |
| ----------------------------- | ---------: | -------------------------: | ---------------------: |
| SellProduct                   |    908 648 |               3 501 173,27 | 370 017 (Systemzeilen) |
| TicketValidation              |     55 169 | −44 280,00 (fast nur Gift) |                   alle |
| TopupProduct                  |     29 987 |              −1 392 575,00 |                  keine |
| OnlineDeliveryValueActivation |     25 558 |              −1 369 185,00 |                   alle |
| TicketDeliveryValueActivation |     13 791 |              −1 260 580,00 |                   alle |
| TagRestoreToNewTagSrc / Dest  |     je 281 |                  ±9 625,58 |                   alle |
| MoneyTransfer                 |        105 |                       2,99 |                   alle |
| ApiChange                     |         79 |                     309,20 |                   alle |
| TicketOnlineValueActivation   |          5 |                    −275,00 |                   alle |

**Buchungskategorien mit Summen** (Positionen über alle Status, Summe total in Credits nur für Transaktionen mit Status Ok; Kategorie über `source_id` verbunden):

| category_key                                                                                  | Name                                                                              | Positionen | Summe Status Ok |
| --------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- | ---------: | --------------: |
| food.main                                                                                     | Speise                                                                            |    106 229 |      825 061,83 |
| bev.alcoholic.beer                                                                            | Bier                                                                              |     68 798 |      569 308,00 |
| bev.alcoholic.mix_spirits                                                                     | Spirituosen Mix                                                                   |     28 970 |      384 225,10 |
| bev.alcoholic.mix_spirits.energydrink                                                         | Spirituosen Mix „Engergydrink“ (Tippfehler in der Quelle)                         |     22 287 |      300 589,30 |
| bev.nonalcoholic.other                                                                        | Alkoholfreies Getränk divers                                                      |     55 125 |      212 859,40 |
| bev.alcoholic.mix_wine                                                                        | Wein Mix                                                                          |     15 410 |      184 875,50 |
| bev.nonalcoholic.water                                                                        | Wasser                                                                            |     34 542 |      155 731,08 |
| goods.merchandise                                                                             | Merchandise                                                                       |      3 675 |       89 129,00 |
| bev.alcoholic.spirits.shot                                                                    | Spirituosen Shot                                                                  |     10 207 |       81 054,00 |
| common.pawn                                                                                   | Pfand                                                                             |    505 070 |       77 904,25 |
| bev.nonalcoholic.energydrink                                                                  | Energydrink                                                                       |      7 717 |       39 242,80 |
| goods.general                                                                                 | Handelsware                                                                       |      5 024 |       36 793,92 |
| food.breakfast                                                                                | Frühstück                                                                         |      8 298 |       27 848,55 |
| bev.alcoholic.other                                                                           | Alkoholisches Getränk divers                                                      |      4 676 |       25 565,96 |
| food.snack                                                                                    | Beilage / Snack                                                                   |      4 391 |       21 427,66 |
| goods.tobacco                                                                                 | Tabak                                                                             |      2 020 |       21 261,36 |
| bev.alcoholic.wine                                                                            | Wein                                                                              |      1 851 |       18 437,50 |
| bev.nonalcoholic.coffee_tea                                                                   | Kaffee / Tee                                                                      |      1 568 |        8 865,95 |
| common.fee                                                                                    | Gebühr                                                                            |      2 016 |        3 803,50 |
| bev.alcoholic.sparkling_wine                                                                  | Schaumwein                                                                        |        204 |        2 179,50 |
| bev.nonalcoholic.softdrink                                                                    | Softdrink                                                                         |        336 |        1 741,00 |
| common.tip                                                                                    | Trinkgeld                                                                         |        694 |        1 409,87 |
| food.topping                                                                                  | Topping                                                                           |        155 |          184,00 |
| common.topup                                                                                  | TopUp                                                                             |     29 993 |   −1 389 523,00 |
| common.service                                                                                | Dienstleistung, gemischt: Wertaktivierungen, ApiChange und echte Dienstleistungen |     58 812 |   −2 541 980,30 |
| common.donation, common.discount, common.voucher, common.ticket, bev.alcoholic.spirits.bottle | nie benutzt                                                                       |          0 |               – |
| ohne Kategorie                                                                                | TicketValidation, TagRestore, MoneyTransfer                                       |     55 836 |      −44 027,01 |

Alle 30 Buchungskategorien und alle 10 Positionsarten sind in 4.6 zugeordnet.

**Befunde:**

- **Storno:** Ein Storno ist in GET ein **Status** (Canceled, 35 784 Transaktionen) und keine Gegenbuchung. Das Paar Refunded und PosRefund hebt sich spiegelbildlich auf.
- **Kassenwährung:** `item_currency_value_gross` zeigt nur die Bar- oder EC-Zahlung an der Kasse. Es ist kein Umsatz.
- **Systemschlüssel ohne Produkt-ID:**
  - `sys_m_se_pawn` und `sys_m_se_pawn_return` (Pfand; die Pfandart steht in `product_variant_key`)
  - `sys_m_se_discount` mit den Varianten `food_voucher` (Foodmarke, 7 Prozent), `riesenradflatrate` und `saturday_discount` (beide 19 Prozent)
  - `sys_tip` mit den Varianten `custom`, `percent_5.0000000000`, `percent_10.0000000000`, `percent_15.0000000000` (der Variantenschlüssel enthält die Nachkommastellen)
- **Aufladungen** (TopupProduct, immer mit Produkt-ID): `product_key` `topup-10` bis `topup-100`, `topup-custom` (neun Namensformen), `gift-custom` und ein Schlüssel in Form einer UUID für „TopUp (korrektur)“.
- **Pfandrückgabe:** Die Rückgabe hat eine Elternzeile mit Produkt-ID und Wert 0, zum Beispiel „Becher Retour“ (über 134 000 Positionen). Dazu kommt eine negative Pfandzeile des Systemschlüssels.
- **Kautionen:** Kaution Matte, Zelt und Zubehör laufen mit 0 Euro.
- **Uneinheitliche Produkte:** Jede Verkaufsstelle führt eigene Produkt-IDs. 62 Namen haben mehrere IDs, zum Beispiel „Coca-Cola“ und „Halskette“. Die Kategoriezuordnung ist uneinheitlich (Aperol Spritz, Espresso, Pommes, Sommerzeit Secco). 21 Merchandise-Positionen tragen 0 Prozent Steuer.
- **Unklare Dienstleistungen mit 0 Prozent:** Die Produkte „1“ bis „6“ in `common.service` summieren sich auf 34 730 Credits. Das ist kein Kleinbetrag.
- **Ticketeinlass:** TicketValidation-Positionen tragen den Ticketnamen. Außerdem enthält `get.get_ticket.ticket_type_name` den TicketPAY-Produktnamen **ohne** Preisstufe und **ohne** „(Free)“.
  - Die Schreibweise weicht ab: „2 Days Ticket Sa+Su“ steht auch für das Standardticket (TicketPAY: „Two Days Ticket Sa+So“). „Add on: Easy Chair“ hat ein doppeltes Leerzeichen. „Tandemfallschirmsprung“ fehlt der Zusatz „(Saturday & Sunday)“. „VIP Stehtisch Sonntag“ und „VIP Tisch Sonntagnachmittag / -abend“ weichen von TicketPAY ab.
  - Der GET-Tickettyp unterscheidet „Add on“ und „Basic Camping Upgrade“ nicht zuverlässig: „Add on: Easy Table“ zählt 12 Tickets, TicketPAY hat 7 „Add on“ und 5 „Basic Camping Upgrade“.
  - Es gibt Einlassnamen ohne TicketPAY-Gegenstück: Artist, Crew Standard, Crew mit Backstage / AAA, Influencer-Varianten, Producely, Global Worker, Managerkonten, „0 Test Ticket“, „WeekendAndCamping“ und „VIP Upgrade“.
  - **Geld beim Einlass:** TicketValidation bucht zusammen −43 680 Gift-Credits. Davon entfallen rund 21 600 auf die VIP-Tische und Stehtische, rund 21 280 auf Producely und die Influencer-Zugänge, rund 1 400 auf Wochenend-, VIP-Wochenend- und Zwei-Tage-Tickets.
- **Schnittstellenänderungen:** ApiChange enthält neben Rechteänderungen auch Gift-Korrekturen („Remove Wrong Gift“ +209,20, „Remove 300 GIFT“ +300) und „TopUp Cash Correction“ (−200).
- **Datenschutz:** `get_transaction_item.product_ean` enthält bei **allen** 55 169 TicketValidation-Positionen **Ticket-Barcodes im Klartext**. Die Namen von TagSwap, TagRepair und MoneyTransfer enthalten Chipkennungen. `get_ticket.ticket_type_name` enthält bei Managerkonten Firmen- und teilweise Inhabernamen.

### 2.5 Datenqualitätsprobleme, die die Artikelstruktur betreffen

1. **Gruppenname in zwei Fassungen:** Gruppe 313930 heißt teils „WEEKEND TICKETS“ (mit Slug), teils „WEEKEND TICKET “ (Leerzeichen am Ende, ohne Slug). Nur bei vier Gruppen ist ein Slug gesetzt.
2. **Leere Felder:** `name_en`, `article_variant` und `webmaster_fees_cents` sind überall leer. Merkmale wie Tag, Stufe, Kapazität und Ort stehen nur im Namen.
3. **Nicht übernommene Felder:** Die TicketPAY-Produktfelder `extra_article`, `stats_group`, `visibility`, `tags`, `min_order`, `max_order`, `priority`, `non_refundable` und `pos_possible` übernimmt das Mapping nicht. Bei Tickets fehlen `ticket_name`, `original_price`, `ticket_fee`, `vat_percentage`, `tags` und `channel`.
4. **Uneinheitliche Schreibweisen:** „Sa+So“ neben „Sa+Su“, „Two Days“ neben „2 Days“, englische neben deutschen Tagesnamen, Gruppennamen gemischtsprachig und in Großbuchstaben.
5. **Preis 0 bei 15 Produkten:** die 14 Freiartikel und das Ticket-Upgrade. Das Ticket-Upgrade hat eine Kundengebühr von 12,90 Euro, und die Tickets tragen Preise von 5 bis 120 Euro.
6. **Freiartikel mit bepreisten Tickets:** 40 Tickets mit 15 bis 200 Euro in 6 Produkten, davon 25 mit Status approved, 14 mit Status payment_required (11 davon eingecheckt) und 1 mit Status timedout. Zusätzlich tragen 5 Tickets in bepreisten Produkten den Status free bei Preisen von 88 bis 109 Euro.
7. **Nullpreis bei bepreisten Produkten:** 2 594 approved-Tickets mit Preis 0 (990 aus Weiterverkauf, 1 561 aus dem Shop, 43 aus Nachkauf). Die Ursache ist nicht belegt. Weitere 107 Tickets sind reduziert. Auch „Lotus Belle 6P“ hat ein Ticket mit Preis 0.
8. **Kassenpreis weicht vom Onlinepreis ab:** Green Camping PS10 (93 gegenüber 91), Regular Camping PS09 (86 gegenüber 84), Regular Camping PS10 (88 gegenüber 84) und Breakfast Club (39,90 gegenüber 32,50).
9. **Kundengebühr wechselt uneinheitlich:** Der Wechsel von 4,90 auf 6,90 Euro liegt je Artikel bei einer anderen Stufe; bei „Two Days Ticket Fr+Sa“ springt sie nach Stufe 6 sogar zurück auf 4,90. Preisstufen springen unregelmäßig, und Stufen laufen parallel. Kontingente liefert der Export nicht.
10. **Verkaufsbeginn 2024 bei den Freiartikeln:** Die Stammsätze wurden aus dem Vorjahr kopiert.
11. **Unbrauchbare Ticketfelder:** `paid` ist bei allen 53 888 Tickets falsch. `amount` ist leer, nur `price` ist gefüllt.
12. **Stornierungen:** Keine der 127 Stornierungen ist verknüpft (`related_record_row_id` leer). Den 426 deactivated- und 34 refunded-Tickets stehen nur 125 Ticketstornos gegenüber.
13. **Check-in bei Zusatzartikeln:** Er liegt bei 0 bis 15 Prozent (Battery Box, Easy Camping, Schließfach Camping und andere). Die Kennzahl gilt nur für Zutritt.
14. **Kampagnenbeträge:** Faktor 100 zu hoch.
15. **Leerer Eventbezug bei 2022:** Die 133 Produkte von 2022 haben `event_row_id` leer, obwohl der Event-Stammsatz existiert.
16. **Eingeladen heißt ausgegeben:** 3 579 von 5 420 invited-Tickets wurden eingecheckt, davon 65 in bepreisten Produkten. Eine Einladung ist also keine bloße Kontingentbelegung.
17. **GET-Kategorie nicht aufgelöst:** siehe Ladefehler in 2.4.

### 2.6 Aktuelles Modell im Repository (mit Datei und Zeile)

**Kanonischer Speicher `packages/openbeatz-store`**

| Objekt                                                            | Fundstelle                                                                                                                                                                                                                                                                                    | Stand                                                                                                                                                                                                                                                                                                                                                        |
| ----------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Artikelstamm `openbeatz.ob_item` (50030)                          | `src/schema.ts:457-487`, `migrations/0000_openbeatz_store.sql:194-206`                                                                                                                                                                                                                        | `row_id`, `item_no` (bigint, Standardwert aus `ob_item_no_seq`, `0000:197`), `display_name`, `item_kind`, `status`, `base_unit` (freier Text), `source_of_truth`. Es fehlen Kategorie, Steuer, Preis, Variante und Veranstaltungsbezug.                                                                                                                      |
| Folge und Prüfregeln                                              | `0000:13`; `0001_openbeatz_store_operational_guards.sql:11-14` (Folge OWNED BY `item_no`, DEFAULT nextval), `0001:67` (`ob_item_no_positive`), `0001:68` (`ob_item_kind_valid`: product, admission, service, credit, unknown), `0001:69` (`ob_item_status_valid`: active, inactive, archived) | –                                                                                                                                                                                                                                                                                                                                                            |
| Vertrag                                                           | `src/contracts.ts:107-121` (`openbeatzItemSchema`)                                                                                                                                                                                                                                            | –                                                                                                                                                                                                                                                                                                                                                            |
| Verknüpfung `openbeatz_link.ob_item_source_link` (Teil von 50002) | `schema.ts:567-597`, `0000:209-222`, Prüfregeln `0001:115-121`, eindeutiger Teilindex `0001:134-136` (ein aktiver Artikel je Quelldatensatz)                                                                                                                                                  | `link_method`: `source_verified` oder `manual_verified`. Der Auslöser `validate_source_link_resource` (`0001:189-228`) erlaubt `source_verified` nur für `get:products`, `get:product_variants` und `ticketpay:products` (Zeile 208-211).                                                                                                                    |
| Beziehungen `ob_source_relation`                                  | `schema.ts:320-369`, `0003_source_relationships.sql:1-85`                                                                                                                                                                                                                                     | Beziehungsart `item` ist erlaubt. Beziehungen über Systemgrenzen sind verboten (`0003:63-65`).                                                                                                                                                                                                                                                               |
| Brücke `ob_source_bridge` (50003)                                 | `schema.ts:371-423`, `0005_source_bridge.sql:84-128`                                                                                                                                                                                                                                          | Nur Tickets (`barcode_hmac`, `external_ticket_id_hmac`). Es gibt keine Artikelbrücke.                                                                                                                                                                                                                                                                        |
| Buchungsprüfung `validate_canonical_posting_links`                | `0003:98-185`, ersetzt in `0005_source_bridge.sql:236-275` (Regel für `item_row_id` in Zeile 261-266)                                                                                                                                                                                         | Ein Artikel an der Buchungszeile braucht eine aktive Verknüpfung am Quelldatensatz der Buchung oder eine Beziehung zu einem verknüpften Datensatz beziehungsweise eine Brücke. Die Methode der Verknüpfung muss gleich `relation_resolution` der Zeile sein; über Beziehungen gilt `source_verified` nur mit `source_verified` an Beziehung und Verknüpfung. |
| Buchungszeile `ob_posting_line` (Sichten 50200 bis 50203)         | `schema.ts:674-788`, Prüfregel `ob_posting_line_resolution_valid` (`0001:156-160`), Sperre gegen Ändern und Löschen (`0001:382-391`)                                                                                                                                                          | Nur `item_row_id` und `item_quantity_delta`. **Eine** Spalte `relation_resolution` für Debitor, Artikel und Veranstaltung zusammen: `unresolved` verlangt, dass alle drei leer sind. Die Tabelle ist nur anfügbar (append-only). Buchungsart `product_variant_observed` (`schema.ts:85`) ohne Ziel.                                                          |
| Buchungsbeleg `openbeatz_ledger.ob_posting_group`                 | `0000:225-240`                                                                                                                                                                                                                                                                                | Bestehende Tabelle für die Gruppierung von Buchungszeilen je Beobachtung. **Nicht** zu verwechseln mit den neuen Buchungsgruppen 50055 bis 50058.                                                                                                                                                                                                            |
| Tageskennzahl `openbeatz_analytics.ob_item_daily_metric`          | `schema.ts:837-889`, `0004_null_distinct_keys.sql:4-9`                                                                                                                                                                                                                                        | –                                                                                                                                                                                                                                                                                                                                                            |
| Leseansicht `v_openbeatz_item_activity`                           | `0001:443-482` (nutzt `item_no`, `0001:466`)                                                                                                                                                                                                                                                  | –                                                                                                                                                                                                                                                                                                                                                            |
| Bekannte Quellressourcen                                          | `schema.ts:37-78`, `0005:24-50`                                                                                                                                                                                                                                                               | `ticketpay:fees`, `ticketpay:vouchers` und `get:transaction_items` sind bereits bekannte Ressourcen.                                                                                                                                                                                                                                                         |
| README                                                            | `packages/openbeatz-store/README.md`                                                                                                                                                                                                                                                          | Die Aussage „A GET transaction has no validated product-line relation“ ist veraltet.                                                                                                                                                                                                                                                                         |

**TicketPAY-Speicher `packages/ticketpay-store`:**

- `tp_product` (`src/schema.ts:378-418`): `article_group` und `article_variant` nur als jsonb, dazu `vat_percentage`.
- `tp_ticket` (`src/schema.ts:539-597`).
- `tp_sold_article` (`src/schema.ts:599-635`): ohne Menge und Steuer.
- `tp_fee` (`src/schema.ts:790-831`): ohne Produktbezug und ohne `percentage`.
- `ticketpay_ledger.tp_posting_line` (`src/schema.ts:889` folgende).
- Migrationen: `0000` bis `0006`.

**GET-Speicher `packages/get-store`:**

- `get_product` (`src/schema.ts:572-605`) und `get_product_variant` (`src/schema.ts:607-640`): Kategorie nur als Text, `tax_rate` ohne Fremdschlüssel.
- `get_accounting_category` (`src/schema.ts:642-651`).
- `get_transaction_item` (`src/schema.ts:737-798`, `migrations/0005_transaction_items.sql`): `product_ean` im Klartext.
- `get_tax_rate` (`src/schema.ts:800-817`).
- **Abgeleitete Stammdaten** (`migrations/0006_derived_master_data.sql`, committet in 65772c5; `packages/source-store-loader/src/get-mapping.ts:179-290`): Die Datenbank-Prüfregeln sind je Tabelle richtig (Produkt und Variante: `provider`, `transaction_items`; Verkaufsstelle und Kasse: `provider`, `transactions`), und der Loader schreibt passende Werte. Nur die TypeScript-Aufzählung in `src/schema.ts:387, 488, 587, 623` lässt überall drei Werte zu. Das ist eine Ungenauigkeit im Code, kein Laufzeitfehler.

**Loader:**

- `packages/source-store-loader/src/ticketpay-mapping.ts`: übernimmt die genannten Produkt-, Ticket- und Gebührenfelder nicht.
- `packages/source-store-loader/src/get-mapping.ts`: löst bei neueren Positionen `accounting_category_row_id` nicht auf (2.4).
- `packages/ticketpay-client/src/models/index.ts`: Die Felder sind im `ticketpayProductSchema` nicht ausdrücklich enthalten und bleiben nur über `passthrough` erhalten.

**Odoo-Anbindung:**

- `packages/odoo-workflows/src/odoo-standard-adapter.ts`:
  - `UpsertProductInput` in Zeile 114-130 kennt nur `name`, `saleOk`, `purchaseOk` und `values`.
  - `products.upsertTemplate` steht in Zeile 282-293, die Fähigkeitsprüfung in Zeile 346-352.
  - Methoden für Variante, Attribut, Kategorie und Steuer fehlen.
- `packages/ticketpay-to-odoo/src/workflows/ticketpay-to-odoo-sync.ts:224-281` (`syncProduct`): schickt je Quellprodukt `name`, `productType`, `listedAmountCents` und `eventIdentity`.
- `packages/get-to-odoo/src/workflows/get-to-odoo-sync.ts:141-190` (`syncProduct`): erwartet den GET-Stammdatenendpunkt. Der liefert 0 Produkte, also kommen heute keine GET-Artikel in Odoo an.
- `odoo_addons/openbeatz_event_marketing/models/ingestion.py`, `_ingest_product_definition` (Zeile 134-153): legt ein Template je Quellprodukt an.
- `odoo_addons/openbeatz_marketing_campaigns/models/segment.py:9-39`: filtert nur auf eine einzelne Variante (`product_id`).
- `odoo_addons/openbeatz_event_marketing/models/engagement.py:13-33`.
- Staging-Katalog laut `docs/odoo-ob26-product-catalog.md:76-86`: 20 Templates und 125 Varianten in „OpenBeatz / Ticketkatalog“, nicht verkaufsfähig, Preise 0.

**Auswertung und Kundenreise:**

- `packages/ticketpay-to-analytics/src/index.ts`: Produktprojektion in Zeile 69-96 und 677-700, Ticket zu Produkt in Zeile 773-781, `sold_articles` abgeschaltet in Zeile 434.
- `packages/analytics-store/src/schema.ts`: `tp_product_dim` (Zeile 256-316) gilt nur für TicketPAY. `tp_ticket_fact.product_source_ref` (Zeile 523) ist Text ohne Fremdschlüssel. `tp_sold_article_fact` (Zeile 567-597) hat keinen Produktbezug.
- `packages/analytics-core/src/index.ts:41`: kennt nur die Dimension `product`.
- `packages/customer-journey`: `src/model.ts:44-56`, `src/match.ts:231-245` und `276-351`. `src/format.ts:71` gibt den **Barcode im Klartext** aus.

**Dokumentation:**

- `docs/openbeatz-unified-data-model.md`:
  - Zeile 30-42, 66-71 und 137-153 beschreiben 50030 mit `Event_No` und `Item_Type` (Admission, Upgrade, Camping, F&B, Merchandise, Credit, Fee) sowie 50031 (Variantencode mit 10 Zeichen) und 50032.
  - Zeile 214-244 enthält den Tabellenkatalog.
  - **Widerspruch zum Code:** Nummerntyp, Artikelarten und Veranstaltungsbezug stimmen nicht mit dem Code überein.
- `docs/openbeatz-customer-segment-event-item-plan.md` (Segmentplan): vergibt 50021 bis 50024 (Festival, Veranstaltungsort, Veranstaltungstag, Veranstaltungsreferenz), 50033 bis 50038 (Kategorie, Merkmal, Merkmalswert, Zuordnungsregel, Prüfposten, Quellkategoriezuordnung) und 50050 bis 50054 (Segmente). Er plant `0006_event_master.sql`, `0007_item_catalog.sql` bis `0013_…` und die Methode `rule_verified`. Frei sind laut Segmentplan 50025 bis 50029, 50039, 50041 bis 50049 und 50055 bis 50099.
- `docs/openbeatz-identity-resolution-spec.md`: Die Schutzregel G5 liest `ob_item.item_kind = 'admission'` (Zeile 207). Die Spezifikation belegt `openbeatz-store/migrations/0006_identity_resolution.sql` (Zeile 4 und 220).

**Abhängigkeiten, die zu beachten sind:**

- Migrationsnummer 0006 ist doppelt beansprucht (Identitätsauflösung und Segmentplan); dieser Plan vergibt deshalb keine festen Nummern (siehe 6.2).
- Alle Pakete führen ein Migrationsjournal unter `migrations/meta/`.

---

## 3. Zielstruktur

### 3.1 Tabellenübersicht

- **Belegte Nummern bleiben:** 50000 bis 50004, 50010, 50011, 50020, 50030 bis 50032, 50040, 50100 bis 50102, 50110, 50111, 50120, 50121 und 50200 bis 50203.
- **Aus dem Segmentplan übernommen, mit gleicher Bedeutung:** 50021 bis 50024 (Veranstaltung), 50033 bis 50038 (Artikelkatalog). 50050 bis 50054 bleiben den Segmenten vorbehalten.
- **Neu in diesem Plan:** 50039, 50041 bis 50046 und 50055 bis 50060.
- **Posten bleiben Sichten:** 50200 bis 50203 bleiben Sichten auf `ob_posting_line` und werden keine eigenen Tabellen. So gibt es keine doppelte Wahrheit.

| Nummer | Name                                                               | Postgres-Tabelle                                 | Art                                                                                                                                      |
| ------ | ------------------------------------------------------------------ | ------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------- |
| 50020  | OB Event                                                           | `openbeatz.ob_event`                             | erweitert um Editionsfelder, wie im Segmentplan                                                                                          |
| 50021  | OB Festival                                                        | `openbeatz.ob_festival`                          | aus dem Segmentplan                                                                                                                      |
| 50023  | OB Event Day (Veranstaltungstag)                                   | `openbeatz.ob_event_day`                         | aus dem Segmentplan; ersetzt den früher geplanten „Festivaltag“                                                                          |
| 50024  | OB Event Reference                                                 | `openbeatz_link.ob_event_reference`              | aus dem Segmentplan                                                                                                                      |
| 50030  | OB Item (Artikel)                                                  | `openbeatz.ob_item`                              | erweitert                                                                                                                                |
| 50031  | OB Item Variant (Variante)                                         | `openbeatz.ob_item_variant`                      | neu (war geplant)                                                                                                                        |
| 50032  | OB Item Reference (Artikelreferenz)                                | `openbeatz_link.ob_item_reference`               | neu (war geplant)                                                                                                                        |
| 50033  | OB Item Category (Kategorie)                                       | `openbeatz.ob_item_category`                     | neu, wie Segmentplan                                                                                                                     |
| 50034  | OB Item Attribute (Merkmal)                                        | `openbeatz.ob_item_attribute`                    | neu, wie Segmentplan                                                                                                                     |
| 50035  | OB Item Attribute Value (Merkmalswert)                             | `openbeatz.ob_item_attribute_value`              | neu, wie Segmentplan                                                                                                                     |
| 50036  | OB Item Mapping Rule (Zuordnungsregel)                             | `openbeatz_link.ob_item_mapping_rule`            | neu, Nummer wie Segmentplan (Schema dort `openbeatz`, hier `openbeatz_link`; in Schritt 0 festlegen)                                     |
| 50037  | OB Item Mapping Review Entry (Prüfliste)                           | `openbeatz_link.ob_item_mapping_review`          | neu, wie Segmentplan                                                                                                                     |
| 50038  | OB Source Category Mapping (Quellkategoriezuordnung)               | `openbeatz_link.ob_source_category_map`          | neu, wie Segmentplan; trägt die Vorbelegung aus TicketPAY-Artikelgruppe, GET-Buchungskategorie, GET-`item_type` und TicketPAY-`fee_type` |
| 50039  | OB Item Variant Attribute (Merkmal der Variante)                   | `openbeatz.ob_item_variant_attribute`            | neu                                                                                                                                      |
| 50041  | OB Item Sales Price (Verkaufspreis, Preisstufe, Kanal, Ausgabeart) | `openbeatz.ob_item_sales_price`                  | neu                                                                                                                                      |
| 50042  | OB Item Package Component (Paketbestandteil)                       | `openbeatz.ob_item_package_component`            | neu; ersetzt `ob_item_bundle_line` des Segmentplans                                                                                      |
| 50043  | OB Price Phase (Preisphase)                                        | `openbeatz.ob_price_phase`                       | neu                                                                                                                                      |
| 50044  | OB Allotment (Kontingent)                                          | `openbeatz.ob_allotment`                         | neu                                                                                                                                      |
| 50045  | OB Unit of Measure (Einheit)                                       | `openbeatz.ob_unit_of_measure`                   | neu                                                                                                                                      |
| 50046  | OB Issue Type (Ausgabeart)                                         | `openbeatz.ob_issue_type`                        | neu                                                                                                                                      |
| 50055  | OB Product Posting Group (Produktbuchungsgruppe)                   | `openbeatz_ledger.ob_product_posting_group`      | neu                                                                                                                                      |
| 50056  | OB VAT Product Posting Group (Umsatzsteuer-Produktgruppe)          | `openbeatz_ledger.ob_vat_product_posting_group`  | neu                                                                                                                                      |
| 50057  | OB Business Posting Group (Geschäftsbuchungsgruppe)                | `openbeatz_ledger.ob_business_posting_group`     | neu                                                                                                                                      |
| 50058  | OB VAT Business Posting Group (Geschäfts-Umsatzsteuergruppe)       | `openbeatz_ledger.ob_vat_business_posting_group` | neu                                                                                                                                      |
| 50059  | OB General Posting Setup (Buchungsmatrix)                          | `openbeatz_ledger.ob_general_posting_setup`      | neu                                                                                                                                      |
| 50060  | OB VAT Posting Setup (Umsatzsteuer-Buchungsmatrix)                 | `openbeatz_ledger.ob_vat_posting_setup`          | neu                                                                                                                                      |

Der Name `ob_item_name_synonym` aus dem Segmentplan wird als Nachschlagetabelle des Normalisierers N1 übernommen (keine eigene Tabellennummer).

**Konventionen für alle neuen Tabellen:**

- `row_id` (uuid, Primärschlüssel), `tenant_key`, `created_at`, `updated_at` beziehungsweise `observed_at` und `mapping_version`.
- Jeder eindeutige Schlüssel beginnt mit `tenant_key`.
- Mandanten-Zugriffsregel und Leserechte wie in den Migrationen `0001` und `0002`.
- Fachliche Codes sind Text mit höchstens 20 Zeichen. Tabellen verweisen intern über `row_id`.

### 3.2 Felder und Schlüssel

**50020 OB Event (Erweiterung, gleich wie Segmentplan)**

| Feld                                   | Typ         | Regel                                                                                          |
| -------------------------------------- | ----------- | ---------------------------------------------------------------------------------------------- |
| `festival_code`                        | text(20)    | Verweis auf 50021, zum Beispiel `OPENBEATZ`; leer bei `event_kind` ungleich `festival_edition` |
| `edition_code`                         | text(10)    | eindeutig je Festival, zum Beispiel „OB26“; Pflicht, bevor Verkaufspreise entstehen            |
| `edition_year`                         | smallint    | 2022 bis 2027                                                                                  |
| `event_kind`                           | text        | `festival_edition`, `test`, `side_event`, `other`                                              |
| `presale_starts_at`, `presale_ends_at` | timestamptz | Grundlage für Preisphasen                                                                      |

Festivalbeginn und -ende ergeben sich aus 50023 (erster und letzter Tag mit `is_festival_day`). Das Testevent 108756 bekommt `event_kind = test`. Die Doublette 109885 bekommt `event_kind = other` und wird über 50024 als Nebenreferenz der Edition 2025 geführt. Beide werden aus Vergleichen ausgeschlossen.

**50030 OB Item (Erweiterung von `ob_item`)**

| Feld                               | Typ      | Pflicht | Bedeutung                                                                                                                                                                                           |
| ---------------------------------- | -------- | ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `item_no`                          | bigint   | ja      | **unverändert**, Standardwert aus `ob_item_no_seq`                                                                                                                                                  |
| `item_code`                        | text(20) | ja      | **neu**, eindeutig. Kuratierte Artikel bekommen einen manuellen Code (zum Beispiel `AR-EIN-WE`), sonst setzt ein Auslöser `'AR-G' ∥ lpad(item_no::text, 6, '0')`. Prüfregel `^AR-[A-Z0-9-]{1,17}$`. |
| `display_name`                     | text     | ja      | wie heute, Deutsch, ohne Preisstufe                                                                                                                                                                 |
| `display_name_en`                  | text     | nein    | neu                                                                                                                                                                                                 |
| `item_kind`                        | text     | ja      | Wertebereich erweitert (siehe unten)                                                                                                                                                                |
| `item_category_row_id`             | uuid     | ja      | neu, Verweis auf 50033; muss ein Blatt sein                                                                                                                                                         |
| `product_posting_group_code`       | text     | ja      | neu, Verweis auf 50055, Vorbelegung aus der Kategorie                                                                                                                                               |
| `vat_product_posting_group_code`   | text     | ja      | neu, Verweis auf 50056, Vorbelegung aus der Kategorie; der Artikel entscheidet                                                                                                                      |
| `base_unit_code`                   | text     | ja      | ersetzt den freien Text `base_unit`, Verweis auf 50045                                                                                                                                              |
| `admission_relevant`               | boolean  | ja      | neu: nur dann ist der Check-in eine gültige Kennzahl                                                                                                                                                |
| `excluded_from_customer_kpi`       | boolean  | ja      | neu, wie Segmentplan (zum Beispiel Akkreditierung)                                                                                                                                                  |
| `is_system_item`                   | boolean  | ja      | neu: Artikel ohne Quellprodukt (Aufladung, Pfand, Gebühr)                                                                                                                                           |
| `sale_allowed`, `purchase_allowed` | boolean  | ja      | neu, entspricht `sale_ok` und `purchase_ok` in Odoo                                                                                                                                                 |
| `odoo_sync_level`                  | text     | ja      | neu: `item` (eigenes Template), `collective` (über Sammelartikel), `none`                                                                                                                           |
| `collective_item_row_id`           | uuid     | nein    | neu, Ziel-Sammelartikel für Odoo                                                                                                                                                                    |
| `edition_event_row_id`             | uuid     | nein    | neu, nur für editionsgebundene Artikel (Pakete)                                                                                                                                                     |
| `predecessor_item_row_id`          | uuid     | nein    | neu: Herkunftslinie, wenn ein Artikel in einer späteren Edition fachlich ersetzt wird                                                                                                               |
| `status`                           | text     | ja      | `active`, `inactive`, `archived` und neu `review` (Prüfregel `ob_item_status_valid` in `0001:69` erweitern)                                                                                         |
| `blocked`                          | boolean  | ja      | neu, Sperre für die Buchung                                                                                                                                                                         |
| `source_of_truth`                  | text     | ja      | wie heute                                                                                                                                                                                           |

**Werte für `item_kind`:**

- **Bestehend:** `admission`, `service`, `credit`, `unknown`. Dazu `product`, das als veraltet gilt und nicht neu vergeben wird. Es bleibt aus Kompatibilitätsgründen in der Prüfregel.
- **Neu:** `accreditation`, `camping`, `accommodation`, `rental`, `add_on`, `upgrade`, `package`, `food_beverage`, `merchandise`, `goods`, `gift_credit`, `deposit`, `security_deposit`, `voucher`, `tip`, `donation`, `fee_customer`, `fee_provider`, `discount`.
- **Abgleich mit dem Segmentplan:** Dessen Werte `addon`, `experience`, `fnb` und `fee` werden auf `add_on`, `service`, `food_beverage` und `fee_customer` beziehungsweise `fee_provider` abgebildet; die feinere Liste hier gilt.

**Zuordnung zum `Item_Type` des Dokuments:**

| Item_Type (Dokument) | item_kind                                          |
| -------------------- | -------------------------------------------------- |
| Admission            | admission, accreditation, package                  |
| Camping              | camping, accommodation, rental                     |
| Upgrade              | upgrade, add_on, service                           |
| F&B                  | food_beverage                                      |
| Merchandise          | merchandise, goods                                 |
| Credit               | credit, gift_credit, voucher                       |
| Fee                  | fee_customer, fee_provider                         |
| neu                  | deposit, security_deposit, tip, donation, discount |

**Schlüssel und Prüfregeln für 50030:**

- Eindeutig sind (`tenant_key`, `row_id`), (`tenant_key`, `item_no`) und (`tenant_key`, `item_code`).
- **Neue Prüfregel für die Schutzregel G5:** `item_kind = 'admission'` ist nur zulässig, wenn die Kategorie unter `ERL-EIN` liegt und nicht `ERL-EIN-BER` oder `ERL-EIN-AKK` ist.

**50031 OB Item Variant**

| Feld                            | Typ      | Bedeutung                                                                                                                                 |
| ------------------------------- | -------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `item_row_id`                   | uuid     | Verweis auf 50030                                                                                                                         |
| `variant_code`                  | text(20) | zum Beispiel `VIP-SA` oder `INF-LPB-FR`; ohne Merkmale `STANDARD`. Das Datenmodell-Dokument sah 10 Zeichen vor; es wird auf 20 angepasst. |
| `description`, `description_en` | text     | –                                                                                                                                         |
| `default_location_code`         | text     | später Verweis auf 50040, zum Beispiel INFIELD oder CAMPGROUND                                                                            |
| `festival_day_mask`             | bit(7)   | Tage relativ zum Festivalbeginn; nur wenn abweichend vom Artikel                                                                          |
| `status`                        | text     | `active`, `blocked`                                                                                                                       |
| `sort_order`                    | integer  | –                                                                                                                                         |

- **Schlüssel:** eindeutig (`tenant_key`, `item_row_id`, `variant_code`).
- **Regel:** Jeder Artikel hat mindestens eine Variante. Artikel ohne variantenbildende Merkmale haben genau die Variante `STANDARD`. So verweist jede Buchungszeile auf eine Variante. (Eine Pflicht-Variante `STANDARD` bei jedem Artikel würde den Varianten von AR-EIN-WE, AR-EIN-2T und anderen widersprechen.)
- Die Felder `event_row_id`, `price_tier`, `price_type` und `list_amount_cents` des Segmentplans gehören nicht an die Variante, sondern in 50041.

**50032 OB Item Reference**

| Feld                                                                          | Typ  | Bedeutung                                                                                                                             |
| ----------------------------------------------------------------------------- | ---- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `item_row_id`, `item_variant_row_id`                                          | uuid | Ziel; die Variante ist leer bei Referenzen auf Artikelebene (Gebührenart, Tickettyp)                                                  |
| `source_system_code`                                                          | text | `ticketpay`, `get`, `odoo`, `manual`                                                                                                  |
| `reference_type`                                                              | text | siehe 5.1                                                                                                                             |
| `reference_no`                                                                | text | Quellschlüssel; **nie** Barcode, Chipkennung, Gutscheincode oder E-Mail                                                               |
| `reference_qualifier`                                                         | text | zum Beispiel `product_variant_key`, Vorzeichen `provider` oder `customer`, Bezugsweg `addon` oder `pickup`, Zahlart                   |
| `event_row_id`                                                                | uuid | Edition beziehungsweise GET-Projekt über 50020; leer bei systemweiten Schlüsseln                                                      |
| `source_record_row_id`                                                        | uuid | Verweis auf 50001, wenn es einen Quelldatensatz gibt                                                                                  |
| `issue_type_code`                                                             | text | Verweis auf 50046 (Ausgabeart der Quelle)                                                                                             |
| `source_name_snapshot`                                                        | text | Name beim Bestätigen (Nachweis)                                                                                                       |
| `observed_name_hash`                                                          | text | Streuwert aus Name, Gruppe, Steuer und Preis; eine Änderung erzeugt einen Prüfeintrag                                                 |
| `link_method`                                                                 | text | `source_verified`, `manual_verified`, `rule_verified` (nur deterministische Schlüssel, Nachweis beginnt mit `rule:`), `rule_proposed` |
| `mapping_rule_row_id`                                                         | uuid | Verweis auf 50036                                                                                                                     |
| `status`                                                                      | text | `proposed`, `active`, `rejected`, `superseded`                                                                                        |
| `valid_from`, `superseded_at`, `evidence_reference`, `linked_by`, `linked_at` | –    | Nachweis und Verlauf                                                                                                                  |

- **Schlüssel:** eindeutig aktiv je (`tenant_key`, `source_system_code`, `reference_type`, `reference_no`, `reference_qualifier`, `event_row_id`) mit `status IN ('proposed','active')`, als Teilindex mit `NULLS NOT DISTINCT`.
- **Mehrere Referenzen auf eine Variante** sind erlaubt, zum Beispiel für „Add on: Easy Chair“ und „Basic Camping Upgrade: Easy Chair“.
- **Datenbank-Prüfregel:** Die Referenzart `get_product` mit einem Wert aus `product_ean` bei TicketValidation wird abgelehnt.
- Referenzen auf Kategorieebene (TicketPAY-Artikelgruppe, GET-Buchungskategorie) stehen nicht hier, sondern in 50038.

**Verhältnis zu `ob_item_source_link`:**

- Die Tabelle bleibt als Nachweis je Quelldatensatz und als Grundlage von `validate_canonical_posting_links`.
- Sie bekommt zwei neue Spalten: `item_variant_row_id` und `item_reference_row_id`.
- `link_method` wird um `rule_verified` erweitert, wie im Segmentplan (Prüfregel: `rule_verified` verlangt einen Nachweis, der mit `rule:` beginnt).
- Nur Referenzen mit Status `active` und `link_method` in (`source_verified`, `manual_verified`, `rule_verified`) erzeugen einen Source-Link.
- **Menge:** Für Gebühren und GET-Systemzeilen gibt es keinen Produktdatensatz, auf den eine Beziehung zeigen könnte. Ohne Erweiterung müsste je Gebührenzeile (rund 127 000) und je GET-Systemposition (rund 370 000) ein eigener Source-Link entstehen. Deshalb bekommt `validate_canonical_posting_links` einen dritten Prüfweg: Die Zeile trägt `item_reference_row_id`, die Referenz ist aktiv, ihre Methode ist erlaubt, und ihr Schlüssel (Ressource, `reference_no`, `reference_qualifier`, Edition) passt zum Quelldatensatz der Buchung. Dann ist kein Source-Link je Zeile nötig.

**50033 OB Item Category**

| Feld                                                                                                                          | Typ      | Bedeutung                                                                                                |
| ----------------------------------------------------------------------------------------------------------------------------- | -------- | -------------------------------------------------------------------------------------------------------- |
| `category_code`                                                                                                               | text(20) | zum Beispiel `ERL-EIN-WE`                                                                                |
| `parent_category_row_id`                                                                                                      | uuid     | Selbstverweis                                                                                            |
| `level`                                                                                                                       | smallint | 1 bis 4; die Prüfregel verlangt Ebene des Elternknotens plus 1                                           |
| `description`, `description_en`                                                                                               | text     | –                                                                                                        |
| `default_item_kind`, `default_product_posting_group_code`, `default_vat_product_posting_group_code`, `default_base_unit_code` | text     | nur Vorbelegung                                                                                          |
| `admission_relevant_default`                                                                                                  | boolean  | –                                                                                                        |
| `revenue_class`                                                                                                               | text     | wie Segmentplan (zum Beispiel `TICKET_ADMISSION`, `DEPOSIT`, `CASHLESS_TOPUP`), für die Kundenkennzahlen |
| `odoo_category_path`                                                                                                          | text     | zum Beispiel „OpenBeatz / Verkauf / Eintritt“                                                            |
| `requires_analytic`                                                                                                           | boolean  | Pflicht zur analytischen Verteilung                                                                      |
| `segmentable`                                                                                                                 | boolean  | –                                                                                                        |
| `valid_from`, `valid_until`                                                                                                   | date     | Versionierung von Umhängungen                                                                            |

Schlüssel: eindeutig (`tenant_key`, `category_code`). Eine Prüfregel verhindert Zyklen. Der Kategoriebaum des Segmentplans (TICKET, VIP, CAMPING, …) wird durch den Baum in 3.5 ersetzt, weil VIP dort eine eigene Kategorie ist und Entscheidung 2 widerspricht.

**50034, 50035 und 50039 Merkmale**

- **50034** `attribute_code`, `description`, `odoo_create_variant` (`always`, `dynamic` oder `no_variant`; Standard `dynamic`, siehe 5.8). Merkmale: BEREICH, GUELTIGKEIT, STELLPLATZ, UNTERKUNFT, KAPAZITAET, AUSSTATTUNG, ZELTTYP, ORT, SCHLIESSFACHTYP, TISCHART, ZEITFENSTER, PFANDART, ZAHLART, VERSANDZONE, TRINKGELDART, BETRAG, PERSONENGRUPPE, FAHRTART, BERECHTIGUNG.
- **50035** (`attribute_code`, `value_code`) eindeutig, dazu `description` und `sort_order`.
  - Werteliste GUELTIGKEIT: `DO`, `FR`, `SA`, `SO`, `FRSA`, `SASO`, `WE`. Der Wert `DO` ist aus dem Regeltest 2022 nötig.
  - Werteliste BEREICH: `STD`, `VIP`.
  - Werteliste TRINKGELDART: `CUSTOM`, `P05`, `P10`, `P15` (GET-Schlüssel `percent_5.0000000000` und so weiter werden über eine Nachschlagetabelle abgebildet).
- **50039** (`item_row_id`, `variant_code`, `attribute_code`) eindeutig, dazu `value_code`. Die Merkmalskombination muss je Artikel eindeutig sein, wie bei `product.product` in Odoo.

**50041 OB Item Sales Price**

| Feld                                                                          | Typ         | Bedeutung                                                                                           |
| ----------------------------------------------------------------------------- | ----------- | --------------------------------------------------------------------------------------------------- |
| `item_row_id`, `item_variant_row_id`                                          | uuid        | Artikel und Variante                                                                                |
| `event_row_id`                                                                | uuid        | Edition, Pflicht                                                                                    |
| `sales_channel`                                                               | text        | `presale_online`, `box_office` (Tageskasse), `pos_onsite` (GET-Kasse), `manager`, `addon`, `resale` |
| `issue_type_code`                                                             | text        | Verweis auf 50046, zum Beispiel VERKAUF oder FREI                                                   |
| `customer_price_group_code`                                                   | text        | zum Beispiel `ANWOHNER` oder `CORPORATE_BENEFITS`                                                   |
| `price_phase_row_id`                                                          | uuid        | Verweis auf 50043                                                                                   |
| `price_stage_no`, `price_stage_count`                                         | smallint    | zum Beispiel 3 und 10                                                                               |
| `price_stage_label_source`                                                    | text        | Originaltext der Quelle, zum Beispiel „Preisstufe 3/10“, „Phase 2/5“ oder „Final Presale Phase“     |
| `unit_price_gross_cents`, `pos_price_gross_cents`, `customer_fee_gross_cents` | bigint      | Listenwerte, **kein Umsatz**                                                                        |
| `currency_key`                                                                | text        | nur, wenn geprüft                                                                                   |
| `sales_start`, `sales_end`, `valid_from`, `valid_until`                       | timestamptz | –                                                                                                   |
| `allotment_row_id`                                                            | uuid        | Verweis auf 50044                                                                                   |
| `item_reference_row_id`                                                       | uuid        | Herkunft, Verweis auf 50032                                                                         |

- **Schlüssel:** eindeutig (`tenant_key`, `item_reference_row_id`, `sales_channel`). Ein Quellprodukt mit abweichendem Kassenpreis hat also zwei Zeilen.
- **Regel:** Die Kundengebühr am Produkt ist ein Listenwert. Gebucht wird **nur** aus `tp_fee`. Der Listenwert dient aber als Aufteilungsschlüssel für die Kundengebühr gemischter Aufträge (4.4).

**50042 OB Item Package Component**

- Felder: `package_item_row_id` (mit `item_kind = package` oder mit Kennzeichen `has_components`, siehe VIP-Tische), `component_item_row_id`, `component_variant_row_id`, `quantity`, `allocation_basis` (`fixed_amount`, `share_basis_points`, `standalone_price`), `allocation_value`, `event_row_id`.
- Zweck: Pakete und Artikel mit eingeschlossenem Guthaben werden beim Buchen in Bestandteile mit eigener Steuer und Erlösposition aufgeteilt.

**50036 OB Item Mapping Rule**

| Feld                                                                          | Bedeutung                                                                                                                                                        |
| ----------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `rule_code`, `priority`                                                       | Die niedrigste Priorität gewinnt. Gleichstand ist ein Konflikt und geht in die Prüfliste.                                                                        |
| `source_system_code`, `reference_type`                                        | worauf die Regel wirkt                                                                                                                                           |
| `event_scope_row_id`                                                          | Edition; leer nur bei deterministischen Systemschlüsseln                                                                                                         |
| `match_field`                                                                 | `name_de`, `article_group_id`, `product_type`, `fee_type_sign`, `product_key`, `product_variant_key`, `item_type`, `accounting_category_key`, `ticket_type_name` |
| `match_operator`, `match_pattern`                                             | `equals` oder `regex` mit benannten Gruppen                                                                                                                      |
| `normalizer_code`                                                             | zum Beispiel N1 (siehe 5.3)                                                                                                                                      |
| `guard`                                                                       | jsonb, zum Beispiel `{"vat_percentage":0.07,"amount_cents_gt":0,"article_group_id":[313930]}`                                                                    |
| `expected_vat_basis_points`                                                   | Steuer-Wächter                                                                                                                                                   |
| `target_item_row_id`                                                          | Zielartikel                                                                                                                                                      |
| `variant_template`                                                            | zum Beispiel `{BEREICH}-{GUELTIGKEIT}`                                                                                                                           |
| `attribute_extraction`                                                        | jsonb mit geschlossener Werteliste; ein unbekannter Wert ergibt keinen Treffer, sondern einen Prüfeintrag                                                        |
| `price_stage_extraction`, `issue_type_extraction`, `sales_channel_extraction` | –                                                                                                                                                                |
| `result_mode`                                                                 | `auto_link` oder `propose`                                                                                                                                       |
| `status`                                                                      | `draft`, `approved`, `retired`                                                                                                                                   |
| `created_by`, `approved_by`, `approved_at`                                    | Vier-Augen-Prinzip: Wer freigibt, darf die Regel nicht angelegt haben                                                                                            |
| `version`, `valid_from_mapping_version`, `valid_until_mapping_version`        | Versionierung                                                                                                                                                    |

**Datenbank-Prüfregel:** `result_mode = 'auto_link'` ist nur zulässig, wenn `match_field` in (`fee_type_sign`, `product_key`, `product_variant_key`, `item_type`) liegt.

**50055 OB Product Posting Group**

| Code       | Finanzbehandlung (`financial_treatment`)                      | Beispiel                                                                    |
| ---------- | ------------------------------------------------------------- | --------------------------------------------------------------------------- |
| EINTRITT   | revenue                                                       | Wochenend-, Tages- und Zwei-Tage-Ticket, Gästezugang, Akkreditierung        |
| CAMPING    | revenue                                                       | Stellplatz, Glamping, Mietzelt, Ausrüstung                                  |
| ZUSATZ     | revenue                                                       | Schließfach, Erlebnis, Mobilität, Dienstleistung, Upgrade                   |
| GASTRO     | revenue                                                       | Speisen, Getränke, Vorbestellung                                            |
| HANDEL     | revenue                                                       | Merchandise, Handelsware, Tabak                                             |
| PAKET      | revenue_split                                                 | Kombipaket und Artikel mit eingeschlossenem Guthaben, aufgeteilt über 50042 |
| KUNDGEB    | revenue_ancillary                                             | Kundengebühren                                                              |
| ANBGEB     | expense                                                       | TicketPAY-Gebühren                                                          |
| GUTHABEN   | liability_passthrough                                         | Aufladung, Wertaktivierung, Verzehrguthaben der VIP-Tische                  |
| FREIGUTH   | revenue_reduction_or_marketing (Entscheidung der Buchhaltung) | Gift-Guthaben                                                               |
| PFAND-WARE | deposit_follows_supply                                        | Becher, Krug, Flasche, Shot, PET                                            |
| KAUTION    | security_deposit_liability                                    | Schlüssel, Controller, Ball, Niuway, Kaution Zelt, Matte und Zubehör        |
| GUTSCHEIN  | voucher_undecided (Einzweck- oder Mehrzweckgutschein)         | TicketPAY-Wertgutschein                                                     |
| TRINKGELD  | passthrough                                                   | Trinkgeld                                                                   |
| SPENDE     | passthrough_after_reconciliation                              | Spende                                                                      |
| RABATT     | revenue_reduction                                             | Foodmarke, Aktionsrabatt                                                    |
| TECHNISCH  | none                                                          | Pfandrückgabe-Kopfzeile, Technikbewegung                                    |

Weitere Felder: `requires_finance_approval` und `release_status` (`pruefung`, `freigegeben`).

**50056 OB VAT Product Posting Group**

| Code      | Bedeutung                                                                                                    | `rate_basis_points` |
| --------- | ------------------------------------------------------------------------------------------------------------ | ------------------- |
| UST07     | 7 Prozent                                                                                                    | 700                 |
| UST19     | 19 Prozent                                                                                                   | 1900                |
| UST-HL    | folgt der Hauptleistung, je Zeile aufgelöst (Kundengebühr, Warenpfand)                                       | leer                |
| UST00-NS  | nicht steuerbar (Guthaben, Kaution, Trinkgeld, Spende)                                                       | 0                   |
| UST-OFFEN | Behandlung steuerlich noch offen, Buchung gesperrt (Gutschein, Paket bis zur Aufteilung, Zahlungsabwicklung) | leer                |
| UST078    | GET-Stammsatz 7,8 Prozent, nie benutzt, gesperrt                                                             | 780                 |

Weitere Felder: `source_rate_values` (jsonb, zum Beispiel TicketPAY 0.07 und GET „MwSt. 7%“), `accepted_source_rates` (jsonb; bei UST-HL ist der GET-Quellsatz 0 für Warenpfand zulässig und erzeugt keinen `vat_mismatch`) und `release_status`.

**50057 OB Business Posting Group** (aus Kanal und Ausgabeart):

| Code           | Herkunft                                                                |
| -------------- | ----------------------------------------------------------------------- |
| ONLINE-SHOP    | TicketPAY Kanal shop                                                    |
| ZUSATZKAUF     | Kanal addon                                                             |
| MANAGER        | Kanal manager mit Preis                                                 |
| TAGESKASSE     | Preiskanal Tageskasse                                                   |
| VOR-ORT        | GET-Kasse                                                               |
| FREIKONTINGENT | Ausgabeart FREI, GEWINNSPIEL, BARRIEREFREI, GAESTELISTE, AKKREDITIERUNG |
| WEITERVERKAUF  | resale_payment                                                          |
| UMPERSONAL     | personalization_payment                                                 |
| PERSONAL       | Nullpreisbuchung an VIP- und Backstagekassen in GET                     |
| DIENSTLEISTER  | positive TicketPAY-Gebühren                                             |

**50058 OB VAT Business Posting Group:** INLAND und UNENTGELTLICH.

**50059 OB General Posting Setup (Buchungsmatrix)**

- **Schlüssel:** (`business_posting_group_code`, `product_posting_group_code`, `event_row_id`, wobei `event_row_id` leer die Vorgabe für alle Editionen ist).
- **Felder:**
  - `odoo_income_account_code`, `odoo_expense_account_code`, `odoo_liability_account_code`
  - `analytic_plan_code`, `revenue_position_code` (zum Beispiel ONLINE-SHOP × EINTRITT × OB26 ergibt `OB26-26-15-023`, FREIKONTINGENT × EINTRITT × OB26 ergibt `OB26-26-15-024`)
  - `release_status`, `approved_by`, `approved_at`

**50060 OB VAT Posting Setup (Umsatzsteuer-Buchungsmatrix)**

- **Schlüssel:** (`vat_business_posting_group_code`, `vat_product_posting_group_code`).
- **Felder:** `vat_percent`, `vat_calculation_type` (`normal`, `none`, `follow_main_line`), `odoo_sale_tax_xmlid`, `odoo_purchase_tax_xmlid`, `odoo_fiscal_position_xmlid`, `release_status`.
- **Beispiel:** UNENTGELTLICH × UST07 ergibt 0 Prozent über die Steuerzuordnung „Unentgeltliche Ausgabe“.

**50037 OB Item Mapping Review Entry (Prüfliste)**

| Feld                                                                                                                             | Bedeutung                                                               |
| -------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| `entry_no`                                                                                                                       | fortlaufend (Nummernserie AP wie im Segmentplan)                        |
| `source_system_code`, `reference_type`, `reference_no`, `reference_qualifier`, `event_row_id`                                    | Quellschlüssel                                                          |
| `source_label`                                                                                                                   | Name ohne personenbezogene Daten; Chipkennungen und Kontonamen maskiert |
| `observed_metrics`                                                                                                               | jsonb: Positionen, Menge, Summe, Steuersatz, Preisbereich               |
| `affected_amount_cents`, `affected_credits`                                                                                      | Priorisierung, wie Segmentplan                                          |
| `proposed_item_row_id`, `proposed_variant_code`, `proposed_issue_type_code`, `proposed_category_code`, `proposed_by_rule_row_id` | Vorschlag                                                               |
| `reason_code`                                                                                                                    | siehe 5.5                                                               |
| `status`                                                                                                                         | `open`, `in_review`, `accepted`, `rejected`, `deferred`, `reopened`     |
| `assigned_role`                                                                                                                  | Ticketing, Gastronomie oder Buchhaltung; eine Rolle, keine Person       |
| `decided_by`, `decided_at`, `decision_note`, `resulting_reference_row_id`                                                        | Entscheidung                                                            |

Schlüssel: ein offener Eintrag je (Quellsystem, Referenzart, Referenznummer, Zusatz, Edition, Grund). Einträge entstehen je Quellschlüssel, **nicht** je Buchungszeile.

**50038 OB Source Category Mapping (wie Segmentplan)**

- Felder: `source_system`, `source_kind` (`tp_article_group`, `get_accounting_category`, `get_item_type`, `tp_fee_type`), `source_key`, `category_code`, `revenue_class`, `issue_type_code` (nur bei FREE TICKETS), `link_method`, `evidence_reference`, `status`.
- Die TicketPAY-Artikelgruppe wird über die Gruppen-ID angesprochen, nicht über Name oder Slug.

**50043 OB Price Phase**

- **Schlüssel:** (`event_row_id`, `schema_code`, `phase_no`), wobei das Schema zum Beispiel `P10`, `P08` oder `P05` ist.
- **Felder:**
  - `phase_count`
  - `relative_position` = (n − 1) / (N − 1); Tageskasse = 1,01
  - `phase_class`: FRUEHBUCHER (n = 1), FRUEH (≤ 0,34), MITTE (≤ 0,67), SPAET (< 1), LETZTE (n = N), TAGESKASSE
  - `first_sales_start`, `last_sales_end`, `days_before_festival_start` (berechnet)

**50023 OB Event Day (aus dem Segmentplan):** Schlüssel (`event_row_id`, `day_date`), dazu `day_code` (`DO`, `FR`, `SA`, `SO`, `ANREISE`), `day_no` (relativ zum Festivalbeginn, neu), `weekday` und `is_festival_day`. Er übersetzt GUELTIGKEIT in echte Daten. Der Wert `DO` wird gegenüber dem Segmentplan ergänzt.

**50044 OB Allotment (Kontingent)**

- Felder: `event_row_id`, `allotment_code`, `allotment_type`, `parent_allotment_row_id`, `planned_quantity`, `unit_code`.
- `allotment_type` hat die Werte Preisphase, Kapazität, Frei-Allgemein, Gästeliste, Gewinnspiel, Inklusion, Akkreditierung.
- `planned_quantity` wird manuell gepflegt, weil TicketPAY keine Kontingente liefert.
- Verbrauch, Einladungen und Rücknahmen werden berechnet. Einladungen (invited) belegen das Kontingent **und** gelten als Ausgabe (siehe 5.9).

**50045 OB Unit of Measure:** STUECK, PERSON, PLATZ, LITER, GUTHABEN (Credit), EURO.

**50046 OB Issue Type:** VERKAUF, FREI, GEWINNSPIEL, BARRIEREFREI, GAESTELISTE, AKKREDITIERUNG, PERSONAL. Jede Ausgabeart hat eine Standard-Geschäftsbuchungsgruppe und eine Standard-Geschäfts-Umsatzsteuergruppe.

**Neue Spalten an `openbeatz_ledger.ob_posting_line`:**

| Spalte                                    | Bedeutung                                                                                                                                                                                                                             |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `item_resolution`                         | **neu statt eines zweiten Statusfelds:** Auflösungsstand nur für den Artikel (`unresolved`, `source_verified`, `manual_verified`, `rule_verified`). Die bestehende Spalte `relation_resolution` bleibt für Debitor und Veranstaltung. |
| `item_variant_row_id`                     | Variante                                                                                                                                                                                                                              |
| `unit_code`                               | Einheit                                                                                                                                                                                                                               |
| `unit_price_cents`                        | aus der Quellzeile, **nie** aus dem Listenpreis                                                                                                                                                                                       |
| `issue_type_code`                         | Ausgabeart                                                                                                                                                                                                                            |
| `business_posting_group_code`             | Geschäftsbuchungsgruppe                                                                                                                                                                                                               |
| `product_posting_group_code_snapshot`     | Momentaufnahme                                                                                                                                                                                                                        |
| `vat_product_posting_group_code_snapshot` | Momentaufnahme                                                                                                                                                                                                                        |
| `source_vat_rate_basis_points`            | Quellwert                                                                                                                                                                                                                             |
| `item_category_code_snapshot`             | Kategorie zum Buchungszeitpunkt; Umhängungen verschieben die Vergangenheit nicht                                                                                                                                                      |
| `price_phase_class_snapshot`              | Momentaufnahme                                                                                                                                                                                                                        |
| `item_sales_price_row_id`                 | Verweis auf 50041                                                                                                                                                                                                                     |
| `item_reference_row_id`                   | Nachweis der Zuordnung                                                                                                                                                                                                                |
| `applies_to_posting_line_row_id`          | Storno, Rücknahme und Neuauflösung verweisen auf den Ursprung                                                                                                                                                                         |
| `value_reason_code`                       | zum Beispiel NULLPREIS-UNGEKLAERT, REDUZIERT, FREIARTIKEL-MIT-PREIS, UNBEZAHLT-EINGECHECKT                                                                                                                                            |

**Anpassung bestehender Prüfregeln:**

- `ob_posting_line_resolution_valid` (`0001:156-160`) verlangt heute, dass bei `unresolved` Debitor, Artikel **und** Veranstaltung leer sind. Eine Zeile mit bekannter Veranstaltung, aber unbekanntem Artikel wäre damit unmöglich. Die Regel wird aufgeteilt: `relation_resolution` gilt für Debitor und Veranstaltung, `item_resolution` für Artikel und Variante (`item_resolution = 'unresolved'` genau dann, wenn `item_row_id` leer ist).
- `validate_canonical_posting_links` prüft den Artikel künftig gegen `item_resolution` statt gegen `relation_resolution`, akzeptiert `rule_verified` und bekommt den Prüfweg über `item_reference_row_id` (siehe 50032).

### 3.3 Beziehungen (Mermaid-ER-Diagramm)

```mermaid
erDiagram
    OB_FESTIVAL_50021 ||--o{ OB_EVENT_50020 : "Edition"
    OB_EVENT_50020 ||--o{ OB_ITEM_SALES_PRICE_50041 : "Edition"
    OB_EVENT_50020 ||--o{ OB_PRICE_PHASE_50043 : "hat"
    OB_EVENT_50020 ||--o{ OB_EVENT_DAY_50023 : "hat"
    OB_EVENT_50020 ||--o{ OB_ALLOTMENT_50044 : "hat"
    OB_ITEM_CATEGORY_50033 ||--o{ OB_ITEM_CATEGORY_50033 : "Eltern"
    OB_ITEM_CATEGORY_50033 ||--o{ OB_ITEM_50030 : "ordnet ein"
    OB_ITEM_CATEGORY_50033 ||--o{ OB_SOURCE_CATEGORY_MAP_50038 : "Vorbelegung"
    OB_PRODUCT_POSTING_GROUP_50055 ||--o{ OB_ITEM_50030 : "Buchungsgruppe"
    OB_VAT_PRODUCT_POSTING_GROUP_50056 ||--o{ OB_ITEM_50030 : "Steuergruppe"
    OB_UNIT_OF_MEASURE_50045 ||--o{ OB_ITEM_50030 : "Basiseinheit"
    OB_ITEM_50030 ||--|{ OB_ITEM_VARIANT_50031 : "hat mindestens eine"
    OB_ITEM_VARIANT_50031 ||--o{ OB_ITEM_VARIANT_ATTRIBUTE_50039 : "Merkmale"
    OB_ITEM_ATTRIBUTE_50034 ||--o{ OB_ITEM_ATTRIBUTE_VALUE_50035 : "Werte"
    OB_ITEM_ATTRIBUTE_VALUE_50035 ||--o{ OB_ITEM_VARIANT_ATTRIBUTE_50039 : "belegt"
    OB_ITEM_VARIANT_50031 ||--o{ OB_ITEM_SALES_PRICE_50041 : "Preis je Edition"
    OB_PRICE_PHASE_50043 ||--o{ OB_ITEM_SALES_PRICE_50041 : "Phase"
    OB_ALLOTMENT_50044 ||--o{ OB_ITEM_SALES_PRICE_50041 : "Kontingent"
    OB_ISSUE_TYPE_50046 ||--o{ OB_ITEM_SALES_PRICE_50041 : "Ausgabeart"
    OB_ITEM_50030 ||--o{ OB_ITEM_PACKAGE_COMPONENT_50042 : "Paket"
    OB_ITEM_VARIANT_50031 ||--o{ OB_ITEM_PACKAGE_COMPONENT_50042 : "Bestandteil"
    OB_ITEM_VARIANT_50031 ||--o{ OB_ITEM_REFERENCE_50032 : "Referenz"
    OB_ITEM_MAPPING_RULE_50036 ||--o{ OB_ITEM_REFERENCE_50032 : "erzeugt"
    OB_SOURCE_RECORD_50001 ||--o{ OB_ITEM_REFERENCE_50032 : "optional"
    OB_ITEM_REFERENCE_50032 ||--o{ OB_ITEM_SOURCE_LINK_50002 : "Nachweis je Datensatz"
    OB_ITEM_MAPPING_RULE_50036 ||--o{ OB_ITEM_MAPPING_REVIEW_50037 : "Vorschlag"
    OB_ITEM_MAPPING_REVIEW_50037 }o--|| OB_ITEM_REFERENCE_50032 : "bestätigt oder lehnt ab"
    OB_BUSINESS_POSTING_GROUP_50057 ||--o{ OB_GENERAL_POSTING_SETUP_50059 : "Zeile"
    OB_PRODUCT_POSTING_GROUP_50055 ||--o{ OB_GENERAL_POSTING_SETUP_50059 : "Spalte"
    OB_EVENT_50020 ||--o{ OB_GENERAL_POSTING_SETUP_50059 : "Edition"
    OB_VAT_BUSINESS_POSTING_GROUP_50058 ||--o{ OB_VAT_POSTING_SETUP_50060 : "Zeile"
    OB_VAT_PRODUCT_POSTING_GROUP_50056 ||--o{ OB_VAT_POSTING_SETUP_50060 : "Spalte"
    OB_ITEM_50030 ||--o{ OB_POSTING_LINE : "item_row_id"
    OB_ITEM_VARIANT_50031 ||--o{ OB_POSTING_LINE : "item_variant_row_id"
    OB_ITEM_REFERENCE_50032 ||--o{ OB_POSTING_LINE : "Nachweis"
    OB_ITEM_SALES_PRICE_50041 ||--o{ OB_POSTING_LINE : "Preisstufe und Kanal"
```

### 3.4 Konsistenzregeln

1. Ein Artikel hat keinen Veranstaltungsbezug. Die Edition steht in 50041, 50032 und an der Buchungszeile. Die einzige Ausnahme sind Pakete (`edition_event_row_id`).
2. Ein Quellprodukt mit Preisstufe verweist immer auf eine **Variante**, nie nur auf einen Artikel.
3. `item_kind = 'admission'` ist nur unter `ERL-EIN` zulässig, außer `ERL-EIN-BER` und `ERL-EIN-AKK`. Camping, Schließfach und Zusatzartikel sind nie `admission`.
4. Eine Buchungszeile trägt `item_row_id` nur mit einer aktiven Referenz mit erlaubter Methode. Sonst gilt `item_resolution = 'unresolved'`, und `item_row_id` bleibt leer. Debitor und Veranstaltung werden davon unabhängig aufgelöst.
5. Listenpreis und Kundengebühr am Produkt sind nie Quelle für Umsatz.
6. Die Steuer ergibt sich in dieser Reihenfolge:
   - Die Umsatzsteuer-Buchungsmatrix (Geschäftsgruppe mal Produktgruppe) entscheidet.
   - Die Produktgruppe kommt vom Artikel.
   - Die Kategorie belegt nur vor.
   - Weicht die Quellsteuer ab und ist sie nicht in `accepted_source_rates` erlaubt, entsteht ein Prüfeintrag je Quellschlüssel. Einen stillen Wechsel gibt es nicht.
7. Ohne freigegebene Zeile in 50059 und 50060 werden keine Hauptbuchbuchungen erzeugt, und in Odoo wird kein `sale_ok` gesetzt.
8. `ob_posting_line` ist nur anfügbar. Jede Korrektur, auch eine spätere Artikelauflösung, entsteht als Stornozeile plus neue Zeile mit `applies_to_posting_line_row_id`.

### 3.5 Kategoriebaum

- **Ebene 1** folgt der buchhalterischen Natur, nicht der Abteilung. Ebene 3 ist das Blatt.
- **Ebene 4** gibt es nur als GET-Referenz (`get_accounting_category` über 50038), nicht als eigene Kategorie.
- Vorbelegung jeweils in der Reihenfolge Artikelart, Produktbuchungsgruppe, Umsatzsteuer-Produktgruppe.

```
ERL  Erlöse aus Verkauf
├─ ERL-EIN  Eintritt                                  (admission, EINTRITT, UST07)
│  ├─ ERL-EIN-WE   Wochenende
│  ├─ ERL-EIN-2T   Zwei Tage
│  ├─ ERL-EIN-1T   Tag
│  ├─ ERL-EIN-GST  Gästezugang Backstage
│  ├─ ERL-EIN-AKK  Akkreditierung (Crew, Artist, Influencer, Betrieb)   (accreditation)
│  └─ ERL-EIN-BER  Zutrittsberechtigung vor Ort ohne Geldwert (GET „+ …“)  (service, TECHNISCH, UST00-NS)
├─ ERL-PAK  Pakete
│  └─ ERL-PAK-KOM  Kombipaket (Aufteilung über 50042)  (package, PAKET, UST-OFFEN)
├─ ERL-CMP  Camping und Unterkunft                    (camping, CAMPING)
│  ├─ ERL-CMP-STP  Stellplatz und Campingpass          (UST07)
│  ├─ ERL-CMP-GLA  Glamping-Unterkunft                 (accommodation, UST19, Prüfung auf 7 Prozent)
│  ├─ ERL-CMP-MIE  Mietzelt, Mietausrüstung, Abholservice, Haftungsreduzierung  (rental, UST19)
│  ├─ ERL-CMP-SAN  Sanitär                             (UST19)
│  └─ ERL-CMP-STR  Strom und Laden                     (UST19)
├─ ERL-ZUS  Zusatzleistungen                          (service, ZUSATZ, UST19)
│  ├─ ERL-ZUS-SCH  Schließfach und Regalplatz
│  ├─ ERL-ZUS-ERL  Erlebnis (Riesenrad, Hubschrauber, Tandem)
│  ├─ ERL-ZUS-MOB  Mobilität und Parken (Bus, Parken, Fahrzeugplakette)
│  └─ ERL-ZUS-DIE  Dienstleistung vor Ort (Tattoo, Braids, Make-Up, Massage)
├─ ERL-UPG  Upgrades                                  (upgrade, ZUSATZ)
│  ├─ ERL-UPG-TIC  Ticket-Upgrade Differenzbetrag      (UST07)
│  └─ ERL-UPG-VIP  VIP-Tischreservierung               (UST19, Aufteilung Verzehrguthaben über 50042 in Prüfung)
├─ ERL-GAS  Gastronomie                               (food_beverage, GASTRO, Artikel entscheidet)
│  ├─ ERL-GAS-SPE  Speisen (Hauptgericht, Snack, Topping)
│  ├─ ERL-GAS-FRU  Frühstück
│  ├─ ERL-GAS-BIE  Bier
│  ├─ ERL-GAS-WEI  Wein, Weinmischgetränk, Schaumwein
│  ├─ ERL-GAS-SPI  Spirituosen, Shot, Longdrink
│  ├─ ERL-GAS-ALK  Sonstige alkoholische Getränke
│  ├─ ERL-GAS-AFG  Alkoholfreie Getränke (Wasser, Softdrink, Energydrink, divers)
│  ├─ ERL-GAS-HEI  Kaffee und Tee
│  └─ ERL-GAS-VOR  Vorbestellung Gastronomie (Beer Pre Order, Breakfast Club)
└─ ERL-HAN  Handelsware                               (goods, HANDEL, Artikel entscheidet)
   ├─ ERL-HAN-MER  Merchandise                         (merchandise)
   ├─ ERL-HAN-WAR  Supermarkt und Handelsware
   └─ ERL-HAN-TAB  Tabak
GEB  Gebühren
├─ GEB-KUN  Kundengebühren (Nebenleistung)            (fee_customer, KUNDGEB, UST-HL)
│  ├─ GEB-KUN-VVK  Vorverkaufsgebühr      ├─ GEB-KUN-DRU  Druck und Premiumticket
│  ├─ GEB-KUN-VER  Versand                ├─ GEB-KUN-UMP  Umpersonalisierung
│  ├─ GEB-KUN-WVK  Weiterverkauf          ├─ GEB-KUN-GES  Geschenkverpackung
│  └─ GEB-KUN-VOR  Gebühr vor Ort (GET common.fee, UST19)
└─ GEB-ANB  Anbietergebühren (Aufwand)                (fee_provider, ANBGEB, UST19 Vorsteuer)
   ├─ GEB-ANB-TIC  Ticketgebühr           ├─ GEB-ANB-BUC  Buchungsgebühr
   ├─ GEB-ANB-ZAH  Zahlungsabwicklung (UST-OFFEN: möglicherweise steuerfrei)
   ├─ GEB-ANB-SER  Druck, Versand, Umpersonalisierung, Weiterverkauf, Verpackung
   ├─ GEB-ANB-RUE  Rücküberweisung        ├─ GEB-ANB-GSC  Gutscheingebühr
   └─ GEB-ANB-BAR  Barrierefreiheit (in der Prüfliste)
DUR  Durchlaufende Posten, Verbindlichkeiten, Sicherheiten
├─ DUR-GUT  Chip-Guthaben                             (credit, GUTHABEN, UST00-NS)
│  ├─ DUR-GUT-AUF  Aufladung vor Ort
│  ├─ DUR-GUT-WAK  Wertaktivierung Vorverkauf (Online, Ticket, VIP-Tisch)
│  ├─ DUR-GUT-KOR  Guthabenkorrektur
│  └─ DUR-GUT-AUS  Auszahlung (noch nicht beobachtet)
├─ DUR-PFW  Warenpfand                                (deposit, PFAND-WARE, UST-HL)
│  ├─ DUR-PFW-MEH  Mehrweggebinde (Becher, Bierkrug, Flasche, Shot)
│  └─ DUR-PFW-PET  Einwegpfand PET
├─ DUR-KAU  Kaution und Leihpfand                     (security_deposit, KAUTION, UST00-NS)
│  ├─ DUR-KAU-LEI  Leihgegenstand (Ball, Schlüssel, Controller, Niuway, Kicker, Volleyball)
│  └─ DUR-KAU-CMP  Kaution Mietausrüstung (Matte, Zelt, Zubehör)
├─ DUR-GSC  Gutscheine                                (voucher, GUTSCHEIN, UST-OFFEN)
├─ DUR-TRI  Trinkgeld                                 (tip, TRINKGELD, UST00-NS)
└─ DUR-SPE  Spende                                    (donation, SPENDE, UST00-NS)
MIN  Erlösschmälerung und Freiguthaben
├─ MIN-RAB  Rabatte                                   (discount, RABATT, Steuer der rabattierten Zeile)
│  ├─ MIN-RAB-FOO  Foodmarke
│  └─ MIN-RAB-AKT  Aktionsrabatt (Riesenrad, Samstagsrabatt)
└─ MIN-FGU  Freiguthaben (Gift)                       (gift_credit, FREIGUTH, UST00-NS bei Ausgabe)
   ├─ MIN-FGU-KAS  Ausgabe an der Kasse
   ├─ MIN-FGU-TIC  Ausgabe über Ticketeinlass
   └─ MIN-FGU-KOR  Korrektur über Schnittstelle
TEC  Technische Bewegungen (keine Geldwirkung, nicht nach Odoo)
├─ TEC-PFR  Kopfzeile Pfandrückgabe (ohne Menge und Wert)   (unknown, TECHNISCH)
└─ TEC-BEW  Bewegungsarten: Ticketeinlass, Chipwechsel, Geldtransfer, Rechteänderung, Altersprüfung
```

**Odoo:**

- Die analytische Pflichtregel wird von „OpenBeatz / Ticketkatalog“ auf `child_of` „OpenBeatz / Verkauf“ und „OpenBeatz / Gebühren / Kunde“ umgestellt.
- Alternativ wird „Ticketkatalog“ zum Namen des Knotens ERL-EIN.

---

## 4. Vollständige Zuordnung

### 4.1 Kanonische Artikel aus TicketPAY Open Beatz 2026 (20 Artikel, 66 Varianten)

Umsatz ist die Summe der Ticketpreise über alle Status, per SQL geprüft. Gültig heißt: approved, repersonalized, sold, claimed oder free.

| Artikel     | Bezeichnung                                                        | Kategorie   | Merkmale                            | Varianten                                                | Produkte |    Tickets | davon gültig |      Umsatz Euro |
| ----------- | ------------------------------------------------------------------ | ----------- | ----------------------------------- | -------------------------------------------------------- | -------: | ---------: | -----------: | ---------------: |
| AR-EIN-WE   | Wochenendticket                                                    | ERL-EIN-WE  | BEREICH                             | STD, VIP                                                 |       25 |     19 569 |       15 781 |     2 863 084,00 |
| AR-EIN-2T   | Zwei-Tage-Ticket                                                   | ERL-EIN-2T  | BEREICH × GUELTIGKEIT               | STD-FRSA, STD-SASO, VIP-FRSA, VIP-SASO                   |       34 |      1 265 |        1 257 |       238 494,00 |
| AR-EIN-1T   | Tagesticket                                                        | ERL-EIN-1T  | BEREICH × GUELTIGKEIT               | STD-FR, STD-SA, STD-SO, VIP-FR, VIP-SA, VIP-SO           |       57 |     17 968 |       17 197 |     1 680 364,00 |
| AR-EIN-GST  | Backstage-Gastzugang                                               | ERL-EIN-GST | –                                   | STANDARD                                                 |        1 |        435 |            7 |         1 000,00 |
| AR-CMP-STP  | Campingpass                                                        | ERL-CMP-STP | STELLPLATZ                          | REGULAR, GREEN, CAR, OHNE-BEREICH (gesperrt für Verkauf) |       34 |     11 741 |       10 961 |       891 396,00 |
| AR-CMP-GLA  | Glamping-Unterkunft                                                | ERL-CMP-GLA | UNTERKUNFT × KAPAZITAET             | LODGE-2P, LOTUS-2P, LOTUS-4P, LOTUS-6P                   |        4 |         34 |           23 |        25 835,00 |
| AR-CMP-ZLT  | Mietzelt Easy Tent                                                 | ERL-CMP-MIE | KAPAZITAET × AUSSTATTUNG            | 2P-OHNE, 2P-MATRATZE, 4P-OHNE, 4P-MATRATZE               |        4 |        123 |          117 |        14 796,00 |
| AR-CMP-AUS  | Campingausrüstung Miete                                            | ERL-CMP-MIE | AUSSTATTUNG                         | CHAIR, PAVILLON, SLEEPINGBAG, TABLE, LUFTMATRATZE        |       10 |         80 |           79 |         1 850,00 |
| AR-CMP-ABH  | Abholservice Mietzelt                                              | ERL-CMP-MIE | ZELTTYP                             | BASIC, SMALL                                             |        2 |         11 |           11 |           520,00 |
| AR-CMP-SAN  | Privattoilette Camping                                             | ERL-CMP-SAN | STELLPLATZ                          | CAR, REGULAR                                             |        2 |         17 |           17 |         4 573,00 |
| AR-CMP-STR  | Battery Box Campingplatz                                           | ERL-CMP-STR | –                                   | STANDARD                                                 |        1 |        520 |          519 |        50 886,00 |
| AR-ZUS-SCH  | Schließfach                                                        | ERL-ZUS-SCH | ORT × SCHLIESSFACHTYP × GUELTIGKEIT | 14 (siehe 4.2)                                           |       14 |        997 |          994 |        20 414,00 |
| AR-ZUS-HUB  | Hubschrauberrundflug                                               | ERL-ZUS-ERL | –                                   | STANDARD                                                 |        1 |        173 |          148 |        11 040,00 |
| AR-ZUS-RRF  | Riesenradflatrate                                                  | ERL-ZUS-ERL | FAHRTART                            | FLATRATE (GET ergänzt später EINZELFAHRT)                |        2 |        459 |          406 |         4 824,00 |
| AR-ZUS-TFS  | Tandemfallschirmsprung                                             | ERL-ZUS-ERL | –                                   | STANDARD                                                 |        1 |          5 |            5 |         1 400,00 |
| AR-UPG-TIC  | Ticket-Upgrade Differenzbetrag                                     | ERL-UPG-TIC | –                                   | STANDARD                                                 |        1 |         80 |           10 |         3 386,80 |
| AR-UPG-VIP  | VIP-Tischreservierung                                              | ERL-UPG-VIP | TISCHART × ZEITFENSTER              | 10 (siehe 4.2)                                           |       10 |         51 |           49 |        22 600,00 |
| AR-GAS-BPO  | Bier-Vorbestellung                                                 | ERL-GAS-VOR | –                                   | STANDARD                                                 |        1 |        188 |          149 |         6 066,00 |
| AR-GAS-BRK  | Breakfast Club Sonntag                                             | ERL-GAS-VOR | –                                   | STANDARD                                                 |        1 |        172 |          169 |         6 743,10 |
| AR-PAK-0001 | Paket Wochenende mit Regular Camping und Lotus Belle 2P (nur OB26) | ERL-PAK-KOM | –                                   | STANDARD                                                 |        1 |          0 |            0 |             0,00 |
| **Summe**   |                                                                    |             |                                     | **66**                                                   |  **206** | **53 888** |   **47 899** | **5 849 271,90** |

**Bestandteile des Pakets AR-PAK-0001 (50042):**

- AR-EIN-WE / STD mit UST07
- AR-CMP-STP / REGULAR mit UST07
- AR-CMP-GLA / LOTUS-2P mit UST19

Die pauschalen 19 Prozent der Quelle werden nicht übernommen.

**Mögliche Bestandteile von AR-UPG-VIP (50042, nach Entscheidung der Buchhaltung):** Reservierungsanteil (ZUSATZ, UST19) und Verzehrguthaben AR-DUR-WAK / VIP-TISCH (GUTHABEN, UST00-NS). Grund: Beim Einlass werden für die Tischnamen rund 21 600 Credits als Guthaben gebucht, bei 22 600 Euro Tischumsatz. Ohne Aufteilung entstünde Umsatz doppelt (TicketPAY-Verkauf und späterer Verzehr in GET).

### 4.2 Zuordnung aller 206 TicketPAY-Produkte (Edition OB26, Event 118605)

**Legende:**

- **Stufe / Kanal:** „PS03/10“ bedeutet Vorverkauf, Preisstufe 3 von 10. „TK“ bedeutet Tageskasse. „Einladung“ bedeutet Ausgabe über Kanal manager.
- **Ausgabeart:** VERKAUF, sofern nicht anders angegeben. Bei FREI, GEWINNSPIEL, BARRIEREFREI und GAESTELISTE ist die Geschäftsbuchungsgruppe FREIKONTINGENT und die Geschäfts-Umsatzsteuergruppe UNENTGELTLICH. Die Umsatzsteuer wird damit 0 Prozent, die Erlösposition `OB26-26-15-024`.
- **Gruppen:** Die letzte Spalte nennt Umsatzsteuer-Produktgruppe und Produktbuchungsgruppe des Artikels.

**AR-EIN-WE Wochenendticket (Kategorie ERL-EIN-WE, UST07 / EINTRITT)**

| source_id | TicketPAY-Name                        | Variante | Ausgabeart   | Stufe / Kanal | Quelle Umsatzsteuer | Gruppen          |
| --------- | ------------------------------------- | -------- | ------------ | ------------- | ------------------- | ---------------- |
| 1624188   | Weekend Ticket (Preisstufe 1/10)      | STD      | VERKAUF      | PS01/10       | 7 %                 | UST07 / EINTRITT |
| 1631266   | Weekend Ticket (Preisstufe 2/10)      | STD      | VERKAUF      | PS02/10       | 7 %                 | UST07 / EINTRITT |
| 1631267   | Weekend Ticket (Preisstufe 3/10)      | STD      | VERKAUF      | PS03/10       | 7 %                 | UST07 / EINTRITT |
| 1631279   | Weekend Ticket (Preisstufe 4/10)      | STD      | VERKAUF      | PS04/10       | 7 %                 | UST07 / EINTRITT |
| 1633815   | Weekend Ticket (Preisstufe 5/10)      | STD      | VERKAUF      | PS05/10       | 7 %                 | UST07 / EINTRITT |
| 1633816   | Weekend Ticket (Preisstufe 6/10)      | STD      | VERKAUF      | PS06/10       | 7 %                 | UST07 / EINTRITT |
| 1633817   | Weekend Ticket (Preisstufe 7/10)      | STD      | VERKAUF      | PS07/10       | 7 %                 | UST07 / EINTRITT |
| 1633819   | Weekend Ticket (Preisstufe 8/10)      | STD      | VERKAUF      | PS08/10       | 7 %                 | UST07 / EINTRITT |
| 1633820   | Weekend Ticket (Preisstufe 9/10)      | STD      | VERKAUF      | PS09/10       | 7 %                 | UST07 / EINTRITT |
| 1633821   | Weekend Ticket (Preisstufe 10/10)     | STD      | VERKAUF      | PS10/10       | 7 %                 | UST07 / EINTRITT |
| 1667410   | Weekend Ticket (Tageskasse)           | STD      | VERKAUF      | TK            | 7 %                 | UST07 / EINTRITT |
| 1624222   | Weekend Ticket (Free)                 | STD      | FREI         | Einladung     | 0 %                 | UST07 / EINTRITT |
| 1624226   | Weekend Ticket (Gewinnspiel)          | STD      | GEWINNSPIEL  | Einladung     | 0 %                 | UST07 / EINTRITT |
| 1624220   | Weekend Ticket (Handicapped)          | STD      | BARRIEREFREI | Einladung     | 0 %                 | UST07 / EINTRITT |
| 1624192   | VIP Weekend Ticket (Preisstufe 1/10)  | VIP      | VERKAUF      | PS01/10       | 7 %                 | UST07 / EINTRITT |
| 1631268   | VIP Weekend Ticket (Preisstufe 2/10)  | VIP      | VERKAUF      | PS02/10       | 7 %                 | UST07 / EINTRITT |
| 1631269   | VIP Weekend Ticket (Preisstufe 3/10)  | VIP      | VERKAUF      | PS03/10       | 7 %                 | UST07 / EINTRITT |
| 1631276   | VIP Weekend Ticket (Preisstufe 4/10)  | VIP      | VERKAUF      | PS04/10       | 7 %                 | UST07 / EINTRITT |
| 1631278   | VIP Weekend Ticket (Preisstufe 5/10)  | VIP      | VERKAUF      | PS05/10       | 7 %                 | UST07 / EINTRITT |
| 1632950   | VIP Weekend Ticket (Preisstufe 6/10)  | VIP      | VERKAUF      | PS06/10       | 7 %                 | UST07 / EINTRITT |
| 1633822   | VIP Weekend Ticket (Preisstufe 7/10)  | VIP      | VERKAUF      | PS07/10       | 7 %                 | UST07 / EINTRITT |
| 1633823   | VIP Weekend Ticket (Preisstufe 8/10)  | VIP      | VERKAUF      | PS08/10       | 7 %                 | UST07 / EINTRITT |
| 1633824   | VIP Weekend Ticket (Preisstufe 9/10)  | VIP      | VERKAUF      | PS09/10       | 7 %                 | UST07 / EINTRITT |
| 1633825   | VIP Weekend Ticket (Preisstufe 10/10) | VIP      | VERKAUF      | PS10/10       | 7 %                 | UST07 / EINTRITT |
| 1624231   | VIP Weekend Ticket (Free)             | VIP      | FREI         | Einladung     | 0 %                 | UST07 / EINTRITT |

**AR-EIN-2T Zwei-Tage-Ticket (Kategorie ERL-EIN-2T, UST07 / EINTRITT)**

| source_id | TicketPAY-Name                           | Variante | Ausgabeart | Stufe / Kanal        | Quelle Umsatzsteuer | Gruppen          |
| --------- | ---------------------------------------- | -------- | ---------- | -------------------- | ------------------- | ---------------- |
| 1629031   | Two Days Ticket Fr+Sa (Preisstufe 1/8)   | STD-FRSA | VERKAUF    | PS01/08              | 7 %                 | UST07 / EINTRITT |
| 1632946   | Two Days Ticket Fr+Sa (Preisstufe 2/8)   | STD-FRSA | VERKAUF    | PS02/08              | 7 %                 | UST07 / EINTRITT |
| 1633826   | Two Days Ticket Fr+Sa (Preisstufe 3/8)   | STD-FRSA | VERKAUF    | PS03/08              | 7 %                 | UST07 / EINTRITT |
| 1633828   | Two Days Ticket Fr+Sa (Preisstufe 4/8)   | STD-FRSA | VERKAUF    | PS04/08              | 7 %                 | UST07 / EINTRITT |
| 1633831   | Two Days Ticket Fr+Sa (Preisstufe 5/8)   | STD-FRSA | VERKAUF    | PS05/08              | 7 %                 | UST07 / EINTRITT |
| 1633833   | Two Days Ticket Fr+Sa (Preisstufe 6/8)   | STD-FRSA | VERKAUF    | PS06/08              | 7 %                 | UST07 / EINTRITT |
| 1633835   | Two Days Ticket Fr+Sa (Preisstufe 7/8)   | STD-FRSA | VERKAUF    | PS07/08              | 7 %                 | UST07 / EINTRITT |
| 1633837   | Two Days Ticket Fr+Sa (Preisstufe 8/8)   | STD-FRSA | VERKAUF    | PS08/08              | 7 %                 | UST07 / EINTRITT |
| 1667411   | Two Days Ticket Fr+Sa (Tageskasse)       | STD-FRSA | VERKAUF    | TK                   | 7 %                 | UST07 / EINTRITT |
| 1629957   | Two Days Ticket Sa+So (Preisstufe 1/8)   | STD-SASO | VERKAUF    | PS01/08              | 7 %                 | UST07 / EINTRITT |
| 1632947   | Two Days Ticket Sa+So (Preisstufe 2/8)   | STD-SASO | VERKAUF    | PS02/08              | 7 %                 | UST07 / EINTRITT |
| 1633827   | Two Days Ticket Sa+So (Preisstufe 3/8)   | STD-SASO | VERKAUF    | PS03/08              | 7 %                 | UST07 / EINTRITT |
| 1633829   | Two Days Ticket Sa+So (Preisstufe 4/8)   | STD-SASO | VERKAUF    | PS04/08              | 7 %                 | UST07 / EINTRITT |
| 1633832   | Two Days Ticket Sa+So (Preisstufe 5/8)   | STD-SASO | VERKAUF    | PS05/08              | 7 %                 | UST07 / EINTRITT |
| 1633834   | Two Days Ticket Sa+So (Preisstufe 6/8)   | STD-SASO | VERKAUF    | PS06/08              | 7 %                 | UST07 / EINTRITT |
| 1633836   | Two Days Ticket Sa+So (Preisstufe 7/8)   | STD-SASO | VERKAUF    | PS07/08              | 7 %                 | UST07 / EINTRITT |
| 1633838   | Two Days Ticket Sa+So (Preisstufe 8/8)   | STD-SASO | VERKAUF    | PS08/08              | 7 %                 | UST07 / EINTRITT |
| 1667412   | Two Days Ticket Sa+So (Tageskasse)       | STD-SASO | VERKAUF    | TK                   | 7 %                 | UST07 / EINTRITT |
| 1624152   | VIP 2 Days Ticket Fr+Sa (Preisstufe 1/8) | VIP-FRSA | VERKAUF    | PS01/08              | 7 %                 | UST07 / EINTRITT |
| 1632944   | VIP 2 Days Ticket Fr+Sa (Preisstufe 2/8) | VIP-FRSA | VERKAUF    | PS02/08              | 7 %                 | UST07 / EINTRITT |
| 1633751   | VIP 2 Days Ticket Fr+Sa (Preisstufe 3/8) | VIP-FRSA | VERKAUF    | PS03/08              | 7 %                 | UST07 / EINTRITT |
| 1633841   | VIP 2 Days Ticket Fr+Sa (Preisstufe 4/8) | VIP-FRSA | VERKAUF    | PS04/08              | 7 %                 | UST07 / EINTRITT |
| 1633842   | VIP 2 Days Ticket Fr+Sa (Preisstufe 5/8) | VIP-FRSA | VERKAUF    | PS05/08              | 7 %                 | UST07 / EINTRITT |
| 1633843   | VIP 2 Days Ticket Fr+Sa (Preisstufe 6/8) | VIP-FRSA | VERKAUF    | PS06/08              | 7 %                 | UST07 / EINTRITT |
| 1633844   | VIP 2 Days Ticket Fr+Sa (Preisstufe 7/8) | VIP-FRSA | VERKAUF    | PS07/08              | 7 %                 | UST07 / EINTRITT |
| 1633845   | VIP 2 Days Ticket Fr+Sa (Preisstufe 8/8) | VIP-FRSA | VERKAUF    | PS08/08              | 7 %                 | UST07 / EINTRITT |
| 1624105   | VIP 2 Days Ticket Sa+Su (Preisstufe 1/8) | VIP-SASO | VERKAUF    | PS01/08              | 7 %                 | UST07 / EINTRITT |
| 1632945   | VIP 2 Days Ticket Sa+Su (Preisstufe 2/8) | VIP-SASO | VERKAUF    | PS02/08              | 7 %                 | UST07 / EINTRITT |
| 1633846   | VIP 2 Days Ticket Sa+Su (Preisstufe 3/8) | VIP-SASO | VERKAUF    | PS03/08              | 7 %                 | UST07 / EINTRITT |
| 1633847   | VIP 2 Days Ticket Sa+Su (Preisstufe 4/8) | VIP-SASO | VERKAUF    | PS04/08              | 7 %                 | UST07 / EINTRITT |
| 1633848   | VIP 2 Days Ticket Sa+Su (Preisstufe 5/8) | VIP-SASO | VERKAUF    | PS05/08              | 7 %                 | UST07 / EINTRITT |
| 1633849   | VIP 2 Days Ticket Sa+Su (Preisstufe 6/8) | VIP-SASO | VERKAUF    | PS06/08              | 7 %                 | UST07 / EINTRITT |
| 1633850   | VIP 2 Days Ticket Sa+Su (Preisstufe 7/8) | VIP-SASO | VERKAUF    | PS07/08 (0 Verkäufe) | 7 %                 | UST07 / EINTRITT |
| 1633851   | VIP 2 Days Ticket Sa+Su (Preisstufe 8/8) | VIP-SASO | VERKAUF    | PS08/08              | 7 %                 | UST07 / EINTRITT |

**AR-EIN-1T Tagesticket (Kategorie ERL-EIN-1T, UST07 / EINTRITT)**

| source_id | TicketPAY-Name                          | Variante | Ausgabeart | Stufe / Kanal | Quelle Umsatzsteuer | Gruppen          |
| --------- | --------------------------------------- | -------- | ---------- | ------------- | ------------------- | ---------------- |
| 1624149   | Dayticket Friday (Preisstufe 1/8)       | STD-FR   | VERKAUF    | PS01/08       | 7 %                 | UST07 / EINTRITT |
| 1632919   | Dayticket Friday (Preisstufe 2/8)       | STD-FR   | VERKAUF    | PS02/08       | 7 %                 | UST07 / EINTRITT |
| 1633853   | Dayticket Friday (Preisstufe 3/8)       | STD-FR   | VERKAUF    | PS03/08       | 7 %                 | UST07 / EINTRITT |
| 1633854   | Dayticket Friday (Preisstufe 4/8)       | STD-FR   | VERKAUF    | PS04/08       | 7 %                 | UST07 / EINTRITT |
| 1633855   | Dayticket Friday (Preisstufe 5/8)       | STD-FR   | VERKAUF    | PS05/08       | 7 %                 | UST07 / EINTRITT |
| 1633856   | Dayticket Friday (Preisstufe 6/8)       | STD-FR   | VERKAUF    | PS06/08       | 7 %                 | UST07 / EINTRITT |
| 1633857   | Dayticket Friday (Preisstufe 7/8)       | STD-FR   | VERKAUF    | PS07/08       | 7 %                 | UST07 / EINTRITT |
| 1633858   | Dayticket Friday (Preisstufe 8/8)       | STD-FR   | VERKAUF    | PS08/08       | 7 %                 | UST07 / EINTRITT |
| 1667413   | Dayticket Friday (Tageskasse)           | STD-FR   | VERKAUF    | TK            | 7 %                 | UST07 / EINTRITT |
| 1624219   | Dayticket Friday (Free)                 | STD-FR   | FREI       | Einladung     | 0 %                 | UST07 / EINTRITT |
| 1624100   | Dayticket Saturday (Preisstufe 1/8)     | STD-SA   | VERKAUF    | PS01/08       | 7 %                 | UST07 / EINTRITT |
| 1632921   | Dayticket Saturday (Preisstufe 2/8)     | STD-SA   | VERKAUF    | PS02/08       | 7 %                 | UST07 / EINTRITT |
| 1633860   | Dayticket Saturday (Preisstufe 3/8)     | STD-SA   | VERKAUF    | PS03/08       | 7 %                 | UST07 / EINTRITT |
| 1633861   | Dayticket Saturday (Preisstufe 4/8)     | STD-SA   | VERKAUF    | PS04/08       | 7 %                 | UST07 / EINTRITT |
| 1633862   | Dayticket Saturday (Preisstufe 5/8)     | STD-SA   | VERKAUF    | PS05/08       | 7 %                 | UST07 / EINTRITT |
| 1633863   | Dayticket Saturday (Preisstufe 6/8)     | STD-SA   | VERKAUF    | PS06/08       | 7 %                 | UST07 / EINTRITT |
| 1633864   | Dayticket Saturday (Preisstufe 7/8)     | STD-SA   | VERKAUF    | PS07/08       | 7 %                 | UST07 / EINTRITT |
| 1633865   | Dayticket Saturday (Preisstufe 8/8)     | STD-SA   | VERKAUF    | PS08/08       | 7 %                 | UST07 / EINTRITT |
| 1667414   | Dayticket Saturday (Tageskasse)         | STD-SA   | VERKAUF    | TK            | 7 %                 | UST07 / EINTRITT |
| 1624224   | Dayticket Saturday (Free)               | STD-SA   | FREI       | Einladung     | 0 %                 | UST07 / EINTRITT |
| 1624143   | Dayticket Sunday (Preisstufe 1/8)       | STD-SO   | VERKAUF    | PS01/08       | 7 %                 | UST07 / EINTRITT |
| 1632922   | Dayticket Sunday (Preisstufe 2/8)       | STD-SO   | VERKAUF    | PS02/08       | 7 %                 | UST07 / EINTRITT |
| 1633866   | Dayticket Sunday (Preisstufe 3/8)       | STD-SO   | VERKAUF    | PS03/08       | 7 %                 | UST07 / EINTRITT |
| 1633867   | Dayticket Sunday (Preisstufe 4/8)       | STD-SO   | VERKAUF    | PS04/08       | 7 %                 | UST07 / EINTRITT |
| 1633868   | Dayticket Sunday (Preisstufe 5/8)       | STD-SO   | VERKAUF    | PS05/08       | 7 %                 | UST07 / EINTRITT |
| 1633869   | Dayticket Sunday (Preisstufe 6/8)       | STD-SO   | VERKAUF    | PS06/08       | 7 %                 | UST07 / EINTRITT |
| 1633870   | Dayticket Sunday (Preisstufe 7/8)       | STD-SO   | VERKAUF    | PS07/08       | 7 %                 | UST07 / EINTRITT |
| 1633871   | Dayticket Sunday (Preisstufe 8/8)       | STD-SO   | VERKAUF    | PS08/08       | 7 %                 | UST07 / EINTRITT |
| 1667482   | Dayticket Sunday (Tageskasse)           | STD-SO   | VERKAUF    | TK            | 7 %                 | UST07 / EINTRITT |
| 1624218   | Dayticket Sunday (Free)                 | STD-SO   | FREI       | Einladung     | 0 %                 | UST07 / EINTRITT |
| 1624141   | VIP Dayticket Friday (Preisstufe 1/8)   | VIP-FR   | VERKAUF    | PS01/08       | 7 %                 | UST07 / EINTRITT |
| 1632923   | VIP Dayticket Friday (Preisstufe 2/8)   | VIP-FR   | VERKAUF    | PS02/08       | 7 %                 | UST07 / EINTRITT |
| 1633872   | VIP Dayticket Friday (Preisstufe 3/8)   | VIP-FR   | VERKAUF    | PS03/08       | 7 %                 | UST07 / EINTRITT |
| 1633873   | VIP Dayticket Friday (Preisstufe 4/8)   | VIP-FR   | VERKAUF    | PS04/08       | 7 %                 | UST07 / EINTRITT |
| 1633874   | VIP Dayticket Friday (Preisstufe 5/8)   | VIP-FR   | VERKAUF    | PS05/08       | 7 %                 | UST07 / EINTRITT |
| 1633875   | VIP Dayticket Friday (Preisstufe 6/8)   | VIP-FR   | VERKAUF    | PS06/08       | 7 %                 | UST07 / EINTRITT |
| 1633876   | VIP Dayticket Friday (Preisstufe 7/8)   | VIP-FR   | VERKAUF    | PS07/08       | 7 %                 | UST07 / EINTRITT |
| 1633877   | VIP Dayticket Friday (Preisstufe 8/8)   | VIP-FR   | VERKAUF    | PS08/08       | 7 %                 | UST07 / EINTRITT |
| 1624223   | VIP Dayticket Friday (Free)             | VIP-FR   | FREI       | Einladung     | 0 %                 | UST07 / EINTRITT |
| 1624093   | VIP Dayticket Saturday (Preisstufe 1/8) | VIP-SA   | VERKAUF    | PS01/08       | 7 %                 | UST07 / EINTRITT |
| 1632940   | VIP Dayticket Saturday (Preisstufe 2/8) | VIP-SA   | VERKAUF    | PS02/08       | 7 %                 | UST07 / EINTRITT |
| 1632942   | VIP Dayticket Saturday (Preisstufe 3/8) | VIP-SA   | VERKAUF    | PS03/08       | 7 %                 | UST07 / EINTRITT |
| 1632943   | VIP Dayticket Saturday (Preisstufe 4/8) | VIP-SA   | VERKAUF    | PS04/08       | 7 %                 | UST07 / EINTRITT |
| 1632949   | VIP Dayticket Saturday (Preisstufe 5/8) | VIP-SA   | VERKAUF    | PS05/08       | 7 %                 | UST07 / EINTRITT |
| 1633878   | VIP Dayticket Saturday (Preisstufe 6/8) | VIP-SA   | VERKAUF    | PS06/08       | 7 %                 | UST07 / EINTRITT |
| 1633879   | VIP Dayticket Saturday (Preisstufe 7/8) | VIP-SA   | VERKAUF    | PS07/08       | 7 %                 | UST07 / EINTRITT |
| 1633880   | VIP Dayticket Saturday (Preisstufe 8/8) | VIP-SA   | VERKAUF    | PS08/08       | 7 %                 | UST07 / EINTRITT |
| 1624232   | VIP Dayticket Saturday (Free)           | VIP-SA   | FREI       | Einladung     | 0 %                 | UST07 / EINTRITT |
| 1624137   | VIP Dayticket Sunday (Preisstufe 1/8)   | VIP-SO   | VERKAUF    | PS01/08       | 7 %                 | UST07 / EINTRITT |
| 1632941   | VIP Dayticket Sunday (Preisstufe 2/8)   | VIP-SO   | VERKAUF    | PS02/08       | 7 %                 | UST07 / EINTRITT |
| 1633881   | VIP Dayticket Sunday (Preisstufe 3/8)   | VIP-SO   | VERKAUF    | PS03/08       | 7 %                 | UST07 / EINTRITT |
| 1633882   | VIP Dayticket Sunday (Preisstufe 4/8)   | VIP-SO   | VERKAUF    | PS04/08       | 7 %                 | UST07 / EINTRITT |
| 1633883   | VIP Dayticket Sunday (Preisstufe 5/8)   | VIP-SO   | VERKAUF    | PS05/08       | 7 %                 | UST07 / EINTRITT |
| 1633884   | VIP Dayticket Sunday (Preisstufe 6/8)   | VIP-SO   | VERKAUF    | PS06/08       | 7 %                 | UST07 / EINTRITT |
| 1633886   | VIP Dayticket Sunday (Preisstufe 7/8)   | VIP-SO   | VERKAUF    | PS07/08       | 7 %                 | UST07 / EINTRITT |
| 1633885   | VIP Dayticket Sunday (Preisstufe 8/8)   | VIP-SO   | VERKAUF    | PS08/08       | 7 %                 | UST07 / EINTRITT |
| 1624217   | VIP Dayticket Sunday (Free)             | VIP-SO   | FREI       | Einladung     | 0 %                 | UST07 / EINTRITT |

**AR-EIN-GST Backstage-Gastzugang (Kategorie ERL-EIN-GST)**

| source_id | TicketPAY-Name         | Variante | Ausgabeart  | Stufe / Kanal | Quelle Umsatzsteuer | Gruppen          |
| --------- | ---------------------- | -------- | ----------- | ------------- | ------------------- | ---------------- |
| 1624221   | Backstage Guest (Free) | STANDARD | GAESTELISTE | Einladung     | 0 %                 | UST07 / EINTRITT |

**AR-CMP-STP Campingpass (Kategorie ERL-CMP-STP, UST07 / CAMPING)**

| source_id | TicketPAY-Name                          | Variante                                               | Ausgabeart | Stufe / Kanal                     | Quelle Umsatzsteuer | Gruppen         |
| --------- | --------------------------------------- | ------------------------------------------------------ | ---------- | --------------------------------- | ------------------- | --------------- |
| 1624134   | Car Camping (Preisstufe 1/10)           | CAR                                                    | VERKAUF    | PS01/10                           | 7 %                 | UST07 / CAMPING |
| 1631274   | Car Camping (Preisstufe 2/10)           | CAR                                                    | VERKAUF    | PS02/10                           | 7 %                 | UST07 / CAMPING |
| 1631275   | Car Camping (Preisstufe 3/10)           | CAR                                                    | VERKAUF    | PS03/10                           | 7 %                 | UST07 / CAMPING |
| 1631280   | Car Camping (Preisstufe 4/10)           | CAR                                                    | VERKAUF    | PS04/10                           | 7 %                 | UST07 / CAMPING |
| 1631282   | Car Camping (Preisstufe 5/10)           | CAR                                                    | VERKAUF    | PS05/10                           | 7 %                 | UST07 / CAMPING |
| 1631284   | Car Camping (Preisstufe 6/10)           | CAR                                                    | VERKAUF    | PS06/10                           | 7 %                 | UST07 / CAMPING |
| 1631285   | Car Camping (Preisstufe 7/10)           | CAR                                                    | VERKAUF    | PS07/10                           | 7 %                 | UST07 / CAMPING |
| 1631287   | Car Camping (Preisstufe 8/10)           | CAR                                                    | VERKAUF    | PS08/10                           | 7 %                 | UST07 / CAMPING |
| 1631503   | Car Camping (Preisstufe 9/10)           | CAR                                                    | VERKAUF    | PS09/10                           | 7 %                 | UST07 / CAMPING |
| 1648734   | Car Camping (Preisstufe 10/10)          | CAR                                                    | VERKAUF    | PS10/10                           | 7 %                 | UST07 / CAMPING |
| 1624227   | Car Camping (Free)                      | CAR                                                    | FREI       | Einladung                         | 0 %                 | UST07 / CAMPING |
| 1624125   | Green Camping Pass (Preisstufe 1/10)    | GREEN                                                  | VERKAUF    | PS01/10                           | 7 %                 | UST07 / CAMPING |
| 1631273   | Green Camping Pass (Preisstufe 2/10)    | GREEN                                                  | VERKAUF    | PS02/10                           | 7 %                 | UST07 / CAMPING |
| 1631281   | Green Camping Pass (Preisstufe 3/10)    | GREEN                                                  | VERKAUF    | PS03/10                           | 7 %                 | UST07 / CAMPING |
| 1643786   | Green Camping Pass (Preisstufe 4/10)    | GREEN                                                  | VERKAUF    | PS04/10                           | 7 %                 | UST07 / CAMPING |
| 1646415   | Green Camping Pass (Preisstufe 5/10)    | GREEN                                                  | VERKAUF    | PS05/10                           | 7 %                 | UST07 / CAMPING |
| 1649134   | Green Camping Pass (Preisstufe 6/10)    | GREEN                                                  | VERKAUF    | PS06/10                           | 7 %                 | UST07 / CAMPING |
| 1653123   | Green Camping Pass (Preisstufe 7/10)    | GREEN                                                  | VERKAUF    | PS07/10                           | 7 %                 | UST07 / CAMPING |
| 1657068   | Green Camping Pass (Preisstufe 8/10)    | GREEN                                                  | VERKAUF    | PS08/10                           | 7 %                 | UST07 / CAMPING |
| 1661036   | Green Camping Pass (Preisstufe 9/10)    | GREEN                                                  | VERKAUF    | PS09/10                           | 7 %                 | UST07 / CAMPING |
| 1666087   | Green Camping Pass (Preisstufe 10/10)   | GREEN                                                  | VERKAUF    | PS10/10 (Kassenpreis 91 statt 93) | 7 %                 | UST07 / CAMPING |
| 1667484   | Green Camping Pass (Tageskasse)         | GREEN                                                  | VERKAUF    | TK                                | 7 %                 | UST07 / CAMPING |
| 1624128   | Regular Camping Pass (Preisstufe 1/10)  | REGULAR                                                | VERKAUF    | PS01/10                           | 7 %                 | UST07 / CAMPING |
| 1631272   | Regular Camping Pass (Preisstufe 2/10)  | REGULAR                                                | VERKAUF    | PS02/10                           | 7 %                 | UST07 / CAMPING |
| 1631283   | Regular Camping Pass (Preisstufe 3/10)  | REGULAR                                                | VERKAUF    | PS03/10                           | 7 %                 | UST07 / CAMPING |
| 1643785   | Regular Camping Pass (Preisstufe 4/10)  | REGULAR                                                | VERKAUF    | PS04/10                           | 7 %                 | UST07 / CAMPING |
| 1646414   | Regular Camping Pass (Preisstufe 5/10)  | REGULAR                                                | VERKAUF    | PS05/10                           | 7 %                 | UST07 / CAMPING |
| 1649133   | Regular Camping Pass (Preisstufe 6/10)  | REGULAR                                                | VERKAUF    | PS06/10                           | 7 %                 | UST07 / CAMPING |
| 1653122   | Regular Camping Pass (Preisstufe 7/10)  | REGULAR                                                | VERKAUF    | PS07/10                           | 7 %                 | UST07 / CAMPING |
| 1657067   | Regular Camping Pass (Preisstufe 8/10)  | REGULAR                                                | VERKAUF    | PS08/10                           | 7 %                 | UST07 / CAMPING |
| 1660809   | Regular Camping Pass (Preisstufe 9/10)  | REGULAR                                                | VERKAUF    | PS09/10 (Kassenpreis 84 statt 86) | 7 %                 | UST07 / CAMPING |
| 1666085   | Regular Camping Pass (Preisstufe 10/10) | REGULAR                                                | VERKAUF    | PS10/10 (Kassenpreis 84 statt 88) | 7 %                 | UST07 / CAMPING |
| 1667483   | Regular Camping Pass (Tageskasse)       | REGULAR                                                | VERKAUF    | TK                                | 7 %                 | UST07 / CAMPING |
| 1624228   | Camping Pass (Free)                     | OHNE-BEREICH (Prüfliste: Regular oder Green unbekannt) | FREI       | Einladung                         | 0 %                 | UST07 / CAMPING |

**Camping, Unterkunft und Ausstattung (19 Prozent)**

| source_id | TicketPAY-Name                                 | Artikel    | Kategorie   | Variante                 | Ausgabeart | Stufe / Kanal                  | Quelle Umsatzsteuer | Gruppen                                |
| --------- | ---------------------------------------------- | ---------- | ----------- | ------------------------ | ---------- | ------------------------------ | ------------------- | -------------------------------------- |
| 1646560   | Lodge 2P                                       | AR-CMP-GLA | ERL-CMP-GLA | LODGE-2P                 | VERKAUF    | Vorverkauf                     | 19 %                | UST19 (Prüfung Beherbergung) / CAMPING |
| 1646416   | Lotus Belle 2P                                 | AR-CMP-GLA | ERL-CMP-GLA | LOTUS-2P                 | VERKAUF    | Vorverkauf                     | 19 %                | UST19 (Prüfung) / CAMPING              |
| 1646557   | Lotus Belle 4P                                 | AR-CMP-GLA | ERL-CMP-GLA | LOTUS-4P                 | VERKAUF    | Vorverkauf                     | 19 %                | UST19 (Prüfung) / CAMPING              |
| 1646558   | Lotus Belle 6P                                 | AR-CMP-GLA | ERL-CMP-GLA | LOTUS-6P                 | VERKAUF    | Vorverkauf (1 Ticket, Preis 0) | 19 %                | UST19 (Prüfung) / CAMPING              |
| 1646561   | Easy Tent 2P                                   | AR-CMP-ZLT | ERL-CMP-MIE | 2P-OHNE                  | VERKAUF    | Vorverkauf                     | 19 %                | UST19 / CAMPING                        |
| 1646562   | Easy Tent 2P + 2 Luftmatratzen                 | AR-CMP-ZLT | ERL-CMP-MIE | 2P-MATRATZE              | VERKAUF    | Vorverkauf                     | 19 %                | UST19 / CAMPING                        |
| 1646563   | Easy Tent 4P                                   | AR-CMP-ZLT | ERL-CMP-MIE | 4P-OHNE                  | VERKAUF    | Vorverkauf                     | 19 %                | UST19 / CAMPING                        |
| 1646564   | Easy Tent 4P + 4 Luftmatratzen                 | AR-CMP-ZLT | ERL-CMP-MIE | 4P-MATRATZE              | VERKAUF    | Vorverkauf                     | 19 %                | UST19 / CAMPING                        |
| 1646566   | Add on: Easy Chair                             | AR-CMP-AUS | ERL-CMP-MIE | CHAIR (Bezugsweg addon)  | VERKAUF    | Vorverkauf                     | 19 %                | UST19 / CAMPING                        |
| 1646571   | Basic Camping Upgrade: Easy Chair              | AR-CMP-AUS | ERL-CMP-MIE | CHAIR (Bezugsweg pickup) | VERKAUF    | Vorverkauf                     | 19 %                | UST19 / CAMPING                        |
| 1646565   | Add on: Easy Pavillon                          | AR-CMP-AUS | ERL-CMP-MIE | PAVILLON (addon)         | VERKAUF    | Vorverkauf                     | 19 %                | UST19 / CAMPING                        |
| 1646572   | Basic Camping Upgrade: Easy Pavillon           | AR-CMP-AUS | ERL-CMP-MIE | PAVILLON (pickup)        | VERKAUF    | Vorverkauf                     | 19 %                | UST19 / CAMPING                        |
| 1650715   | Add on: Easy Sleepingbag                       | AR-CMP-AUS | ERL-CMP-MIE | SLEEPINGBAG (addon)      | VERKAUF    | Vorverkauf                     | 19 %                | UST19 / CAMPING                        |
| 1651151   | Basic Camping Upgrade: Easy Sleepingbag        | AR-CMP-AUS | ERL-CMP-MIE | SLEEPINGBAG (pickup)     | VERKAUF    | Vorverkauf                     | 19 %                | UST19 / CAMPING                        |
| 1650716   | Add on: Easy Table                             | AR-CMP-AUS | ERL-CMP-MIE | TABLE (addon)            | VERKAUF    | Vorverkauf                     | 19 %                | UST19 / CAMPING                        |
| 1651152   | Basic Camping Upgrade: Easy Table              | AR-CMP-AUS | ERL-CMP-MIE | TABLE (pickup)           | VERKAUF    | Vorverkauf                     | 19 %                | UST19 / CAMPING                        |
| 1646567   | Add on: Zzz Luftmatratze                       | AR-CMP-AUS | ERL-CMP-MIE | LUFTMATRATZE (addon)     | VERKAUF    | Vorverkauf                     | 19 %                | UST19 / CAMPING                        |
| 1646570   | Basic Camping Upgrade: Zzz Luftmatratze        | AR-CMP-AUS | ERL-CMP-MIE | LUFTMATRATZE (pickup)    | VERKAUF    | Vorverkauf                     | 19 %                | UST19 / CAMPING                        |
| 1646569   | Basic Camping Upgrade: Pick Up Easy Tent Basic | AR-CMP-ABH | ERL-CMP-MIE | BASIC                    | VERKAUF    | Vorverkauf                     | 19 %                | UST19 / CAMPING                        |
| 1646568   | Basic Camping Upgrade: Pick Up Easy Tent small | AR-CMP-ABH | ERL-CMP-MIE | SMALL                    | VERKAUF    | Vorverkauf                     | 19 %                | UST19 / CAMPING                        |
| 1657572   | Private Dixi Car Camping                       | AR-CMP-SAN | ERL-CMP-SAN | CAR                      | VERKAUF    | Vorverkauf                     | 19 %                | UST19 / CAMPING                        |
| 1653124   | Private Dixi Regular Camping                   | AR-CMP-SAN | ERL-CMP-SAN | REGULAR                  | VERKAUF    | Vorverkauf                     | 19 %                | UST19 / CAMPING                        |
| 1624033   | Battery Box (Campground)                       | AR-CMP-STR | ERL-CMP-STR | STANDARD                 | VERKAUF    | Vorverkauf                     | 19 %                | UST19 / CAMPING                        |

**Zusatzleistungen, Upgrades, Gastronomie und Paket**

| source_id | TicketPAY-Name                                                                            | Artikel     | Kategorie   | Variante                            | Ausgabeart | Stufe / Kanal                              | Quelle Umsatzsteuer          | Gruppen                                  |
| --------- | ----------------------------------------------------------------------------------------- | ----------- | ----------- | ----------------------------------- | ---------- | ------------------------------------------ | ---------------------------- | ---------------------------------------- |
| 1624029   | Locker Large + Powerbank (Infield)                                                        | AR-ZUS-SCH  | ERL-ZUS-SCH | INF-LPB-WE                          | VERKAUF    | Vorverkauf                                 | 19 %                         | UST19 / ZUSATZ                           |
| 1624028   | Locker Large + Powerbank - Friday (Infield)                                               | AR-ZUS-SCH  | ERL-ZUS-SCH | INF-LPB-FR                          | VERKAUF    | Vorverkauf                                 | 19 %                         | UST19 / ZUSATZ                           |
| 1624056   | Locker Large + Powerbank - Saturday (Infield)                                             | AR-ZUS-SCH  | ERL-ZUS-SCH | INF-LPB-SA                          | VERKAUF    | Vorverkauf                                 | 19 %                         | UST19 / ZUSATZ                           |
| 1624063   | Locker Large + Powerbank - Sunday (Infield)                                               | AR-ZUS-SCH  | ERL-ZUS-SCH | INF-LPB-SO                          | VERKAUF    | Vorverkauf                                 | 19 %                         | UST19 / ZUSATZ                           |
| 1624057   | Locker Small + Powerbank (Infield)                                                        | AR-ZUS-SCH  | ERL-ZUS-SCH | INF-SPB-WE                          | VERKAUF    | Vorverkauf                                 | 19 %                         | UST19 / ZUSATZ                           |
| 1624058   | Locker Small + Powerbank - Friday (Infield)                                               | AR-ZUS-SCH  | ERL-ZUS-SCH | INF-SPB-FR                          | VERKAUF    | Vorverkauf                                 | 19 %                         | UST19 / ZUSATZ                           |
| 1624060   | Locker Small + Powerbank - Saturday (Infield)                                             | AR-ZUS-SCH  | ERL-ZUS-SCH | INF-SPB-SA                          | VERKAUF    | Vorverkauf                                 | 19 %                         | UST19 / ZUSATZ                           |
| 1624030   | Locker Small + Powerbank - Sunday (Infield)                                               | AR-ZUS-SCH  | ERL-ZUS-SCH | INF-SPB-SO                          | VERKAUF    | Vorverkauf                                 | 19 %                         | UST19 / ZUSATZ                           |
| 1624032   | Locker Volt + 230V Adapter (Infield)                                                      | AR-ZUS-SCH  | ERL-ZUS-SCH | INF-V230-WE                         | VERKAUF    | Vorverkauf                                 | 19 %                         | UST19 / ZUSATZ                           |
| 1624066   | Locker Volt + 230V Adapter - Friday (Infield)                                             | AR-ZUS-SCH  | ERL-ZUS-SCH | INF-V230-FR                         | VERKAUF    | Vorverkauf                                 | 19 %                         | UST19 / ZUSATZ                           |
| 1624031   | Locker Volt + 230V Adapter - Saturday (Infield)                                           | AR-ZUS-SCH  | ERL-ZUS-SCH | INF-V230-SA                         | VERKAUF    | Vorverkauf                                 | 19 %                         | UST19 / ZUSATZ                           |
| 1624067   | Locker Volt + 230V Adapter - Sunday (Infield)                                             | AR-ZUS-SCH  | ERL-ZUS-SCH | INF-V230-SO                         | VERKAUF    | Vorverkauf                                 | 19 %                         | UST19 / ZUSATZ                           |
| 1624061   | Locker Large + 230V Adapter (Campground)                                                  | AR-ZUS-SCH  | ERL-ZUS-SCH | CMP-L230-WE                         | VERKAUF    | Vorverkauf                                 | 19 %                         | UST19 / ZUSATZ                           |
| 1624027   | Locker Small + 2x USB + 230V Adapter (Campground)                                         | AR-ZUS-SCH  | ERL-ZUS-SCH | CMP-SUSB-WE                         | VERKAUF    | Vorverkauf                                 | 19 %                         | UST19 / ZUSATZ                           |
| 1624035   | Hubschrauberrundflug                                                                      | AR-ZUS-HUB  | ERL-ZUS-ERL | STANDARD                            | VERKAUF    | Vorverkauf                                 | 19 %                         | UST19 / ZUSATZ                           |
| 1624049   | Riesenradflatrate                                                                         | AR-ZUS-RRF  | ERL-ZUS-ERL | FLATRATE                            | VERKAUF    | Vorverkauf                                 | 19 %                         | UST19 / ZUSATZ                           |
| 1624230   | Riesenradflatrate (Free)                                                                  | AR-ZUS-RRF  | ERL-ZUS-ERL | FLATRATE                            | FREI       | Einladung                                  | 0 %                          | UST19 / ZUSATZ                           |
| 1624064   | Tandemfallschirmsprung (Saturday & Sunday)                                                | AR-ZUS-TFS  | ERL-ZUS-ERL | STANDARD (Merkmal GUELTIGKEIT SASO) | VERKAUF    | Vorverkauf                                 | 19 %                         | UST19 / ZUSATZ                           |
| 1624042   | Ticket Upgrade                                                                            | AR-UPG-TIC  | ERL-UPG-TIC | STANDARD                            | VERKAUF    | Vorverkauf, Preis dynamisch                | 7 %                          | UST07 / ZUSATZ                           |
| 1666179   | VIP Stehtisch Freitagnachmittag                                                           | AR-UPG-VIP  | ERL-UPG-VIP | STEH-FR-NM                          | VERKAUF    | Vorverkauf                                 | 19 %                         | UST19 (Prüfung Verzehrguthaben) / ZUSATZ |
| 1666180   | VIP Stehtisch Freitagabend                                                                | AR-UPG-VIP  | ERL-UPG-VIP | STEH-FR-AB                          | VERKAUF    | Vorverkauf                                 | 19 %                         | UST19 (Prüfung Verzehrguthaben) / ZUSATZ |
| 1666181   | VIP Stehtisch Samstagnachmittag                                                           | AR-UPG-VIP  | ERL-UPG-VIP | STEH-SA-NM                          | VERKAUF    | Vorverkauf                                 | 19 %                         | UST19 (Prüfung Verzehrguthaben) / ZUSATZ |
| 1666182   | VIP Stehtisch Samstagabend                                                                | AR-UPG-VIP  | ERL-UPG-VIP | STEH-SA-AB                          | VERKAUF    | Vorverkauf                                 | 19 %                         | UST19 (Prüfung Verzehrguthaben) / ZUSATZ |
| 1666183   | VIP Stehtisch Sonntagnachmittag/-abend                                                    | AR-UPG-VIP  | ERL-UPG-VIP | STEH-SO-NMAB                        | VERKAUF    | Vorverkauf                                 | 19 %                         | UST19 (Prüfung Verzehrguthaben) / ZUSATZ |
| 1624040   | VIP Tisch Freitagnachmittag                                                               | AR-UPG-VIP  | ERL-UPG-VIP | TISCH-FR-NM                         | VERKAUF    | Vorverkauf                                 | 19 %                         | UST19 (Prüfung Verzehrguthaben) / ZUSATZ |
| 1624039   | VIP Tisch Freitagabend                                                                    | AR-UPG-VIP  | ERL-UPG-VIP | TISCH-FR-AB                         | VERKAUF    | Vorverkauf                                 | 19 %                         | UST19 (Prüfung Verzehrguthaben) / ZUSATZ |
| 1624038   | VIP Tisch Samstagnachmittag                                                               | AR-UPG-VIP  | ERL-UPG-VIP | TISCH-SA-NM                         | VERKAUF    | Vorverkauf                                 | 19 %                         | UST19 (Prüfung Verzehrguthaben) / ZUSATZ |
| 1624037   | VIP Tisch Samstagabend                                                                    | AR-UPG-VIP  | ERL-UPG-VIP | TISCH-SA-AB                         | VERKAUF    | Vorverkauf                                 | 19 %                         | UST19 (Prüfung Verzehrguthaben) / ZUSATZ |
| 1624036   | VIP Tisch Sonntagnachmittag/-abend                                                        | AR-UPG-VIP  | ERL-UPG-VIP | TISCH-SO-NMAB                       | VERKAUF    | Vorverkauf                                 | 19 %                         | UST19 (Prüfung Verzehrguthaben) / ZUSATZ |
| 1624068   | Beer Pre Order                                                                            | AR-GAS-BPO  | ERL-GAS-VOR | STANDARD                            | VERKAUF    | Vorverkauf                                 | 19 %                         | UST19 / GASTRO                           |
| 1652617   | Breakfast Club – Das exklusive Sunday Upgrade beim Open Beatz                             | AR-GAS-BRK  | ERL-GAS-VOR | STANDARD (Merkmal GUELTIGKEIT SO)   | VERKAUF    | Vorverkauf (Kassenpreis 32,50 statt 39,90) | 19 %                         | UST19 / GASTRO                           |
| 61930     | Weekend mit Regular Camping und Lotus Belle 2P (EventPackage, aus FREE TICKETS umgehängt) | AR-PAK-0001 | ERL-PAK-KOM | STANDARD                            | VERKAUF    | Vorverkauf                                 | 19 % (wird nicht übernommen) | UST-OFFEN (Aufteilung) / PAKET           |

**Kontrolle der Summe** (per SQL gegen `tp_product` geprüft, keine fehlende und keine doppelte `source_id`):

- AR-EIN-WE 25, AR-EIN-2T 34, AR-EIN-1T 57, AR-EIN-GST 1, AR-CMP-STP 34: zusammen 151.
- Camping, Unterkunft und Ausstattung: 23.
- Zusatzleistungen, Upgrades, Gastronomie und Paket: 32.
- Gesamt: **206**.

**Diese Fälle gehen trotz Zuordnung in die Prüfliste:**

| Fall                                                   | Grund                                                                                  |
| ------------------------------------------------------ | -------------------------------------------------------------------------------------- |
| 61930                                                  | `package_without_components`, `vat_mismatch`                                           |
| 1624228                                                | `unknown_attribute_value`                                                              |
| 1624042                                                | `zero_price_paid_item` (Preis 0, Kundengebühr 12,90 Euro, Ticketpreise 5 bis 120 Euro) |
| 1624221, 1624222, 1624231, 1624223, 1624232, 1624219   | `priced_free_item` (40 Tickets, davon 14 payment_required)                             |
| 1633850                                                | `no_sales`                                                                             |
| 1666087, 1660809, 1666085, 1652617                     | `pos_price_mismatch` (Kassenpreis ungleich Onlinepreis); je zwei Zeilen in 50041       |
| Glamping 1646560, 1646416, 1646557, 1646558            | `vat_review` (Beherbergung eventuell 7 Prozent)                                        |
| VIP-Tische 1666179 bis 1666183 und 1624036 bis 1624040 | `bundled_credit` (Verzehrguthaben im Preis, siehe 4.1)                                 |

### 4.3 TicketPAY-Artikelgruppen zu Kategorie (nur Vorbelegung, 50038 mit `source_kind = tp_article_group`)

| Gruppen-ID | Artikelgruppe                       | Vorbelegte Kategorie                            | Hinweis                                                                                 |
| ---------- | ----------------------------------- | ----------------------------------------------- | --------------------------------------------------------------------------------------- |
| 313939     | FREE TICKETS                        | keine; die Gruppe setzt nur die Ausgabeart      | Das Paket 61930 wird manuell nach ERL-PAK-KOM umgehängt.                                |
| 313930     | WEEKEND TICKETS / „WEEKEND TICKET “ | ERL-EIN-WE                                      | Angesprochen wird über die Gruppennummer, nicht über den Namen. Der Name wird getrimmt. |
| 315366     | TWO DAYS TICKET                     | ERL-EIN-2T                                      |                                                                                         |
| 313932     | VIP WEEKEND TICKET                  | ERL-EIN-WE (Bereich VIP)                        |                                                                                         |
| 313940     | VIP TWO DAYS TICKET                 | ERL-EIN-2T (Bereich VIP)                        |                                                                                         |
| 313931     | DAY TICKETS                         | ERL-EIN-1T                                      |                                                                                         |
| 313933     | VIP DAY TICKETS                     | ERL-EIN-1T (Bereich VIP)                        |                                                                                         |
| 315432     | CAMPING OPTIONEN                    | ERL-CMP-STP                                     |                                                                                         |
| 322897     | BREAKFAST CLUB GRÜNER STADL         | ERL-GAS-VOR                                     |                                                                                         |
| 315435     | ZUSATZARTIKEL CAMPING               | gemischt: ERL-CMP-STR, ERL-GAS-VOR, ERL-CMP-SAN | Die Gruppe ist nach Einsatzort gebildet. Entschieden wird je Artikel.                   |
| 315425     | ZUSATZARTIKEL FESTIVAL              | ERL-ZUS-ERL                                     |                                                                                         |
| 313945     | UPGRADES                            | ERL-UPG-TIC                                     |                                                                                         |
| 315436     | VIP UPGRADE OPTIONEN                | ERL-UPG-VIP                                     |                                                                                         |
| 315431     | SCHLIESSFÄCHER FESTIVAL             | ERL-ZUS-SCH (Ort INFIELD)                       |                                                                                         |
| 315437     | SCHLIESSFÄCHER CAMPING              | ERL-ZUS-SCH (Ort CAMPGROUND)                    | Der Ort ist ein Merkmal, keine Kategorie.                                               |
| 320699     | EASY CAMPING                        | ERL-CMP-MIE                                     | Bezugsweg addon                                                                         |
| 320700     | PICK UP (FOR CAMPER)                | ERL-CMP-MIE                                     | Bezugsweg pickup                                                                        |
| 320659     | DELUXE CAMPING                      | ERL-CMP-GLA                                     |                                                                                         |

Alle 18 Gruppen sind abgedeckt.

### 4.4 TicketPAY-Gebührenarten (Referenzart `tp_fee_type`, Zusatz `provider` oder `customer`)

**Grundregeln:**

- Positive Beträge sind Aufwand (Geschäftsbuchungsgruppe DIENSTLEISTER).
- Negative Beträge sind Nebenerlös aus Kundengebühr. Die Umsatzsteuer wird **je Zeile** aus der Hauptleistung des Auftrags bestimmt (UST-HL): Hauptleistung mit 7 Prozent ergibt 7 Prozent, mit 19 Prozent ergibt 19 Prozent (bestätigt bei 98,3 Prozent der Aufträge mit einem Steuersatz, siehe 2.2).
- **Gemischte Aufträge (1 072):** Sie gehen **je Auftrag** in die Prüfliste mit Grund `fee_vat_ambiguous`. Die Katalogstufe liefert einen Aufteilungsvorschlag nach dem Anteil der Listen-Kundengebühren (50041) der Tickets je Steuersatz; die Bestätigung erfolgt als Sammelbestätigung. Die 7 Aufträge mit Kundengebühr ohne bepreistes Ticket gehen einzeln in die Prüfliste.
- Der gespeicherte negative Betrag ist netto. Der Wertanteil der Umsatzsteuer wird daraus berechnet.

| fee_type                        | positiv: Artikel            | negativ: Artikel | Umsatzsteuer                                                                    | Merkmal / Hinweis                                                                                                                             |
| ------------------------------- | --------------------------- | ---------------- | ------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| ticket_fee                      | AR-GEB-ANB-TIC              | AR-GEB-KUN-VVK   | Anbieter: UST19 Vorsteuer; Kunde: UST-HL                                        | 563 negative Sätze, Summen von 4,90, 6,90, 3,90, 2,90 und 1,90 (sowie 8,90 bis 29,90 bei VIP-Tischen) geteilt durch 1,07 beziehungsweise 1,19 |
| booking_fee                     | AR-GEB-ANB-BUC              | –                | UST19 Vorsteuer                                                                 | 2 Prozent vom Volumen                                                                                                                         |
| commission_fee                  | AR-GEB-ANB-ZAH              | –                | UST-OFFEN (möglicherweise steuerfreie Finanzdienstleistung)                     | Variante über ZAHLART: OHNE, KLARNA-LATER, KLARNA-NOW, KLARNA-OVERTIME, SEPA, SOFORT, VISA, MASTERCARD, VORKASSE, IDEAL                       |
| printing_fee_premium_ticket     | AR-GEB-ANB-SER / DRUCK      | AR-GEB-KUN-DRU   | UST-HL beziehungsweise UST19                                                    |                                                                                                                                               |
| printing_fee_ (abgeschnitten)   | –                           | AR-GEB-KUN-DRU   | UST-HL                                                                          | Prüfliste `new_source_key`                                                                                                                    |
| shipping_fee_de / _eu / _non_eu | AR-GEB-ANB-SER / VERSAND    | AR-GEB-KUN-VER   | UST-HL                                                                          | Merkmal VERSANDZONE: DE, EU, NICHT-EU                                                                                                         |
| shipping_fee_ (abgeschnitten)   | –                           | AR-GEB-KUN-VER   | UST-HL                                                                          | Prüfliste                                                                                                                                     |
| repersonalization_fee           | AR-GEB-ANB-SER / UMPERS     | AR-GEB-KUN-UMP   | UST-HL                                                                          |                                                                                                                                               |
| resale_percentage_fee           | AR-GEB-ANB-SER / RESALE     | AR-GEB-KUN-WVK   | UST-HL                                                                          |                                                                                                                                               |
| gift_package                    | AR-GEB-ANB-SER / VERPACKUNG | AR-GEB-KUN-GES   | Kunde: UST-HL (Prüfung, ob Verpackung eigenständige Leistung zu 19 Prozent ist) |                                                                                                                                               |
| refund_fee                      | AR-GEB-ANB-RUE              | –                | UST19 Vorsteuer                                                                 | sechs Zahlarten als Merkmal                                                                                                                   |
| voucher_fee                     | AR-GEB-ANB-GSC              | –                | UST19 Vorsteuer                                                                 | 98 Gebühren passen zu 98 Gutscheinen                                                                                                          |
| accessibility_fee               | AR-GEB-ANB-BAR              | –                | UST19 Vorsteuer (Prüfung)                                                       | eine Zeile mit 34,90 Euro ohne Namen; Prüfliste                                                                                               |

**Die Gebührenartikel im Einzelnen:**

- **Kundengebühren** (Kategorie GEB-KUN-*, Buchungsgruppe KUNDGEB, `item_kind` fee_customer): AR-GEB-KUN-VVK Vorverkaufsgebühr, AR-GEB-KUN-DRU Druckgebühr, AR-GEB-KUN-VER Versandkosten, AR-GEB-KUN-UMP Umpersonalisierungsgebühr, AR-GEB-KUN-WVK Weiterverkaufsgebühr, AR-GEB-KUN-GES Geschenkverpackung, AR-GEB-KUN-VOR Gebühr vor Ort.
- **Anbietergebühren** (Kategorie GEB-ANB-*, Buchungsgruppe ANBGEB, `item_kind` fee_provider): AR-GEB-ANB-TIC, AR-GEB-ANB-BUC, AR-GEB-ANB-ZAH, AR-GEB-ANB-SER (Varianten DRUCK, VERSAND, UMPERS, RESALE, VERPACKUNG), AR-GEB-ANB-RUE, AR-GEB-ANB-GSC, AR-GEB-ANB-BAR.
- **Kundengebühr am Produkt** (`customer_fees_cents`): nur ein Listenwert in 50041, **keine Buchung**. Damit wird nichts doppelt gezählt.
- **Nachweis an der Buchungszeile:** Gebührenzeilen tragen `item_reference_row_id` der deterministischen Referenz; ein Source-Link je Gebührenzeile ist nicht nötig (siehe 50032).

### 4.5 Gutscheine, Spenden und Kampagnen

| Quelle                                                                                                      | Referenz                                           | Artikel                            | Kategorie | Gruppen               | Regel                                                                                                                                                                                                                                                                                                          |
| ----------------------------------------------------------------------------------------------------------- | -------------------------------------------------- | ---------------------------------- | --------- | --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tp_voucher` (98 Stück; offener Saldo 2 090,20 Euro bei 96 initialized, dazu 150,00 Euro bei 2 deactivated) | `tp_voucher_pool`, Nummer = Event, Zusatz = Status | AR-DUR-GSC Wertgutschein TicketPAY | DUR-GSC   | UST-OFFEN / GUTSCHEIN | Gespeichert werden nur Anzahl und Saldo, keine Codes. Die Behandlung als Einzweckgutschein (Umsatzsteuer bei Ausgabe) oder als Mehrzweckgutschein (Verbindlichkeit) entscheidet die Buchhaltung. Die Einlösung ist ein Zahlungsmittel und kein Rabatt. Deaktivierte Gutscheine zählen nicht zum offenen Saldo. |
| `tp_donation` (0 Zeilen)                                                                                    | `tp_donation`, Nummer = Event                      | AR-DUR-SPE Spende                  | DUR-SPE   | UST00-NS / SPENDE     | erst nach Abgleich als Erlös oder durchlaufend                                                                                                                                                                                                                                                                 |
| `tp_campaign`                                                                                               | –                                                  | kein Artikel                       | –         | –                     | Marketingdimension                                                                                                                                                                                                                                                                                             |

### 4.6 GET-Buchungskategorien und Positionsarten

Entschieden wird immer nach dem Paar (`item_type`, `category_key`). Die GET-Kategorie bleibt als Eintrag in 50038 erhalten. Sie gibt nur die Vorbelegung für neue Artikel vor. Die Kategorie wird über `accounting_category_source_id` gelesen, solange der Loader `accounting_category_row_id` nicht zuverlässig füllt.

**Verkaufsartikel (SellProduct mit Produkt-ID):**

- Je Produkt-ID entsteht ein kanonischer Artikel mit Code `AR-G…`, per `source_verified` in der Stufe `get_product` (abgeleiteter Stammsatz aus `get-store/0006`). Produkt-IDs ohne abgeleiteten Stammsatz (derzeit 161) warten, bis die Ableitung nachgezogen ist.
- Die Umsatzsteuergruppe kommt aus dem `tax_rate` der Position. 0,07 ergibt UST07, 0,19 ergibt UST19, 0 ergibt eine Prüfung (zum Beispiel 21 Merchandise-Positionen mit 0 Prozent).
- Für Odoo gilt `odoo_sync_level = collective`, siehe 5.8.

| category_key                                                                                                                             | Kategorie   | Artikelregel                                                                         | Odoo-Sammelartikel      |
| ---------------------------------------------------------------------------------------------------------------------------------------- | ----------- | ------------------------------------------------------------------------------------ | ----------------------- |
| food.main                                                                                                                                | ERL-GAS-SPE | je Produkt                                                                           | AR-SAM-GAS-SPE-07       |
| food.snack, food.topping                                                                                                                 | ERL-GAS-SPE | je Produkt                                                                           | AR-SAM-GAS-SPE-07       |
| food.breakfast                                                                                                                           | ERL-GAS-FRU | je Produkt                                                                           | AR-SAM-GAS-FRU-07       |
| bev.alcoholic.beer                                                                                                                       | ERL-GAS-BIE | je Produkt                                                                           | AR-SAM-GAS-BIE-19       |
| bev.alcoholic.wine, bev.alcoholic.mix_wine, bev.alcoholic.sparkling_wine                                                                 | ERL-GAS-WEI | je Produkt                                                                           | AR-SAM-GAS-WEI-19       |
| bev.alcoholic.mix_spirits, bev.alcoholic.mix_spirits.energydrink, bev.alcoholic.spirits.shot, bev.alcoholic.spirits.bottle (nie benutzt) | ERL-GAS-SPI | je Produkt                                                                           | AR-SAM-GAS-SPI-19       |
| bev.alcoholic.other                                                                                                                      | ERL-GAS-ALK | je Produkt                                                                           | AR-SAM-GAS-ALK-19       |
| bev.nonalcoholic.water, softdrink, energydrink, other                                                                                    | ERL-GAS-AFG | je Produkt                                                                           | AR-SAM-GAS-AFG-19       |
| bev.nonalcoholic.coffee_tea                                                                                                              | ERL-GAS-HEI | je Produkt                                                                           | AR-SAM-GAS-HEI-19       |
| goods.merchandise                                                                                                                        | ERL-HAN-MER | je Produkt, Odoo als Einzelartikel                                                   | –                       |
| goods.general                                                                                                                            | ERL-HAN-WAR | je Produkt; Steuer 7 oder 19 Prozent je Produkt; EAN als Kandidat zum Zusammenführen | AR-SAM-HAN-WAR-07 / -19 |
| goods.tobacco                                                                                                                            | ERL-HAN-TAB | je Produkt                                                                           | AR-SAM-HAN-TAB-19       |

**Sonderzeilen, Systemschlüssel und Nicht-Verkaufsarten:**

| GET-Schlüssel                                                                                                                                                                                                                                                                      | item_type                   | Kategorie                              | Artikel / Variante                                                                                                                                                                                                 | Gruppen                                            | Behandlung                                                                                                           |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------- | -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| food.main mit `sys_m_se_discount` / `food_voucher`                                                                                                                                                                                                                                 | SellProduct ohne ID         | MIN-RAB-FOO                            | AR-MIN-FOO Foodmarke                                                                                                                                                                                               | Steuer der rabattierten Zeile (7 Prozent) / RABATT | negative Rabattzeile                                                                                                 |
| common.service mit `sys_m_se_discount` / `riesenradflatrate`                                                                                                                                                                                                                       | SellProduct ohne ID         | MIN-RAB-AKT                            | AR-MIN-AKT Aktionsrabatt / RIESENRAD                                                                                                                                                                               | UST19 / RABATT                                     | Rabatt auf AR-ZUS-RRF, Fahrtart Einzelfahrt                                                                          |
| `sys_m_se_discount` / `saturday_discount`                                                                                                                                                                                                                                          | SellProduct ohne ID         | MIN-RAB-AKT                            | AR-MIN-AKT / SAMSTAG                                                                                                                                                                                               | UST19 / RABATT                                     | 7 Positionen; Prüfliste `new_source_key` zur Bedeutung                                                               |
| common.pawn mit `sys_m_se_pawn` und `sys_m_se_pawn_return`, `product_variant_key` becherpfand_2_, bierkrugpfand_5_, flaschenpfand_2_, shotpfand_1_                                                                                                                                 | SellProduct ohne ID         | DUR-PFW-MEH                            | AR-DUR-PFW Warenpfand, Varianten BECHER, KRUG, FLASCHE, SHOT                                                                                                                                                       | UST-HL / PFAND-WARE (GET-Quellsatz 0 zulässig)     | Ausgabe mit positiver Menge, Rückgabe mit negativer Menge                                                            |
| common.pawn, `pet_pfand_0_25`                                                                                                                                                                                                                                                      | SellProduct ohne ID         | DUR-PFW-PET                            | AR-DUR-PFW / PET                                                                                                                                                                                                   | UST-HL / PFAND-WARE                                |                                                                                                                      |
| common.pawn, `ballpfand_5_`, `schluesselpfand_10_`, `controllerpfand_10_`, `niuway_5_`, `niuway_15_`, `niuway_50_`                                                                                                                                                                 | SellProduct ohne ID         | DUR-KAU-LEI                            | AR-DUR-KAU Kaution Leihgegenstand, Varianten BALL, SCHLUESSEL, CONTROLLER, NIUWAY-05, NIUWAY-15, NIUWAY-50                                                                                                         | UST00-NS / KAUTION                                 | echte Sicherheitsleistung                                                                                            |
| common.pawn „Kaution Matte“, „Kaution Zelt“, „Kaution Zubehör“ (mit ID, 0 Euro)                                                                                                                                                                                                    | SellProduct                 | DUR-KAU-CMP                            | AR-DUR-KMI Kaution Mietausrüstung, Varianten MATTE, ZELT, ZUBEHOER                                                                                                                                                 | UST00-NS / KAUTION                                 | Betrag fehlt in GET; Prüfliste                                                                                       |
| common.pawn Elternzeilen: „Becher Retour“, „Bierkrug Retour“, „Flasche Retour“, „Shot Retour“, „PET Pfand Retour“, „Controller Retour“, „Schlüsselpfand Retour“, „Ball Retour“, „Retour Zelt“, „Retour Zubehör“, „Extra Becher“, „Pfand Kickerbälle“, „Pfand Volleyball / Fußball“ | SellProduct mit ID, Wert 0  | TEC-PFR                                | AR-TEC-PFR Kopfzeile Pfandrückgabe                                                                                                                                                                                 | – / TECHNISCH                                      | **ohne Artikelmenge und ohne Wert**, damit Rückgaben nicht doppelt zählen                                            |
| common.tip `sys_tip`, Varianten `custom`, `percent_5.0000000000`, `percent_10.0000000000`, `percent_15.0000000000`                                                                                                                                                                 | SellProduct ohne ID         | DUR-TRI                                | AR-DUR-TRI Trinkgeld, Merkmal TRINKGELDART (CUSTOM, P05, P10, P15)                                                                                                                                                 | UST00-NS / TRINKGELD                               | durchlaufend                                                                                                         |
| common.fee, Produkte „0.5“, „1“, „2“ (19 Prozent)                                                                                                                                                                                                                                  | SellProduct                 | GEB-KUN-VOR                            | AR-GEB-KUN-VOR, Varianten 050, 100, 200                                                                                                                                                                            | UST19 / KUNDGEB                                    | Bedeutung unklar; Prüfliste                                                                                          |
| common.topup `topup-10`, `-20`, `-30`, `-50`, `-70`, `-80`, `-100`, `topup-custom` (neun Namensformen)                                                                                                                                                                             | TopupProduct                | DUR-GUT-AUF                            | AR-DUR-AUF Guthabenaufladung, Merkmal BETRAG (10, 20, 30, 50, 70, 80, 100, FREI)                                                                                                                                   | UST00-NS / GUTHABEN                                | Verbindlichkeit, kein Umsatz                                                                                         |
| common.topup „TopUp (korrektur)“ (`product_key` in UUID-Form) und ApiChange „TopUp Cash Correction“                                                                                                                                                                                | TopupProduct oder ApiChange | DUR-GUT-KOR                            | AR-DUR-KOR Guthabenkorrektur                                                                                                                                                                                       | UST00-NS / GUTHABEN                                | Die Regel verweist auf den konkreten Schlüssel, nicht auf ein Muster                                                 |
| common.topup `gift-custom`                                                                                                                                                                                                                                                         | TopupProduct                | MIN-FGU-KAS                            | AR-MIN-FGU Freiguthaben / KASSE                                                                                                                                                                                    | UST00-NS / FREIGUTH                                | Erlösschmälerung oder Marketingaufwand beim Verbrauch; keine Verbindlichkeit ohne Zahlungseingang                    |
| ApiChange „Remove Wrong Gift“, „Remove 300 GIFT“                                                                                                                                                                                                                                   | ApiChange                   | MIN-FGU-KOR                            | AR-MIN-FGU / KORREKTUR                                                                                                                                                                                             | UST00-NS / FREIGUTH                                | Rücknahme von Freiguthaben, geldwirksam                                                                              |
| common.service, OnlineDeliveryValueActivation                                                                                                                                                                                                                                      | Wertaktivierung             | DUR-GUT-WAK                            | AR-DUR-WAK Vorab-Guthaben / ONLINE                                                                                                                                                                                 | UST00-NS / GUTHABEN                                | Mehrzweckguthaben. Erlös und Umsatzsteuer entstehen beim Verbrauch in GET. Die Zahlungsseite ist abzustimmen.        |
| common.service, TicketDeliveryValueActivation und TicketOnlineValueActivation                                                                                                                                                                                                      | Wertaktivierung             | DUR-GUT-WAK                            | AR-DUR-WAK / TICKET, TICKET-ONLINE                                                                                                                                                                                 | UST00-NS / GUTHABEN                                | wie oben. In TicketPAY OB26 gibt es kein Guthabenprodukt; die Herkunft der rund 1,26 Millionen Credits ist unbelegt. |
| common.service, ApiChange „Remove VIP“, „Remove Backstage“, „Remove Day From Bracelet“, „Remove FR Test“, „18+“                                                                                                                                                                    | ApiChange                   | TEC-BEW                                | Bewegungsart Rechteänderung                                                                                                                                                                                        | –                                                  | kein Artikel                                                                                                         |
| common.service, ApiChange „Riesenradflatrate“ (66)                                                                                                                                                                                                                                 | ApiChange                   | ERL-ZUS-ERL                            | Berechtigung zu AR-ZUS-RRF, Menge ohne Geld                                                                                                                                                                        | –                                                  | Zutrittsereignis, kein Verkauf                                                                                       |
| common.service, SellProduct „Schließfach …“, „Regalplatz …“                                                                                                                                                                                                                        | SellProduct                 | ERL-ZUS-SCH                            | AR-ZUS-SCH mit Variante aus der Prüfung                                                                                                                                                                            | UST19 / ZUSATZ                                     | Artikel über beide Quellen; `manual_verified`                                                                        |
| common.service, SellProduct „Einzelfahrt“, „Flatrate“, „EDEKA rabattierte Fahrt“                                                                                                                                                                                                   | SellProduct                 | ERL-ZUS-ERL                            | AR-ZUS-RRF, Merkmal FAHRTART (EINZELFAHRT, FLATRATE, EDEKA-FAHRT)                                                                                                                                                  | UST19 / ZUSATZ                                     | über beide Quellen                                                                                                   |
| common.service, SellProduct „Hubscharuberflug“ (Tippfehler in der Quelle), „Tandemsprung“                                                                                                                                                                                          | SellProduct                 | ERL-ZUS-ERL                            | AR-ZUS-HUB, AR-ZUS-TFS                                                                                                                                                                                             | UST19 / ZUSATZ                                     | über beide Quellen                                                                                                   |
| common.service, SellProduct „Basic Matte“, „Basic Schlafsack“, „Basic Stuhl“, „Basic Tisch“                                                                                                                                                                                        | SellProduct                 | ERL-CMP-MIE                            | AR-CMP-AUS (LUFTMATRATZE, SLEEPINGBAG, CHAIR, TABLE), Bezugsweg vor Ort                                                                                                                                            | UST19 / CAMPING                                    | über beide Quellen                                                                                                   |
| common.service, SellProduct „Haftungsreduzierung“                                                                                                                                                                                                                                  | SellProduct                 | ERL-CMP-MIE                            | AR-CMP-HAF Haftungsreduzierung Miete (neu)                                                                                                                                                                         | UST19 / CAMPING                                    |                                                                                                                      |
| common.service, SellProduct „Powerstation Flatrate“, „Ladekabel“, „Eingedrückte 12V Dose“                                                                                                                                                                                          | SellProduct                 | ERL-CMP-STR                            | AR-CMP-STR, neue Varianten POWERSTATION, KABEL, SCHADEN                                                                                                                                                            | UST19 / CAMPING                                    |                                                                                                                      |
| common.service, SellProduct „Day Parking“, „Weekend Parking“ (Wert 0)                                                                                                                                                                                                              | SellProduct                 | ERL-ZUS-MOB                            | AR-ZUS-PRK Parken (neu)                                                                                                                                                                                            | UST19 / ZUSATZ                                     | Prüfliste: Wo wird Parken bezahlt?                                                                                   |
| common.service, SellProduct „Tattoo …“, „Braids …“, „Make-Up …“, „Massage …“, „Wellen/Glätten“, „Aufpreis …“, „Aufwand …“                                                                                                                                                          | SellProduct                 | ERL-ZUS-DIE                            | je Produkt                                                                                                                                                                                                         | UST19 / ZUSATZ                                     |                                                                                                                      |
| common.service, SellProduct „+ Addon …“, „+ Artist“, „+ Backstage Guest“, „+ Camping“, „+ Riesenradflatrate“, „+ Foodmarke“ (0 Prozent, Wert 0)                                                                                                                                    | SellProduct                 | ERL-EIN-BER                            | AR-EIN-BER Zutrittsberechtigung vor Ort, Merkmal BERECHTIGUNG                                                                                                                                                      | UST00-NS / TECHNISCH                               | keine Geldwirkung                                                                                                    |
| common.service, SellProduct „AgeCheck …“                                                                                                                                                                                                                                           | SellProduct                 | TEC-BEW                                | Bewegungsart Altersprüfung                                                                                                                                                                                         | –                                                  |                                                                                                                      |
| common.service, SellProduct „1“ bis „6“ (0 Prozent, zusammen 34 730 Credits)                                                                                                                                                                                                       | SellProduct                 | –                                      | keiner                                                                                                                                                                                                             | –                                                  | Prüfliste `no_rule` mit Betrag über dem Schwellwert; bleibt `unresolved` und blockiert den Abgleich                  |
| common.discount, common.voucher, common.ticket, common.donation                                                                                                                                                                                                                    | nie benutzt                 | MIN-RAB-AKT, DUR-GSC, ERL-EIN, DUR-SPE | AR-MIN-AKT, AR-DUR-GSG Wertgutschein GET, –, AR-DUR-SPE                                                                                                                                                            | –                                                  | Merkposten                                                                                                           |
| ohne Kategorie, TicketValidation                                                                                                                                                                                                                                                   | TicketValidation            | TEC-BEW                                | Bewegungsart Ticketeinlass. Geldanteil je Tickettyp: VIP-Tisch und VIP-Stehtisch auf AR-DUR-WAK / VIP-TISCH (bezahltes Guthaben aus AR-UPG-VIP); Producely, Influencer und übrige Tickets auf AR-MIN-FGU / EINLASS | UST00-NS / GUTHABEN beziehungsweise FREIGUTH       | Der Barcode in `product_ean` wird nie übernommen.                                                                    |
| ohne Kategorie, TagRestoreToNewTagSrc und Dest                                                                                                                                                                                                                                     | Chipwechsel                 | TEC-BEW                                | Bewegungsart Chipwechsel                                                                                                                                                                                           | –                                                  | nur Guthabensaldo je Chip                                                                                            |
| ohne Kategorie, MoneyTransfer                                                                                                                                                                                                                                                      | Geldtransfer                | TEC-BEW                                | Bewegungsart Umbuchung                                                                                                                                                                                             | –                                                  | Chipkennung im Namen maskieren; Summe 2,99 Credits ist abzustimmen                                                   |

**Sonderfälle der GET-Produkt-IDs, die in die Prüfliste gehen:**

- Produkt-ID 546ed7b9 hat zwei Namen („Perl Tomaten“ und „Snackster Tomaten“), Grund `name_changed`.
- 62 Namen mit mehreren Produkt-IDs (Zusammenführung nur manuell).
- Kategoriekonflikte bei Aperol Spritz, Espresso, Kaffee, Pommes, Nutella, Extras, Flügel, Sommerzeit Secco und den Produkten „1“ und „2“.
- Merchandise mit 0 Prozent Steuer (21 Positionen), Grund `vat_mismatch`.

### 4.7 GET-Tickettypen und Einlassnamen (Referenzart `get_ticket_type`, nur Artikelebene)

**Vorrang und Normalisierung:**

- Vorrang hat die Ticketbrücke `ticketpay:tickets` zu `get:tickets` über `barcode_hmac`. Sie liefert Variante, Preisstufe, Bezugsweg und Ausgabeart über das TicketPAY-Produkt.
- Der Tickettyp dient nur als Rückfall und als Prüfsumme. Er liefert **nie** die Ausgabeart und nicht den Bezugsweg (addon oder pickup).
- Normalisierer N1 gilt in beide Richtungen: „2 Days“ wird zu „Two Days“, „Sa+Su“ wird zu „Sa+So“, außerdem Trimmen und Zusammenfassen von Leerzeichen.

| GET-Tickettyp beziehungsweise Einlassname                                                                            | Artikel / Variante                                                                                                     |
| -------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Weekend Ticket / VIP Weekend Ticket                                                                                  | AR-EIN-WE / STD beziehungsweise VIP                                                                                    |
| 2 Days Ticket Fr+Sa, 2 Days Ticket Sa+Su                                                                             | AR-EIN-2T / STD-FRSA, STD-SASO                                                                                         |
| VIP 2 Days Ticket Fr+Sa / Sa+Su                                                                                      | AR-EIN-2T / VIP-FRSA, VIP-SASO                                                                                         |
| Dayticket Friday, Saturday, Sunday                                                                                   | AR-EIN-1T / STD-FR, STD-SA, STD-SO                                                                                     |
| VIP Dayticket Friday, Saturday, Sunday                                                                               | AR-EIN-1T / VIP-FR, VIP-SA, VIP-SO                                                                                     |
| Backstage Guest                                                                                                      | AR-EIN-GST                                                                                                             |
| Regular Camping Pass, Green Camping Pass, Car Camping                                                                | AR-CMP-STP / REGULAR, GREEN, CAR                                                                                       |
| Camping Pass                                                                                                         | AR-CMP-STP / OHNE-BEREICH                                                                                              |
| Easy Tent …, Lodge 2P, Lotus Belle …, Add on: …, Basic Camping Upgrade: …                                            | wie in 4.2, Bezugsweg nur über die Brücke                                                                              |
| Private Dixi                                                                                                         | AR-CMP-SAN; Variante offen, weil der Standort im Namen fehlt                                                           |
| Battery Box, Locker … (14 Namen), Hubschrauberrundflug, Riesenradflatrate, Tandemfallschirmsprung (ohne Tageszusatz) | wie in 4.2                                                                                                             |
| Ticket Upgrade, VIP Stehtisch …, VIP Tisch …, Beer Pre Order, Breakfast Club …                                       | wie in 4.2; „VIP Stehtisch Sonntag“ und „VIP Tisch Sonntagnachmittag / -abend“ über die Synonymtabelle von N1          |
| VIP Upgrade                                                                                                          | Prüfliste; Kandidat ist ein neuer Artikel AR-UPG-VIPZ (in TicketPAY OB26 nicht vorhanden)                              |
| Crew Standard, Crew mit Backstage / AAA                                                                              | AR-EIN-AKK / CREW, CREW-AAA                                                                                            |
| Artist                                                                                                               | AR-EIN-AKK / KUENSTLER                                                                                                 |
| Influencer, InfluencerFerry, influencerCreatorCamp                                                                   | AR-EIN-AKK / INFLUENCER; der Gift-Anteil geht nach AR-MIN-FGU / EINLASS                                                |
| Producely                                                                                                            | Vorschlag AR-EIN-AKK / BETRIEB, in der Prüfliste (Einlass mit Gift rund −7 230)                                        |
| Global Worker                                                                                                        | Vorschlag AR-EIN-AKK / BETRIEB, in der Prüfliste                                                                       |
| Managerkonten (Kassen-, Stand- und Verwaltungskonten mit Firmennamen)                                                | AR-EIN-AKK / BETRIEB; die Namen der einzelnen Konten werden nicht übernommen und in der Prüfliste nur maskiert gezeigt |
| WeekendAndCamping                                                                                                    | Prüfliste; Kandidat ist ein neuer Paketartikel                                                                         |
| 0 Test Ticket                                                                                                        | ausgeschlossen (Testkennzeichen)                                                                                       |
| leerer Name (rund 610 Einlässe)                                                                                      | bleibt `unresolved`                                                                                                    |

**Der Artikel AR-EIN-AKK „Akkreditierung“:**

- Kategorie ERL-EIN-AKK, `item_kind` accreditation, Buchungsgruppe EINTRITT, Ausgabeart AKKREDITIERUNG, `excluded_from_customer_kpi = true`.
- Merkmal PERSONENGRUPPE mit den Werten CREW, CREW-AAA, KUENSTLER, INFLUENCER, BETRIEB.

---

## 5. Zuordnungsregeln

### 5.1 Referenzarten in 50032 und 50038

| Quelle    | reference_type                  | reference_no                                       | reference_qualifier                                                                  | Ermittlung                                                        | Ziel                      |
| --------- | ------------------------------- | -------------------------------------------------- | ------------------------------------------------------------------------------------ | ----------------------------------------------------------------- | ------------------------- |
| TicketPAY | `tp_product`                    | `source_id`                                        | Bezugsweg (`addon`, `pickup`)                                                        | Namensregel liefert einen Vorschlag, Bestätigung in der Prüfliste | Variante                  |
| TicketPAY | `tp_ticket`                     | erbt über `ob_source_relation` (Ticket zu Produkt) | –                                                                                    | abgeleitet                                                        | Variante                  |
| TicketPAY | `tp_fee_type`                   | `fee_type`                                         | `provider` oder `customer`, bei commission_fee und refund_fee zusätzlich die Zahlart | deterministisch, `auto_link`                                      | Artikel oder Variante     |
| TicketPAY | `tp_voucher_pool`               | Event                                              | Status                                                                               | deterministisch                                                   | Artikel                   |
| TicketPAY | `tp_donation`                   | Event                                              | –                                                                                    | deterministisch                                                   | Artikel                   |
| TicketPAY | `tp_sold_article`               | Produkt-ID                                         | –                                                                                    | erst, wenn der Feldvertrag vorliegt                               | Variante                  |
| TicketPAY | Artikelgruppe                   | Gruppen-ID                                         | –                                                                                    | nur Vorbelegung der Kategorie, in 50038                           | Kategorie                 |
| GET       | `get_product`                   | `product_source_id`                                | –                                                                                    | `source_verified` 1:1                                             | Variante STANDARD         |
| GET       | `get_product_variant`           | `product_variant_source_id`                        | –                                                                                    | erbt vom Produkt                                                  | Variante                  |
| GET       | `get_system_key`                | `product_key`                                      | `product_variant_key`                                                                | deterministisch, `auto_link`                                      | Artikel oder Variante     |
| GET       | `get_item_type`                 | `item_type`                                        | –                                                                                    | deterministisch, `auto_link`                                      | Artikel oder Bewegungsart |
| GET       | Buchungskategorie               | `category_key`                                     | `item_type`                                                                          | nur Vorbelegung, in 50038                                         | Kategorie                 |
| GET       | `get_ticket_type`               | normalisierter Tickettyp                           | –                                                                                    | Namensregel, nur Vorschlag                                        | Artikel                   |
| Odoo      | `odoo_template`, `odoo_product` | Odoo-ID oder externe ID                            | –                                                                                    | vom Abgleich geschrieben                                          | Artikel, Variante         |
| manuell   | `manual`                        | frei                                               | –                                                                                    | nur manuell                                                       | Artikel oder Variante     |

**TicketPAY und GET werden auf Artikelebene nie direkt verbunden.** Beide verweisen unabhängig auf denselben `item_code`, und jede Referenz wird eigens bestätigt. `ob_source_bridge` bleibt auf Tickets beschränkt; `ob_source_relation` bleibt innerhalb eines Systems.

### 5.2 Ablauf je Ladelauf (Katalogstufe)

1. **Beobachten.** Der Loader schreibt wie heute Quelldatensätze und Spiegeltabellen. Danach liest die Katalogstufe neue und geänderte Quellschlüssel aus:
   - `tp_product`
   - `tp_fee` (je `fee_type` und Vorzeichen)
   - `tp_voucher`
   - `get_transaction_item` (je Produkt-ID, Systemschlüssel, Variante und `item_type`; Kategorie über `accounting_category_source_id`)
   - `get_ticket.ticket_type_name`

   Datensätze ohne `event_row_id` werden **zurückgestellt** (Grund `missing_event`). Das gilt heute für die 133 Produkte von 2022.

2. **Bestehende Referenz prüfen.** Gibt es eine aktive Referenz für Schlüssel und Edition, ist der Fall erledigt. Weicht `observed_name_hash` ab, entsteht ein Prüfeintrag `name_changed`. Die Referenz bleibt gültig, bis entschieden ist.
3. **Regeln nach Priorität auswerten.**
   - **Stufe A, deterministischer Schlüssel** (`auto_link`): Die Referenz wird sofort `rule_verified` (Nachweis `rule:<Regelcode>@<Version>`). Das ist buchungsfähig.
   - **Stufe B, Name, Gruppe, Tickettyp:** Die Referenz wird `rule_proposed` mit einem Prüfeintrag `new_proposal`.
   - **Wächter:** In folgenden Fällen geht der Quellschlüssel **immer** in die Prüfliste, auch in Stufe A: Steuersatz weicht ab (außer zulässige Quellsätze bei UST-HL), Merkmalswert unbekannt, Freiartikel bepreist, Paket ohne Bestandteile, Kassenpreis abweichend, Mehrfachtreffer, Guthaben im Preis.
4. **Verkaufspreis ableiten (50041).** Stufe, Kanal und Ausgabeart kommen aus der Regel. Preise, Gebühr und Zeitraum kommen aus dem Quelldatensatz.
5. **Nachweis.** Aktive Referenzen mit `source_verified`, `manual_verified` oder `rule_verified` sind buchungsfähig: entweder über `ob_item_source_link` am Quelldatensatz (Produkte) oder über `item_reference_row_id` an der Buchungszeile (Gebühren, GET-Systemzeilen). Erst dann trägt eine Buchungszeile `item_row_id`. Andere Zeilen werden mit `item_resolution = 'unresolved'` gebucht, damit die Summen vollständig bleiben.
6. **Nachbuchungslauf.** Nach jeder Entscheidung werden bisher unaufgelöste Buchungszeilen neu aufgelöst. Weil `ob_posting_line` nur anfügbar ist, entsteht je betroffener Zeile eine Stornozeile (`posting_kind = reversal`) und eine neue, aufgelöste Zeile mit `applies_to_posting_line_row_id`. Der Lauf ist idempotent.
7. **Odoo-Abgleich.** Er läuft nur für Artikel, deren Buchungsmatrix freigegeben ist (siehe 5.8).

### 5.3 Normalisierer

- **N1 (alle Namensregeln):**
  - Unicode-Normalform NFC
  - Trimmen und Zusammenfassen von Leerzeichen
  - „Sa+Su“ wird „Sa+So“, „2 Days“ wird „Two Days“, „ / -abend“ wird „/-abend“
  - Synonymtabelle `ob_item_name_synonym` (wie Segmentplan), zum Beispiel „VIP Stehtisch Sonntag“ zu „VIP Stehtisch Sonntagnachmittag/-abend“ und „Tandemfallschirmsprung“ zu „Tandemfallschirmsprung (Saturday & Sunday)“
  - Tagesnamen werden über die geschlossene Werteliste GUELTIGKEIT abgebildet: Thursday und Donnerstag auf DO, Friday und Freitag auf FR, Saturday und Samstag auf SA, Sunday und Sonntag auf SO
- **N2 (Gruppennamen):** Trimmen. Verglichen wird immer über die Gruppen-ID.

### 5.4 Regelkatalog für Open Beatz 2026 (Stand Entwurf, Freigabe je Edition)

**TicketPAY-Namensregeln** (Modus `propose`, Geltung Event 118605):

| Regel        | Priorität | Muster auf `name_de` nach N1                                                                                                                                                  | Wächter                                                 | Ziel                                                                                                                                                                                             |
| ------------ | --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| TP26-PAK     | 10        | `product_type = EventPackage`                                                                                                                                                 | –                                                       | AR-PAK-* manuell, Bestandteile Pflicht                                                                                                                                                           |
| TP26-FREI    | 20        | `^(?<base>.+) \((?<a>Free\|Gewinnspiel\|Handicapped\|Kostenlos)\)$`                                                                                                           | Preis 0, Steuer 0                                       | Artikel und Variante aus der Nachschlagetabelle für `base`; Ausgabeart aus `a` (Free wird FREI, Gewinnspiel wird GEWINNSPIEL, Handicapped wird BARRIEREFREI); „Backstage Guest“ wird GAESTELISTE |
| TP26-EIN-WE  | 30        | `^(?<vip>VIP )?Weekend Ticket \((Preisstufe (?<n>\d+)/(?<m>\d+)\|(?<tk>Tageskasse))\)$`                                                                                       | Gruppe in {313930, 313932}, Steuer 7 Prozent, Preis > 0 | AR-EIN-WE / `{BEREICH}`, Stufe n/m oder TK                                                                                                                                                       |
| TP26-EIN-2T  | 30        | `^(VIP )?Two Days Ticket (?<paar>Fr\+Sa\|Sa\+So) \((Preisstufe (?<n>\d+)/(?<m>\d+)\|Tageskasse)\)$`                                                                           | Steuer 7 Prozent                                        | AR-EIN-2T / `{BEREICH}-{PAAR}`                                                                                                                                                                   |
| TP26-EIN-1T  | 30        | `^(?<vip>VIP )?Dayticket (?<tag>Friday\|Saturday\|Sunday\|Thursday) \((Preisstufe …\|Tageskasse)\)$`                                                                          | Steuer 7 Prozent                                        | AR-EIN-1T / `{BEREICH}-{TAG}`                                                                                                                                                                    |
| TP26-CMP-STP | 30        | `^(?<art>Car Camping\|Green Camping Pass\|Regular Camping Pass) \((Preisstufe …\|Tageskasse)\)$`                                                                              | Steuer 7 Prozent                                        | AR-CMP-STP / `{STELLPLATZ}`                                                                                                                                                                      |
| TP26-CMP-GLA | 40        | `^(?<typ>Lodge\|Lotus Belle) (?<p>\d)P$`                                                                                                                                      | Steuer 19 Prozent                                       | AR-CMP-GLA                                                                                                                                                                                       |
| TP26-CMP-ZLT | 40        | `^Easy Tent (?<p>\d)P( \+ \d Luftmatratzen)?$`                                                                                                                                | –                                                       | AR-CMP-ZLT                                                                                                                                                                                       |
| TP26-CMP-ABH | 40        | `Pick Up Easy Tent (?<t>Basic\|small)$`                                                                                                                                       | –                                                       | AR-CMP-ABH. Das Muster setzt hinter „Easy Tent“ an; ein früherer Entwurf hatte beide Varianten gleichgesetzt.                                                                                    |
| TP26-CMP-AUS | 45        | `^(?<weg>Add on\|Basic Camping Upgrade): (Easy \|Zzz )?(?<a>Chair\|Pavillon\|Sleepingbag\|Table\|Luftmatratze)$`                                                              | –                                                       | AR-CMP-AUS / `{AUSSTATTUNG}`, Zusatz Bezugsweg                                                                                                                                                   |
| TP26-ZUS-SCH | 40        | `^Locker (?<typ>Large\|Small\|Volt) \+ (.+?)( - (?<tag>Friday\|Saturday\|Sunday))? \((?<ort>Infield\|Campground)\)$`                                                          | –                                                       | AR-ZUS-SCH / `{ORT}-{TYP}-{TAG oder WE}`                                                                                                                                                         |
| TP26-UPG-VIP | 40        | `^VIP (?<art>Stehtisch\|Tisch) (?<tag>Freitag\|Samstag\|Sonntag)(?<f>nachmittag\|abend\|nachmittag/-abend)$`                                                                  | Guthaben im Preis → Prüfeintrag `bundled_credit`        | AR-UPG-VIP                                                                                                                                                                                       |
| TP26-EINZEL  | 50        | exakte Namen: Hubschrauberrundflug, Riesenradflatrate, Tandemfallschirmsprung (…), Ticket Upgrade, Beer Pre Order, Breakfast Club …, Battery Box (Campground), Private Dixi … | –                                                       | jeweiliger Artikel                                                                                                                                                                               |

**Deterministische Regeln** (Modus `auto_link`, systemweit):

| Regel             | Schlüssel                                                                                                                                                                         | Ziel          |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------- |
| TPF-01 bis TPF-13 | `fee_type` mit Vorzeichen (und Zahlart)                                                                                                                                           | Tabelle 4.4   |
| TPF-99            | abgeschnittene Typen `printing_fee_`, `shipping_fee_`                                                                                                                             | nur Prüfliste |
| GET-SYS-*         | `product_key` in {`sys_m_se_pawn`, `sys_m_se_pawn_return`, `sys_m_se_discount`, `sys_tip`, `topup-*`, `gift-custom`, Schlüssel von „TopUp (korrektur)“} mit `product_variant_key` | Tabelle 4.6   |
| GET-TYPE-*        | `item_type` ungleich SellProduct und TopupProduct                                                                                                                                 | Tabelle 4.6   |

**GET-Regeln** (Modus `propose`):

| Regel     | Muster                                                                                                                             | Ziel                                                                                                                        |
| --------- | ---------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| GET-SVC-* | Name in `common.service` (Schließfach, Regalplatz, Riesenrad, Hubschrauber, Tandem, Basic, Parking, Powerstation, „+ …“, AgeCheck) | Tabelle 4.6                                                                                                                 |
| GET-API-* | ApiChange-Namen (Remove …, Riesenradflatrate, TopUp Cash Correction)                                                               | Tabelle 4.6                                                                                                                 |
| GET-TT    | normalisierter Tickettyp                                                                                                           | Tabelle 4.7                                                                                                                 |
| GET-CAT   | `SellProduct` mit Produkt-ID                                                                                                       | neuer Artikel `AR-G…` mit der Kategorie aus 4.6. `source_verified` für die Identität, die Kategorie gilt nur als Vorschlag. |

### 5.5 Prüfliste (50037)

**Gründe (`reason_code`):**

| Grund                        | Bedeutung                                                                                         |
| ---------------------------- | ------------------------------------------------------------------------------------------------- |
| `new_proposal`               | neuer Vorschlag aus einer Namensregel                                                             |
| `no_rule`                    | keine Regel greift                                                                                |
| `rule_conflict`              | mehrere Regeln mit gleicher Priorität                                                             |
| `unknown_attribute_value`    | zum Beispiel ein Donnerstag in einer älteren Werteliste oder ein Campingpass ohne Bereich         |
| `vat_mismatch`               | Quellsteuer weicht von der Gruppe ab und ist nicht als zulässiger Quellsatz hinterlegt            |
| `vat_review`                 | Steuer fachlich prüfen, zum Beispiel Glamping                                                     |
| `bundled_credit`             | Artikel enthält Verzehrguthaben, das in GET als Guthaben gebucht wird (VIP-Tische)                |
| `fee_vat_ambiguous`          | Kundengebühr in einem Auftrag mit gemischten Steuersätzen (je Auftrag, mit Aufteilungsvorschlag)  |
| `zero_price_paid_item`       | bepreister Artikel mit Nullpreis                                                                  |
| `priced_free_item`           | Freiartikel mit Preis, oder Status free bei bepreistem Produkt                                    |
| `unpaid_checked_in`          | Ticket mit Status payment_required, das eingecheckt wurde                                         |
| `pos_price_mismatch`         | Kassenpreis weicht vom Onlinepreis ab                                                             |
| `name_changed`               | Name bei gleichem Schlüssel geändert                                                              |
| `category_conflict`          | gleicher Name, andere GET-Kategorie                                                               |
| `new_source_key`             | neuer Quellschlüssel                                                                              |
| `new_edition`                | neue Edition                                                                                      |
| `package_without_components` | Paket ohne Bestandteile                                                                           |
| `missing_event`              | Quelldatensatz ohne Eventbezug                                                                    |
| `missing_master`             | GET-Produkt-ID ohne abgeleiteten Stammsatz oder Position ohne aufgelöste Kategorie                |
| `privacy_block`              | Barcode, Chipkennung oder Kontoname im Namen oder EAN-Feld; der Eintrag wird nur maskiert gezeigt |
| `unresolved_amount`          | Buchungszeilen ohne Artikel mit Betrag über dem Schwellwert                                       |
| `no_sales`                   | Produkt ohne Verkäufe                                                                             |

**Bedienung:**

- **Sortierung:** nach Grund, Quelle und Edition, innerhalb davon nach betroffenem Betrag absteigend.
- **Entscheidungen:** annehmen, umhängen, neuen Artikel anlegen (übernimmt die Vorbelegungen der Kategorie), ablehnen, oder daraus eine Regel ableiten.
- **Sammelbestätigung:** je Regel und Edition erlaubt. Der Nachweis besteht aus Regelcode, Regelversion und der Liste der Quellnummern.
- **Ergebnis:** Die Referenz wird `manual_verified`.
- **Abgelehnte Vorschläge** werden nicht erneut vorgeschlagen, solange sich `observed_name_hash` nicht ändert.

**Sperrwirkung:**

- Offene Einträge mit Betrag über dem Schwellwert halten den Abgleich der Edition im Status `Awaiting Reconciliation`.
- `vat_mismatch`, `vat_review`, `bundled_credit` und `privacy_block` blockieren immer. Weil Einträge je Quellschlüssel und nicht je Zeile entstehen, erzeugt zum Beispiel der Warenpfand mit GET-Quellsatz 0 keinen Eintrag je Position; der Satz 0 ist bei UST-HL als zulässig hinterlegt.

**Oberfläche:**

- Zuerst eine Leseansicht mit Export und Import als Tabelle für die Fachbereiche.
- Später in Odoo über `openbeatz.workspace.migration.review` mit der Kategorie `item_mapping`.

**Erwartete Prüfeinträge für Open Beatz 2026:**

- 206 Vorschläge aus den Namensregeln, als Sammelbestätigung je Regel.
- Dazu die Sonderfälle aus 4.2 (Paket, Campingpass ohne Bereich, Ticket-Upgrade, sechs Freiartikel mit Preis, Stufe ohne Verkäufe, vier Kassenpreisabweichungen, vier Glamping-Varianten, zehn VIP-Tische).
- 1 072 gemischte Aufträge `fee_vat_ambiguous` (Sammelbestätigung des Aufteilungsvorschlags) und 7 Aufträge mit Kundengebühr ohne bepreistes Ticket.
- Die abgeschnittenen Gebührentypen und die Barrierefreiheitsgebühr.
- 14 Tickets `unpaid_checked_in` beziehungsweise `priced_free_item` mit Status payment_required, 5 Tickets mit Status free in bepreisten Produkten.
- Die 2 594 Nullpreistickets. Sie sind kein Artikelproblem, sondern bekommen an der Buchungszeile `value_reason_code = NULLPREIS-UNGEKLAERT`.
- GET: alle `common.service`-Namen, die Produkte „1“ bis „6“, `common.fee`, `saturday_discount`, die Kategoriekonflikte, Merchandise mit 0 Prozent, Parken, die Akkreditierungs-Tickettypen einschließlich „Global Worker“ und die Produkt-IDs ohne abgeleiteten Stammsatz.

### 5.6 Manuelle Overrides

- **Umhängen:** Ein Override ist eine Referenz mit `link_method = manual_verified`, Nachweis und Prüfer.
- **Vorrang:** Ein Override hat Vorrang vor jeder Regel. Ein Regellauf überschreibt ihn nie. Widerspricht eine Regel einem Override, entsteht ein Prüfeintrag `rule_conflict`.
- **Paket 61930:** Die Umhängung aus FREE TICKETS ist ein fester Override `M-TP-01`.

### 5.7 Versionierung und Gültigkeit

- **Regeln:**
  - Tragen `version` und `status` und werden je Edition freigegeben (Vier-Augen-Prinzip).
  - Eine neue Version löst die alte ab (`retired`). Bestehende Referenzen behalten ihren `mapping_rule_row_id` und damit die Version.
  - Eine neue Edition bekommt nie automatisch die Freigabe der Vorgängeredition. Alle Treffer werden `new_edition`-Vorschläge.
- **Referenzen:**
  - Haben `valid_from` und `superseded_at`. Eine Umhängung setzt die alte Referenz auf `superseded` und legt eine neue an.
  - Buchungszeilen behalten ihren `item_reference_row_id` sowie die Schnappschüsse von Kategorie, Phase und Gruppen. Eine Umhängung wirkt auf bereits gebuchte Zeilen nur über Storno und Neubuchung.
- **Kategorien:** Haben `valid_from` und `valid_until`. Eine Umhängung wirkt nur auf neue Buchungen.
- **`mapping_version`:** Steht an allen Tabellen wie bisher. Ein Nachbuchungslauf ist je `mapping_version` wiederholbar und idempotent.

### 5.8 Abbildung nach Odoo

| OpenBeatz                                                                                | Odoo                                                                                            | Regel                                                                                                                                                                                                                                                                                                                                        |
| ---------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 50033 Kategorie                                                                          | `product.category` mit `complete_name` = `odoo_category_path`                                   | Das Erlöskonto kommt aus 50059 (Vorgabe ohne Edition), nicht aus dem Abteilungsstandard 3400.                                                                                                                                                                                                                                                |
| 50030 Artikel                                                                            | `product.template`                                                                              | `name` ohne Preisstufe, `default_code` = `item_code`, `categ_id`, `type` = `service` oder `consu`, `taxes_id` aus 50056 × INLAND über 50060, `sale_ok` erst nach Freigabe. Externe ID `openbeatz.item_<item_code>` in `ir.model.data` **und** im Identitätsregister.                                                                         |
| 50034 und 50035                                                                          | `product.attribute`, `product.attribute.value`                                                  | `create_variant` aus `odoo_create_variant`, Standard `dynamic`, damit nur vorhandene Kombinationen entstehen                                                                                                                                                                                                                                 |
| 50031 und 50039                                                                          | `product.template.attribute.line`, `product.product`                                            | `default_code` = `item_code/variant_code`. Die Variante wird über die Merkmalskombination gefunden.                                                                                                                                                                                                                                          |
| 50057 und 50058 mit 50060                                                                | `account.fiscal.position`                                                                       | Die Steuerzuordnung „Unentgeltliche Ausgabe“ bildet 7 und 19 Prozent auf 0 Prozent ab. Kundengebühren bekommen die Steuer je Zeile explizit gesetzt.                                                                                                                                                                                         |
| 50059 Erlösposition                                                                      | `analytic_distribution` auf der Verkaufszeile                                                   | Der Abgleich setzt die Verteilung je Zeile aus Geschäftsgruppe, Produktgruppe und Edition, zum Beispiel ONLINE-SHOP × EINTRITT × OB26 auf `OB26-26-15-023` und FREIKONTINGENT × EINTRITT × OB26 auf `OB26-26-15-024`.                                                                                                                        |
| 50041                                                                                    | kein Produktfeld                                                                                | Felder an Verkaufszeile und Engagement: `x_ob_edition`, `x_ob_price_stage`, `x_ob_price_phase_class`, `x_ob_sales_channel`, `x_ob_issue_type`. Keine Preisliste, weil der Preis immer aus der Quelle kommt. `list_price` bleibt 0.                                                                                                           |
| GET-Gastronomie                                                                          | Sammel-Template je Kategorie Ebene 3 und Steuersatz, zum Beispiel „Gastronomie Bier 19 Prozent“ | Die Einzelartikel bleiben im kanonischen Speicher und in der Auswertung.                                                                                                                                                                                                                                                                     |
| Bestehender Staging-Katalog (20 Templates, 125 Varianten in „OpenBeatz / Ticketkatalog“) | –                                                                                               | Per Prüfliste auf die 20 Artikel und 66 Varianten abbilden (Referenzen `odoo_template` und `odoo_product`). Überzählige Varianten und Templates archivieren, nicht löschen, nicht verdoppeln. Die Differenz von 125 zu 66 Varianten deutet darauf hin, dass im Staging Preisstufen oder Ausgabearten als Varianten angelegt sind (Frage 26). |

**Segmente und Engagement:**

- `segment.py` bekommt Filter auf `categ_id` (child_of), `product_tmpl_id`, `product_template_attribute_value_ids`, `x_ob_edition`, `x_ob_price_phase_class`, `x_ob_issue_type` und `item_kind`.
- `engagement.py` speichert zusätzlich `product_tmpl_id`, `categ_id`, `x_ob_edition`, `x_ob_price_stage`, `x_ob_price_phase_class` und `x_ob_issue_type`.
- Die Segmenttabellen 50050 bis 50054 des Segmentplans lesen Kategorie und Artikel aus dieser Struktur.

### 5.9 Bildung der Buchungszeilen aus den Quellen

**TicketPAY `tp_ticket`** (weil `tp_sold_article` leer ist):

| Ticketstatus                            | Buchungszeile                                                                                                                                                                                                                                                                                                                                                                                |
| --------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| approved, sold, repersonalized, claimed | Menge +1. Der Wert kommt aus `price_cents`. Die Ausgabeart kommt aus der Referenz. Die Geschäftsbuchungsgruppe kommt aus dem Auftragskanal: shop, addon, manager, resale_payment, personalization_payment; bei Stufe TK ist sie TAGESKASSE.                                                                                                                                                  |
| invited                                 | **Menge +1 als Ausgabe** mit Wert 0, Ausgabeart aus der Referenz (bei Freiartikeln FREI, GEWINNSPIEL, BARRIEREFREI oder GAESTELISTE), Geschäftsbuchungsgruppe FREIKONTINGENT. Zusätzlich Belegung des Kontingents (50044). Begründung: 3 579 von 5 420 Einladungen wurden eingecheckt. Einladungen in bepreisten Produkten (96, davon 65 eingecheckt) bekommen zusätzlich einen Prüfeintrag. |
| uninvited                               | Rücknahme: Stornozeile mit Menge −1 und `applies_to_posting_line_row_id`, falls eine Ausgabezeile existiert; sonst keine Zeile                                                                                                                                                                                                                                                               |
| free                                    | Menge +1, Ausgabeart FREI, Geschäftsbuchungsgruppe FREIKONTINGENT. Die 5 Tickets mit Status free in bepreisten Produkten gehen mit `value_reason_code = FREIARTIKEL-MIT-PREIS` in die Prüfliste.                                                                                                                                                                                             |
| deactivated, refunded                   | Ursprungszeile plus Stornozeile mit Menge −1 und `applies_to_posting_line_row_id`. Das Datum ist das der Stornierung, sonst das Beobachtungsdatum mit Prüfhinweis, weil die Stornierungen nicht verknüpft sind.                                                                                                                                                                              |
| payment_required                        | keine Wertzeile. Ist das Ticket eingecheckt (11 von 14), Menge +1 mit Wert 0 und `value_reason_code = UNBEZAHLT-EINGECHECKT`, Prüfeintrag `unpaid_checked_in`.                                                                                                                                                                                                                               |
| timedout, reserved                      | keine Zeile                                                                                                                                                                                                                                                                                                                                                                                  |

**TicketPAY `tp_fee`:**

- Je Zeile eine Buchungszeile mit Menge `quantity`.
- Artikel nach Tabelle 4.4, Nachweis über `item_reference_row_id`.
- Kundengebühr mit Steuer je Hauptleistung; gemischte Aufträge nach bestätigtem Aufteilungsvorschlag.

**GET `get_transaction_item`:**

- **Pos mit Status Ok oder Refunded** und SellProduct: Verkauf.
- **PosRefund:** Rücknahme mit negativer Menge.
- **Canceled:** keine Zeile, denn das ist ein Status.
- **Warenpfand und Kaution:** eigene Artikel. Die Pfandrückgabe-Kopfzeile bekommt keine Menge und keinen Wert.
- **Aufladung, Wertaktivierung, Freiguthaben, Guthabenanteil beim Einlass (VIP-Tische) und Chipvorgänge:** Die Zeilen gehen in das Guthaben-Hauptbuch (Sicht 50203) in der Währung CREDIT, bis die Normalisierung geprüft ist. Sie sind **kein** Umsatz.
- **Kassenwährung** (`item_currency_value_gross`): nur als Zahlungsinformation.

---

## 6. Lückenanalyse

### 6.1 Was bleibt

- **`ob_item`:** bleibt mit `row_id`, `item_no` (bigint), Folge `ob_item_no_seq`, Prüfregel `ob_item_no_positive`, `display_name`, `status` und `source_of_truth`.
- **`item_kind`:** bleibt als Spalte, und `admission` bleibt als Wert (Schutzregel G5).
- **`ob_item_source_link`:** bleibt als Nachweis je Quelldatensatz, mit Teilindex und `validate_source_link_resource`, jeweils erweitert.
- **Weitere Strukturen, die bleiben:**
  - `ob_source_relation` (Ticket zu Produkt, Position zu Produkt), weiterhin nur innerhalb eines Systems
  - `ob_source_bridge`, nur für Tickets
  - `ob_posting_line` als einzige, nur anfügbare Buchungswahrheit; 50200 bis 50203 bleiben Sichten
  - `ob_posting_group` als Buchungsbeleg (keine Buchungsgruppe im Sinne von 50055 bis 50058)
- **TicketPAY- und GET-Spiegeltabellen:** bleiben als Quellebene. `article_group`, `article_variant` und `vat_percentage` bleiben Quellmerkmale.
- **`tp_product_dim`:** bleibt als Quelldimension.
- **GET-Ableitung:** Die Ableitung von Produkten und Varianten aus Positionen (Migration 0006, committet) bleibt.

### 6.2 Was sich ändert, je Paket

**Migrationsnummern:** Die Identitätsauflösung beansprucht `openbeatz-store/0006_identity_resolution.sql`, der Segmentplan `0006_event_master.sql` bis `0013_privacy_and_retention_functions.sql`. Dieser Plan vergibt deshalb **keine festen Nummern**. Vorgeschlagene Reihenfolge (Nummern in Schritt 0 festlegen): Identitätsauflösung, Veranstaltungsstamm (Segmentplan), dann die vier Migrationen A bis D dieses Plans, wobei A die Migration `item_catalog` des Segmentplans ersetzt.

**`packages/openbeatz-store`**

| Datei                                                                   | Änderung                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `migrations/0006_identity_resolution.sql`                               | von der Identitätsauflösung belegt, **nicht** verwenden                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `migrations/NNNN_event_master.sql` (Segmentplan)                        | 50021 bis 50024 und Editionsfelder an `ob_event`; hier nur ergänzt um `day_no` und den Wert `DO` in 50023                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| A `migrations/NNNN_item_catalog.sql`                                    | `ob_item` bekommt `item_code` (mit Auslöser für AR-G-Codes und Prüfregel für das Format), `display_name_en`, `item_category_row_id`, `product_posting_group_code`, `vat_product_posting_group_code`, `base_unit_code` (statt `base_unit`), `admission_relevant`, `excluded_from_customer_kpi`, `is_system_item`, `sale_allowed`, `purchase_allowed`, `odoo_sync_level`, `collective_item_row_id`, `edition_event_row_id`, `predecessor_item_row_id` und `blocked`. `ob_item_kind_valid` (`0001:68`) und `ob_item_status_valid` (`0001:69`) werden ersetzt. Neue Prüfregel für `admission` unter ERL-EIN. Neue Tabellen 50031, 50033 bis 50035, 50039, 50041 bis 50046 und `ob_item_name_synonym`. `v_openbeatz_item_activity` (`0001:443-482`) bekommt Kategoriepfad, Variante und Gruppen.                         |
| B `migrations/NNNN_item_posting_setup.sql`                              | Neue Tabellen 50055 bis 50060 im Schema `openbeatz_ledger`. Auslöser: `sale_allowed = true` oder `status = 'active'` nur mit freigegebener Buchungsmatrix.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| C `migrations/NNNN_item_reference_and_mapping.sql`                      | Neue Tabellen 50032, 50036, 50037 und 50038. Die Prüfregel für `auto_link` gilt nur für deterministische Felder. `ob_item_source_link` bekommt `item_variant_row_id` und `item_reference_row_id`. `link_method` wird um `rule_verified` erweitert (`0001:115-121`), mit Prüfregel „Nachweis beginnt mit `rule:`“. `validate_source_link_resource` (`0001:189-228`) erlaubt `source_verified` zusätzlich für `get:transaction_items` (nur über eine GET-Produkt- oder -Variantenreferenz); `ticketpay:fees` und `ticketpay:vouchers` haben nur deterministische Schlüssel (5.1) und werden `rule_verified` oder `manual_verified` verknüpft. Der Referenztyp muss zur Ressource des verknüpften Datensatzes passen. `is_known_source_resource` (`0005:24-50`) kennt diese Ressourcen bereits und bleibt unverändert. |
| D `migrations/NNNN_posting_line_item_detail.sql`                        | Neue Spalten an `ob_posting_line` nach 3.2, darunter `item_resolution`. `ob_posting_line_resolution_valid` (`0001:156-160`) wird in eine Regel für Debitor und Veranstaltung (`relation_resolution`) und eine für den Artikel (`item_resolution`) aufgeteilt. `validate_canonical_posting_links` (`0005:236-275`) wird ersetzt: Der Artikel wird gegen `item_resolution` geprüft, `rule_verified` ist erlaubt, der Prüfweg über `item_reference_row_id` kommt hinzu, die Variante gehört zum Artikel, die Referenz ist aktiv. Der Beziehungsweg (`0003:136-140`) akzeptiert `rule_verified` an der Produktverknüpfung. `ob_item_daily_metric` bekommt `item_variant_row_id`, `issue_type_code` und `price_phase_class` im eindeutigen Schlüssel (`0004:4-9`).                                                       |
| `migrations/meta/_journal.json` und die Momentaufnahmen                 | Einträge für A bis D                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `src/schema.ts`                                                         | `ob_item` (457-487), neue Tabellen, `ob_posting_line` (674-788), Tageskennzahl (837-889), `openbeatzSourceResourceValues` (37-78), Buchungsarten (80-116; `product_variant_observed` bekommt ein Ziel)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `src/contracts.ts`                                                      | `openbeatzItemSchema` (107-121) wird erweitert. Schemas für Variante, Referenz, Regel, Prüfeintrag, Verkaufspreis und Gruppen. `masterKind` (184) wird um `item_variant` ergänzt.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `src/schema.test.ts`                                                    | Erwartungen an `item_kind` und die neuen Tabellen anpassen                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| neu `seeds/item-structure-v1.json` und CLI-Befehl `seed:item-structure` | Kategoriebaum, Merkmale mit geschlossenen Wertelisten, Synonyme, Einheiten, Ausgabearten, Gruppen, Matrizen mit Status `pruefung`, die 20 TicketPAY-Artikel und die Systemartikel, die OB26-Regeln als `draft`, Quellkategoriezuordnungen (50038). Wird je Mandant eingespielt und ist versioniert.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `README.md`                                                             | Den veralteten Satz zur GET-Produktbeziehung korrigieren und die Artikelstruktur beschreiben                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |

**`packages/ticketpay-store` und `packages/ticketpay-client`**

| Datei                                                                                | Änderung                                                                                                                                                                                                                                                                                                                        |
| ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ticketpay-store/migrations/0007_ticketpay_store_order_ticket_commercial_fields.sql` | `tp_product` bekommt `extra_article`, `stats_group`, `visibility`, `tags` (jsonb), `min_order`, `max_order`, `priority`, `non_refundable`, `pos_possible`. `tp_ticket` bekommt `ticket_name`, `original_price_cents`, `ticket_fee_cents`, `vat_percentage`, `channel`, `tags`. `tp_fee` bekommt `percentage`. Journal ergänzen. |
| `ticketpay-store/src/schema.ts`                                                      | `tp_product` (378-418), `tp_ticket` (539-597), `tp_fee` (790-831)                                                                                                                                                                                                                                                               |
| `ticketpay-client/src/models/index.ts`                                               | Die Felder ausdrücklich in `ticketpayProductSchema` und im Ticketschema aufnehmen, statt sie nur über `passthrough` durchzureichen                                                                                                                                                                                              |

**`packages/get-store`**

| Datei                                                                                                                     | Änderung                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/schema.ts` (Zeilen 387, 488, 587, 623)                                                                               | Die TypeScript-Aufzählung für `derivation` je Tabelle auf die Werte der Datenbank-Prüfregel einschränken (Verkaufsstelle und Kasse: `provider`, `transactions`; Produkt und Variante: `provider`, `transaction_items`). Die Migration `0006_derived_master_data.sql` ist committet und bleibt unverändert.                                                                                                                                                                    |
| `migrations/0007` bis `0009` (umgesetzt: 0007 Steuersatz und Projekte, 0008 Ticketfelder der Transaktion, 0009 Reparatur) | `product_ean` bei `item_type <> 'SellProduct'` leeren. Neu ist `product_ean_hmac`. Bestehende Ticket-Barcodes (derzeit 55 169) werden bereinigt. Chipkennungen in `name` werden maskiert. Nachträglich `accounting_category_row_id` aus `accounting_category_source_id` füllen (derzeit 829 434 Positionen). Neue Fremdschlüssel: `get_product_variant.accounting_category_row_id` auf `get_accounting_category` und `tax_rate_row_id` auf `get_tax_rate` (Projekt und Satz). |
| `src/schema.ts`                                                                                                           | `get_product_variant` (607-640), `get_transaction_item` (737-798)                                                                                                                                                                                                                                                                                                                                                                                                             |

**`packages/source-store-loader`**

| Datei                                | Änderung                                                                                                                                                                                                                                                                                                          |
| ------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/ticketpay-mapping.ts`           | Zusätzliche Produkt-, Ticket- und Gebührenfelder übernehmen. Gruppennamen trimmen. `event_row_id` auch bei nachgeladenen Produkten auflösen (Befund 2022). `paid` am Ticket untersuchen und korrigieren. Kampagnenbeträge nicht doppelt in Cent umrechnen. Stornierungen über `related_record_row_id` verknüpfen. |
| `src/get-mapping.ts` (Zeile 179-290) | EAN-Regel und Maskierung der Chipkennungen vor dem Speichern. Auflösung von `accounting_category_row_id` reparieren (Ladefehler ab etwa 15:04 Uhr). Systemschlüssel und `product_variant_key` unverändert übernehmen. Status Canceled kennzeichnen. Ableitung für Produkt-IDs ohne Stammsatz nachziehen.          |
| Aufruf nach dem Spiegeln             | Neue Katalogstufe (siehe unten)                                                                                                                                                                                                                                                                                   |

**Umgesetzt als Projektor-Job `item_catalog` in `packages/openbeatz-projector` und Migrationen 0007/0008 in `openbeatz-store` (statt eines eigenen Pakets `openbeatz-item-catalog`). Geplanter Umfang:**

- Normalisierer N1 und N2 mit Synonymtabelle
- Regelmaschine für 50036 mit benannten Gruppen, Wertelisten, Wächtern und Nachschlagetabellen
- Schreiben von 50032, 50041 und 50037
- Aufteilungsvorschlag für Kundengebühren gemischter Aufträge
- Nachbuchungslauf für `unresolved` als Storno und Neubuchung
- CLI für Entscheidung, Sammelbestätigung, Regelfreigabe, Export und Import der Prüfliste
- Alle Ausgaben ohne personenbezogene Daten

**Odoo-Anbindung**

| Datei                                                                                                                                      | Änderung                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| ------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/odoo-workflows/src/odoo-standard-adapter.ts`                                                                                     | Neue Dienste: `categories.upsert`, `attributes.upsert`, `attributeValues.upsert`, `products.upsertTemplate` (mit `default_code`, `categ_id`, `taxes_id`, `supplier_taxes_id`, `type` und Merkmalszeilen), `products.resolveVariant`, `fiscalPositions.resolve`, `externalIds.bind`. Die Fähigkeitsprüfung (346-352) wird um `categ_id`, `taxes_id`, `default_code`, `attribute_line_ids` und `property_account_income_categ_id` erweitert. `UpsertProductInput` (114-130) wird erweitert. |
| `packages/ticketpay-to-odoo/src/workflows/ticketpay-to-odoo-sync.ts` (`syncProduct`, 224-281)                                              | Statt je Quellprodukt wird je Artikel und Variante gesendet: `itemCode`, `variantCode`, Kategoriepfad, Gruppen, Edition, Preisstufe, Phasenklasse, Kanal, Ausgabeart. Die TicketPAY-Nummer bleibt externe Referenz. Kategorie und Steuer nur bei Status `freigegeben`.                                                                                                                                                                                                                    |
| `packages/get-to-odoo/src/workflows/get-to-odoo-sync.ts` (`syncProduct`, 141-190)                                                          | Artikel kommen aus dem kanonischen Stamm statt vom leeren Stammdatenendpunkt. Gastronomie geht als Sammelartikel, Merchandise und Zusatzleistungen als Einzelartikel.                                                                                                                                                                                                                                                                                                                     |
| `odoo_addons/openbeatz_event_marketing/models/ingestion.py` (`_ingest_product_definition`, 134-153)                                        | Template je `item_code` suchen oder anlegen, Variante über Merkmale, Kategorie und Steuer übernehmen. Staging-Katalog umhängen.                                                                                                                                                                                                                                                                                                                                                           |
| `odoo_addons/openbeatz_event_marketing/models/engagement.py` (13-33), `odoo_addons/openbeatz_marketing_campaigns/models/segment.py` (9-39) | Neue Felder und Filter nach 5.8                                                                                                                                                                                                                                                                                                                                                                                                                                                           |

**Auswertung**

| Datei                                                         | Änderung                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `packages/analytics-store/migrations/0015_item_dimension.sql` | `ob_item_dim` und `ob_item_variant_dim` für beide Quellen: Artikel, Variante, Kategoriepfad Ebene 1 bis 3, Gruppen, Artikelart, `admission_relevant`. `tp_product_dim` (256-316) bekommt `item_code` und `variant_code`. `tp_ticket_fact` (523) bekommt `item_code`, `variant_code`, `issue_type_code` und `price_phase_class`. GET-Faktentabellen bekommen `item_code`. `tp_sold_article_fact` (567-597) bekommt einen Produktbezug, sobald ein Vertrag vorliegt. |
| `packages/ticketpay-to-analytics/src/index.ts`                | Produktprojektion (69-96, 677-700) mit Artikel, Variante, Phase und Ausgabeart. Check-in-Kennzahl nur bei `admission_relevant`. Eingeladene Tickets zählen als ausgegeben.                                                                                                                                                                                                                                                                                         |
| `packages/analytics-core/src/index.ts:41`                     | Neue Dimensionen `item`, `item_category`, `edition`, `price_phase_class`, `issue_type` neben `product`                                                                                                                                                                                                                                                                                                                                                             |

**Kundenreise**

| Datei                                                                  | Änderung                                                                                                         |
| ---------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `packages/customer-journey/src/model.ts:44-56`, `src/match.ts:276-351` | Artikel, Variante und Kategorie statt nur Quellprodukt. Der Preis kommt aus dem Ticket, nie aus dem Listenpreis. |
| `packages/customer-journey/src/format.ts:71`                           | **Barcode im Klartext entfernen** (Datenschutzbefund)                                                            |

**Dokumentation**

| Datei                                                | Änderung                                                                                                                                                                                                                                                                                                                                  |
| ---------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `docs/openbeatz-unified-data-model.md`               | Zeile 30-42, 66-71 und 137-153: `Event_No` am Artikel entfällt (ist dann optional und nur für Pakete), `Item_Type` wird auf `item_kind` abgebildet, Variantencode 20 statt 10 Zeichen. Der Tabellenkatalog (214-244) wird um 50021 bis 50024, 50033 bis 50039, 50041 bis 50046 und 50055 bis 50060 erweitert. Die Posten bleiben Sichten. |
| `docs/openbeatz-customer-segment-event-item-plan.md` | Abschnitt 4.2 und 4.3 auf diese Struktur umstellen: Kategoriebaum aus 3.5 (VIP ist Variante, keine Kategorie), Variante ohne Edition und Preisstufe, Preisstufe in 50041, `ob_item_bundle_line` durch 50042 ersetzen, Schema von 50036 festlegen.                                                                                         |
| `docs/openbeatz-identity-resolution-spec.md:207`     | G5 auf die Prüfregel „admission nur unter ERL-EIN“ verweisen und die Behandlung von `accreditation` klären                                                                                                                                                                                                                                |
| `docs/openbeatz-article-structure-plan.md`           | dieses Dokument                                                                                                                                                                                                                                                                                                                           |

---

## 7. Umsetzungsplan

**Reihenfolge und Abhängigkeiten:**

| Schritt | Teilaufgabe                                                                                                                                                                                                                                                        | Abhängig von | Tests und Abnahme                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0       | Migrationsnummern mit Identitätsauflösung (0006) und Segmentplan (0006 bis 0013) abstimmen; Tabellennummern nach 3.1 in allen drei Dokumenten festschreiben; Variantenmodell des Segmentplans ablösen; TypeScript-Aufzählung `derivation` im get-store korrigieren | –            | Migrationsjournal ohne Lücken und ohne doppelte Nummer. Keine Tabellennummer doppelt vergeben. `pnpm -r test` grün.                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| 1       | **Datenschutz zuerst:** get-store `0007` (EAN, Chipkennungen, Nachfüllen der Kategorie), Anpassung in `get-mapping.ts`, customer-journey `format.ts:71`                                                                                                            | 0            | Test: Nach dem Laden gibt es keine TicketValidation-Position mit `product_ean`. Test: Keine Chipkennung im Namen. Test: Jede Position mit `accounting_category_source_id` hat `accounting_category_row_id`. Snapshot-Test des Kundenreise-Berichts ohne Barcode.                                                                                                                                                                                                                                                                                     |
| 2       | ticketpay-store `0007` und Mapper-Korrekturen (Felder, Trimmen, `event_row_id`, `paid`, Kampagnen-Faktor, Stornoverknüpfung)                                                                                                                                       | 0            | Test des Mappings mit Beispielantworten. Nachladen von OB26: 206 Produkte mit `stats_group` und `extra_article`. Kampagne Corporate Benefits mit 240,98 Euro Warenkorb.                                                                                                                                                                                                                                                                                                                                                                              |
| 3       | openbeatz-store Veranstaltungsstamm (Segmentplan) und Migration A (Stamm, Kategorie, Variante, Merkmale, Preis, Phase, Kontingent, Einheit, Ausgabeart) mit Schema, Verträgen und Seed                                                                             | 0            | Migrationstest auf leerer Datenbank. Prüfregeltests: Zyklus im Kategoriebaum, `admission` außerhalb ERL-EIN, ungültiger `item_code`, Artikel ohne jede Variante, Artikel ohne Merkmale ohne Variante `STANDARD`. Seed ist idempotent.                                                                                                                                                                                                                                                                                                                |
| 4       | openbeatz-store Migration B (Gruppen und Matrizen) mit Seed im Status `pruefung`                                                                                                                                                                                   | 3            | Test: `sale_allowed = true` ohne freigegebene Matrix wird abgelehnt. Test: Die Matrix löst FREIKONTINGENT × EINTRITT × OB26 nach `OB26-26-15-024` auf.                                                                                                                                                                                                                                                                                                                                                                                               |
| 5       | openbeatz-store Migration C (Referenz, Regel, Prüfliste, Quellkategoriezuordnung, erweiterter Source-Link)                                                                                                                                                         | 3            | Test: `auto_link` bei `name_de` wird abgelehnt. Test: nur eine aktive Referenz je Schlüssel. Test: Referenz mit Barcode wird abgelehnt. Test: `rule_verified` ohne Nachweis `rule:` wird abgelehnt.                                                                                                                                                                                                                                                                                                                                                  |
| 6       | Paket `openbeatz-item-catalog`: Normalisierer, Regelmaschine, Prüfliste, CLI                                                                                                                                                                                       | 5, 2         | **Golden-Test:** Die 206 OB26-Produkte ergeben genau die Tabelle 4.2 (20 Artikel, 66 Varianten, 53 888 Tickets, 5 849 271,90 Euro). Test: Keine Namensregel verknüpft automatisch. Test: Ein Wiederholungslauf erzeugt keine neuen Einträge. Test: Gemischte Aufträge erzeugen einen Eintrag je Auftrag mit Aufteilungsvorschlag. **Regeltest 2022:** „Dayticket Thursday“ ergibt DO oder `unknown_attribute_value`, nie SO. „Weekend Ticket (Kostenlos)“ ergibt FREI oder `vat_mismatch`, nie VERKAUF. Datensätze ohne Event werden zurückgestellt. |
| 7       | Sammelbestätigung OB26 durch Ticketing und Buchhaltung, Fixierung der Overrides (Paket, Campingpass ohne Bereich)                                                                                                                                                  | 6            | Liste der Bestätigungen mit Regelversion als Nachweis                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| 8       | openbeatz-store Migration D (Buchungszeile, getrennte Artikelauflösung) und Projektion aus `tp_ticket` und `tp_fee`, danach Nachbuchungslauf                                                                                                                       | 7, 4         | Summenabgleich je Artikel gegen 4.1. Gültige Tickets 47 899 und 5 810 582,10 Euro. Einladungen: 5 420 Ausgabezeilen mit Wert 0, Rücknahme bei uninvited. Die Steuer der Kundengebühr folgt der Hauptleistung (Stichproben −4,58 bei 7 Prozent und −3,28 bei 19 Prozent). Test: Eine Zeile mit bekannter Veranstaltung und unbekanntem Artikel ist zulässig. Test: Nachbuchung erzeugt Storno und Neuzeile, ändert keine bestehende Zeile. Test der Idempotenz.                                                                                       |
| 9       | GET nach Ende der Ladung: Systemschlüssel, Positionsarten, Tickettypen, `AR-G`-Artikel, Prüfliste Gastronomie und Dienstleistung                                                                                                                                   | 1, 6, 8      | Summen je Kategorie gegen die Neuauswertung. Die Pfandrückgabe zählt nicht doppelt (Menge der Kopfzeilen = 0). Canceled erzeugt keine Zeile. Refunded und PosRefund ergeben netto 0. Guthabenzeilen, einschließlich VIP-Tisch-Guthaben beim Einlass, landen nicht im Umsatz.                                                                                                                                                                                                                                                                         |
| 10      | analytics-store `0015`, Projektionen und `analytics-core`-Dimensionen                                                                                                                                                                                              | 8            | Check-in-Quote nur bei `admission_relevant`. Vergleich nach Phasenklasse für OB26 plausibel.                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| 11      | Freigabe der Matrizen durch die Buchhaltung (Abschnitt 8)                                                                                                                                                                                                          | 4            | freigegebene Zeilen mit Prüfer                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| 12      | Odoo: Adapter, `ticketpay-to-odoo`, `get-to-odoo`, `ingestion.py`, Umhängen des Staging-Katalogs, Segment- und Engagementfelder                                                                                                                                    | 10, 11       | Test gegen Staging: 20 Templates, 66 Varianten, keine Doppelanlage, `sale_ok` nur bei freigegebenen Artikeln. Steuerzuordnung „Unentgeltliche Ausgabe“ ergibt 0 Prozent. Ein Segment „Inhaber Wochenendticket“ enthält Verkauf und Freiausgabe einschließlich Einladungen.                                                                                                                                                                                                                                                                           |
| 13      | Historische Editionen laden (125447 mit 330 Produkten, 109459, 94978, 79556, 33962), Vorschläge mit Grund `new_edition` je Edition prüfen, Preisphasen und Veranstaltungstage pflegen                                                                              | 6, 2         | Je Edition 100 Prozent der Produkte bestätigt oder begründet offen. Vergleichsbericht OB22 bis OB27 nach Artikel und Phasenklasse.                                                                                                                                                                                                                                                                                                                                                                                                                   |
| 14      | Dokumentation (Datenmodell, Segmentplan, README, Identitätsspezifikation)                                                                                                                                                                                          | 3 bis 5      | Review                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |

**Parallelisierbar:**

- Die Schritte 1 und 2 können parallel laufen, ebenso 3 und 4.
- Schritt 9 wartet auf das Ende der GET-Ladung (Zeile `exit` in `load-get.err`).

---

## 8. Offene Fragen an den Fachbereich

**Buchhaltung und Steuerberatung**

1. **Freitickets:** Ist die unentgeltliche Ausgabe steuerbar (unentgeltliche Wertabgabe), oder bleibt es bei 0 Prozent über die Steuerzuordnung? Wie werden die 40 Freiartikel-Tickets mit Preis behandelt, insbesondere die 14 unbezahlten, von denen 11 eingecheckt wurden?
2. **Paket 61930:** Wie wird der Paketpreis auf die Bestandteile aufgeteilt (Festbetrag, Anteil, Einzelverkaufspreis)? Das gilt auch für die „inkl. Camping“-Pakete aus 2022, die pauschal mit 19 Prozent geführt sind.
3. **Glamping (Lodge, Lotus Belle):** 19 Prozent wie in der Quelle, oder 7 Prozent als kurzfristige Beherbergung?
4. **Warenpfand:** Folgt es der Getränkelieferung (heute in GET mit 0 Prozent gebucht)? Sind Schlüssel-, Controller-, Ball- und Niuway-Pfand sowie die Kautionen echte, nicht steuerbare Sicherheitsleistungen?
5. **Kundengebühren:** Bestätigt die Buchhaltung die Regel „Gebühr folgt der Hauptleistung“ (bei 98,3 Prozent der Aufträge mit einem Steuersatz belegt)? Gilt für die 1 072 gemischten Aufträge die Aufteilung nach Anteil der Listen-Kundengebühren?
6. **Zahlungsabwicklungsgebühren:** Sind sie steuerfrei oder Vorsteuer?
7. **TicketPAY-Gutscheine:** Einzweckgutschein (Umsatzsteuer bei Ausgabe) oder Mehrzweckgutschein (Verbindlichkeit)? Ab wann gilt der offene Saldo von 2 090,20 Euro (96 aktive Gutscheine) als Verbindlichkeit?
8. **Gift-Guthaben** (Stichprobe 15:55 Uhr: 48 265 Credits an der Kasse und 43 680 beim Einlass ausgegeben, 58 865,52 verbraucht): Erlösschmälerung, Marketing- oder Bewirtungsaufwand?
9. **Vorab-Guthaben** (Wertaktivierung Online und Ticket, zusammen rund 2,63 Millionen Credits in der Stichprobe): Über welchen Kanal wurde es bezahlt, obwohl TicketPAY OB26 kein Guthabenprodukt hat? Wie wird es abgestimmt, damit kein Umsatz doppelt entsteht?
10. **VIP-Tische:** Der Tischpreis (22 600 Euro) wird beim Einlass fast vollständig als Guthaben (rund 21 600 Credits) auf den Chip gebucht. Ist der Tisch ein Verzehrgutschein (Mehrzweckguthaben, Umsatz erst beim Verzehr), eine Mischleistung mit Reservierungsanteil, oder bleibt es bei 19 Prozent auf den vollen Preis und das Guthaben ist Rabatt?
11. **Trinkgeld und Spende:** Durchlaufender Posten? Ist das „Spendenticket“ aus 2022 (10 Euro, 7 Prozent) eine Spende oder ein Ticket?
12. **Erlöskonten und Erlöspositionen:** Wie sehen sie für Camping, Schließfach, Zusatzartikel, Upgrade, Gastronomie, Weiterverkauf und Tageskasse aus? Heute steht dort „Prüfung“.
13. **Schwellwert:** Ab welchem Betrag blockieren unaufgelöste Buchungszeilen den Abgleich einer Edition? Die GET-Produkte „1“ bis „6“ allein summieren sich auf 34 730 Credits.

**Ticketing**

14. **Standard und VIP:** Haben sie dieselbe Erlösposition (Voraussetzung dafür, dass VIP eine Variante bleibt)? Falls nicht, wird VIP ein eigener Artikel, und das muss vor dem ersten Odoo-Abgleich feststehen.
15. **Camping Pass (Free):** Bezieht er sich auf Regular oder Green Camping?
16. **Nullpreistickets:** Woher kommen die 2 594 approved-Tickets mit Preis 0 in bepreisten Produkten (Gutschein, Aktion, Weiterverkauf)?
17. **Einladungen:** Ist bestätigt, dass eine Einladung (invited) als ausgegebenes Ticket gilt? 3 579 von 5 420 wurden eingecheckt. Warum gibt es 96 Einladungen in bepreisten Produkten?
18. **Ticket-Upgrade:** Von welchem Artikel zu welchem wird aufgewertet? Kann TicketPAY die Verknüpfung zum Ursprungsticket liefern? 58 von 80 Tickets sind deactivated.
19. **Kontingente:** Wie groß sind die geplanten Kontingente je Preisstufe und je Freikontingent? TicketPAY exportiert sie nicht.
20. **Nicht geladene Quellen:** Kann `tp_sold_article` mit offiziellem Feldvertrag freigeschaltet werden, und fehlen weitere Gebührenzeilen?
21. **Akkreditierung:** Soll sie `admission` sein? Das hätte Auswirkungen auf die Schutzregel G5, wenn Crew-Mitglieder zusätzlich ein eigenes Ticket haben.

**Gastronomie und Betrieb**

22. **Odoo-Ebene der Gastronomie:** Als Sammelartikel je Kategorie und Steuersatz, oder für ausgewählte Sortimentsartikel einzeln (zum Beispiel Bier 0,5 Liter, Longdrink 0,3 Liter, Wasser 0,5 Liter)? Wer pflegt die Sortimentsliste?
23. **Unklare GET-Produkte:** Was sind die Produkte „1“ bis „6“ (0 Prozent), die Gebühren „0.5“, „1“ und „2“ vor Ort, der „saturday_discount“ und die Parkpositionen mit Wert 0? Wo wird Parken bezahlt?
24. **Kategoriekonflikte:** Welche Kategorie gilt jeweils für Aperol Spritz, Espresso, Kaffee, Pommes, Nutella, Extras, Flügel und Sommerzeit Secco? Warum ist Merchandise teilweise mit 0 Prozent gebucht?
25. **Weitere Einlassnamen:** Was sind „WeekendAndCamping“, „VIP Upgrade“ und „Global Worker“? Welcher Artikel steckt dahinter?

**Marketing und Reporting**

26. **Editionsvergleich:** Die Anforderung ist bisher nicht dokumentiert. Welche Kennzahlen je Artikel, Phasenklasse und Tag vor Festivalbeginn sollen verglichen werden, netto oder brutto?
27. **Gastronomie-Segmente:** Reichen Segmente auf Kategorieebene (bei Sammelartikeln in Odoo), oder werden artikelgenaue Segmente gebraucht?
28. **Staging-Katalog:** Die Quelltabelle `OpenBeatz_Ticketartikel_Stamm_und_Mapping.xlsx` liegt nicht im Repository. Sind dort Preisstufen oder Ausgabearten als Varianten angelegt (125 Varianten gegenüber 66 hier)? Das muss vor dem Umhängen des Staging-Katalogs geklärt werden.

---

## Korrekturen durch Prüfung

Geprüft am 28.09.2026 zwischen 15:30 und 15:56 Uhr per Nur-Lese-SQL auf `tpstore`, `getstore` und `obstore` sowie gegen den Stand des Repositorys. Keine Datei im Repository wurde geändert.

**(a) Vollständigkeit der TicketPAY-Artikel**

1. Alle 206 `source_id` von Event 118605 stehen genau einmal in 4.2. Es fehlt keine, keine ist doppelt, keine ist erfunden (Mengenvergleich Dokument gegen `tp_product`).
2. Die Kennzahlen je Artikel in 4.1 (Produkte, Tickets, gültige Tickets, Umsatz) stimmen für alle 20 Artikel mit der Datenbank überein; Summen 206, 53 888, 47 899 und 5 849 271,90 Euro bestätigt.
3. Die 133 Produkte aus 2022 bleiben wegen leerem `event_row_id` zurückgestellt; das ist korrekt beschrieben.

**(b) Vollständigkeit der GET-Zuordnung** 4. Alle 30 Buchungskategorien und alle 10 Positionsarten sind zugeordnet. Alle 18 TicketPAY-Artikelgruppen sind zugeordnet. 5. Ergänzt: `sys_m_se_discount` mit Variante `saturday_discount` (fehlte), die tatsächliche Form der Trinkgeldschlüssel (`percent_5.0000000000` und so weiter), der UUID-Schlüssel von „TopUp (korrektur)“, die geldwirksamen ApiChange-Einträge „Remove Wrong Gift“ und „Remove 300 GIFT“ (bisher fälschlich als reine Rechteänderung behandelt), der Einlassname „Global Worker“ und die Schreibvarianten „VIP Stehtisch Sonntag“ und „VIP Tisch Sonntagnachmittag / -abend“. 6. Korrigiert: Die GET-Kennzahlen stammten aus einem Stand mit 215 710 Transaktionen; ersetzt durch den Stand 15:55 Uhr (1 033 904 Positionen, 468 152 Transaktionen mit Positionen, bis 26.07.2026). „Rund 21 000 Barcodes“ korrigiert auf alle 55 169 TicketValidation-Positionen; „56 Namen mit mehreren IDs“ auf 62; Wertaktivierungen von 1,48 auf rund 2,63 Millionen Credits; Gift-Kennzahlen in Frage 8 aktualisiert. 7. Neu gefunden: Ladefehler im GET-Loader. 829 434 Positionen haben `accounting_category_source_id`, aber kein `accounting_category_row_id`, obwohl alle Quell-IDs im Stamm existieren. Aufgenommen in 2.4, 5.2, 6.2 und Schritt 1. 8. Korrigiert: `get_product` ist nicht leer, sondern enthält 1 405 abgeleitete Stammsätze (`derivation = transaction_items`); 161 Produkt-IDs aus den Positionen fehlen noch. Neuer Prüfgrund `missing_master`. 9. Korrigiert: Entscheidung 4 behauptete, Freiartikel ließen sich aus GET auflösen. Das Gegenteil trifft zu: Der GET-Tickettyp enthält keine Ausgabeart; 16 939 „Weekend Ticket“ in GET entsprechen 14 263 bezahlten plus 2 673 freien TicketPAY-Tickets. Die Ausgabeart kommt nur über die Ticketbrücke.

**(c) Kollisionen von Tabellennummern und Namen** 10. Kollision mit dem committeten Segmentplan (`docs/openbeatz-customer-segment-event-item-plan.md`): Dort sind 50033 bis 50038 mit teilweise anderer Bedeutung und 50050 bis 50054 für Segmente vergeben; 50023 ist dort der Veranstaltungstag. Neu nummeriert: Regel 50039 → 50036, Prüfliste 50056 → 50037, neue Quellkategoriezuordnung 50038 wie Segmentplan, Merkmal der Variante 50036 → 50039, Verkaufspreis 50037 → 50041, Paketbestandteil 50038 → 50042, Preisphase 50057 → 50043, Kontingent 50059 → 50044, Einheit 50060 → 50045, Ausgabeart 50061 → 50046, Buchungsgruppen und Matrizen 50050 bis 50055 → 50055 bis 50060, Festivaltag 50058 entfällt zugunsten von 50023. Alle Verweise im Dokument und im ER-Diagramm angepasst. 11. Kollision bei Migrationsnummern: `openbeatz-store/0006` ist von Identitätsauflösung und Segmentplan doppelt beansprucht, `0007` bis `0010` vom Segmentplan. Dieser Plan vergibt nun keine festen Nummern mehr (Migrationen A bis D, Festlegung in Schritt 0). 12. Namensnähe: Die bestehende Tabelle `openbeatz_ledger.ob_posting_group` ist ein Buchungsbeleg, keine Buchungsgruppe. Im Dokument klargestellt. 13. Methodenname vereinheitlicht: `rule_approved` → `rule_verified` (wie Segmentplan, Nachweis beginnt mit `rule:`). 14. Editionsfelder an 50020 auf den Segmentplan abgestimmt (`festival_code` als Verweis auf 50021, `event_kind` statt `edition_kind`, Festivaldaten aus 50023). 15. Konflikt im Variantenmodell: Der Segmentplan modelliert Edition und Preisstufe als Variante. Als ausdrückliche Abweichung markiert; Anpassung des Segmentplans in 6.2 aufgenommen.

**(d) Widersprüche zu bestehenden Prüfregeln und Auslösern** 16. `ob_posting_line` ist nur anfügbar (Auslöser `ob_posting_line_immutable`, `0001:389-391`). Der Nachbuchungslauf „löst unaufgelöste Zeilen neu auf“ war so nicht umsetzbar; korrigiert auf Storno plus Neuzeile (3.4 Regel 8, 5.2, 5.7, Schritt 8). 17. `ob_posting_line` hat bereits `relation_resolution`; die geplante neue Spalte `resolution_status` wäre doppelt gewesen. Zudem verlangt `ob_posting_line_resolution_valid` (`0001:156-160`) bei `unresolved`, dass Debitor, Artikel und Veranstaltung gemeinsam leer sind. Ersetzt durch eine eigene Spalte `item_resolution` und eine aufgeteilte Prüfregel. 18. `validate_canonical_posting_links` verlangt, dass die Methode der Verknüpfung gleich `relation_resolution` ist, und kennt auf dem Beziehungsweg nur `source_verified` und `manual_verified`. Ergänzt: Prüfung gegen `item_resolution`, Zulassung von `rule_verified`, dritter Prüfweg über `item_reference_row_id`, damit nicht je Gebührenzeile (rund 127 000) und je GET-Systemposition (rund 370 000) ein Source-Link nötig ist. 19. `is_known_source_resource` kennt `ticketpay:fees`, `ticketpay:vouchers` und `get:transaction_items` bereits; die geplante Anpassung entfällt. Nur `validate_source_link_resource` muss erweitert werden. 20. `ob_item_status_valid` (`0001:69`) erlaubt `review` nicht; Erweiterung ausdrücklich aufgenommen. 21. Die Regel „jeder Artikel hat die Variante STANDARD“ widersprach der eigenen Variantentabelle (zum Beispiel AR-EIN-WE nur STD und VIP). Korrigiert auf „mindestens eine Variante; STANDARD nur ohne Merkmale“, Test in Schritt 3 angepasst. AR-ZUS-RRF bekommt folgerichtig die Variante FLATRATE statt STANDARD (Anzahl 66 unverändert). 22. `odoo_create_variant` kannte nur `always` und `no_variant`, 5.8 verlangte `dynamic`; Werteliste ergänzt. 23. `ob_source_relation` und `ob_source_bridge`: kein Widerspruch; beide bleiben innerhalb eines Systems beziehungsweise auf Tickets beschränkt. 24. Korrigiert: Die get-store-Migration `0006_derived_master_data.sql` ist nicht „laufende, nicht übergebene Arbeit“, sondern committet (65772c5). Die Datenbank-Prüfregeln sind je Tabelle korrekt; nur die TypeScript-Aufzählung in `src/schema.ts` (Zeilen 387, 488, 587, 623) ist zu weit. 25. Zeilenangabe korrigiert: Schutzregel G5 steht in `docs/openbeatz-identity-resolution-spec.md:207`, nicht 188. Die Prüfregel für `admission` schließt jetzt auch `ERL-EIN-AKK` aus.

**(e) Steuer, Gebühren, Gutscheine, Pfand und Tickets** 26. **Einladungen:** 3 579 von 5 420 invited-Tickets wurden eingecheckt. Die Regel „invited erzeugt keine Mengenbuchung“ hätte fast alle Freiausgaben und damit das Segment „Inhaber Wochenendticket“ unvollständig gemacht. Korrigiert: invited ist Ausgabe mit Wert 0, uninvited ist Rücknahme (5.9, 2.1, 50044, Schritt 8, Frage 17). 27. **payment_required:** 11 von 14 dieser Tickets wurden eingecheckt; neue Behandlung `unpaid_checked_in`. 2.5 Punkt 6 korrigiert: 14 (nicht 6) Tickets mit payment_required, dazu 25 approved und 1 timedout; zusätzlich 5 free-Tickets in bepreisten Produkten. 28. **VIP-Tische:** Beim Einlass werden rund 21 600 Credits Guthaben für VIP-Tische gebucht, bei 22 600 Euro Tischumsatz. Die bisherige Zuordnung „TicketValidation-Gift nach Freiguthaben“ und „VIP-Tisch voll 19 Prozent Umsatz“ hätte Umsatz doppelt erzeugt. Korrigiert: Prüfgrund `bundled_credit`, mögliche Aufteilung über 50042, Guthabenanteil nach AR-DUR-WAK / VIP-TISCH, Frage 10. 29. **Kundengebühr:** Regel „folgt der Hauptleistung“ bei 22 293 von 22 669 Aufträgen mit einem Steuersatz bestätigt. Gemischte Aufträge sind mit 1 072 kein Randfall; Prüfeintrag je Auftrag mit automatischem Aufteilungsvorschlag statt Einzelfallprüfung. 7 Aufträge mit Kundengebühr ohne bepreistes Ticket ergänzt. Die Beträge −8,22 und −11,03 als Summen je Auftrag erklärt. 30. **Geschenkverpackung:** Widerspruch aufgelöst; die Kundenseite folgt UST-HL mit Prüfvermerk statt pauschal 19 Prozent. 31. **Gutscheine:** Der offene Saldo beträgt 2 090,20 Euro (96 aktive Gutscheine), nicht 2 240,20 Euro; die 150,00 Euro der 2 deaktivierten Gutscheine sind kein offener Saldo (2.3, 4.5, Frage 7). 32. **Warenpfand:** GET bucht Pfand mit 0 Prozent. Ohne Ausnahme hätte `vat_mismatch` (immer blockierend) den Abgleich dauerhaft gesperrt. Ergänzt: `accepted_source_rates` an 50056 und Klarstellung, dass Prüfeinträge je Quellschlüssel und nicht je Zeile entstehen. 33. **Unklare GET-Dienstleistungen:** Die Produkte „1“ bis „6“ summieren sich auf 34 730 Credits und blockieren über `unresolved_amount`; in 4.6, 5.5 und Frage 13 vermerkt. 34. **Merchandise mit 0 Prozent** (21 Positionen) als `vat_mismatch` ergänzt. 35. **Datenschutz:** GET-Tickettypen der Managerkonten enthalten Firmen- und teilweise Inhabernamen; sie werden weder übernommen noch in diesem Dokument wiedergegeben und in der Prüfliste nur maskiert gezeigt.
