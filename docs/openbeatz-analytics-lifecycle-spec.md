# Analysedaten und Kunden-Lebensläufe (Stufe 4): verbindliche Spezifikation

| Merkmal                 | Wert                                                                                                                                                                                                                                                        |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Datei                   | `docs/openbeatz-analytics-lifecycle-spec.md`                                                                                                                                                                                                                |
| Status                  | verbindlich zur Umsetzung. Die offenen Fachfragen stehen in Abschnitt 11. Für jede gilt eine Vorgabe, bis entschieden ist.                                                                                                                                  |
| Stichtag der Messungen  | 28.09.2026, Mandant `openbeatz`. Auf `tpstore`, `getstore`, `obstore` und `analysis` liefen nur lesende Abfragen.                                                                                                                                           |
| Geltungsbereich         | openbeatz-store ab Migration 0010, das Paket `packages/openbeatz-projector` (Jobs der Stufe 4) und die Umstellung von Report-Generator und `analytics-core`                                                                                                 |
| Baut auf                | Stufe 1 (Felder der Quell-Stores), Stufe 2 (0007 `event_master`, 0008 `item_catalog`), Stufe 3 (`openbeatz-projector`, 0009 `multi_hop_links`)                                                                                                              |
| Verbindliche Grundlagen | `docs/openbeatz-source-resolution-audit.md` (vor allem Abschnitt 4), `docs/openbeatz-identity-resolution-spec.md`, `docs/openbeatz-customer-segment-event-item-plan.md`, `docs/openbeatz-article-structure-plan.md`, `docs/openbeatz-unified-data-model.md` |
| Personenbezug           | Das Dokument enthält nur Aggregate. Es nennt keine Person, keine Kundennummer, keinen Barcode und keinen Hashwert.                                                                                                                                          |

Das Dokument fasst drei Entwürfe (warehouse, lifecycle, finance) und zwei Gutachten zusammen. Jeder Referenzwert wurde in den lokalen Stores nachgemessen. Wo Entwürfe oder Profile falsche Werte hatten, steht hier der korrigierte Wert. Anhang A listet diese Korrekturen. Der Abschnitt „Korrekturen durch Prüfung“ am Ende listet die Änderungen aus der Prüfung dieser Fassung.

---

## 1. Entscheidungen

### 1.1 Grundlinie

Das Zielmodell setzt sich aus den drei Entwürfen so zusammen:

| Baustein                                                                                                                                                                                   | Herkunft          | Warum                                                                                                                             |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| Finanzgerüst: Flüsse und Bestände getrennt, Betragsarten statt Spalten, Guthabenbrücke auf den Cent, Abgleichsregeln, Status des Finanzabschlusses                                         | Entwurf finance   | Er ist am besten gegen die echten Daten geprüft. Nur dieser Entwurf schließt die Guthabenbrücke.                                  |
| Umsetzungsmechanik: Stufenschicht, Fachregeln als Parameter der Berechnungsversion, Veröffentlichung je Partition mit Zeiger und Prüfsumme, Fence, Datenlage je Edition mit `availability` | Entwurf warehouse | Er ist am besten umsetzbar. Er wartet nicht auf die Belege 50100 bis 50121, für die es noch keinen Zuständigen gibt.              |
| Kundenmodell: Lebenslaufposten mit Rollenanker, Zurechnungsarten, Zeitqualität, Musterlebensläufe, Auskunftsfunktion, Sekundärunterdrückung                                                | Entwurf lifecycle | Er hat das stärkste Lebenslauf- und Datenschutzmodell. Wenn Kunden zusammengeführt oder getrennt werden, ändert sich kein Posten. |

### 1.2 Entscheidungsliste

| Nummer | Entscheidung                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| E-01   | **Eine Rechenstelle.** Kennzahlen entstehen nur im Schema `openbeatz_analytics` des openbeatz-store. Folgende Objekte werden weder befüllt noch erweitert: `ticketpay_analytics`, `get_analytics`, `ticketpay_ledger`, `get_ledger` und der separate analytics-store (`ticketpay-to-analytics`, `analytics-sync-service`). Ob sie entfernt werden, entscheidet eine spätere eigene Migration (Frage F-11).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| E-02   | **Erst Fakten, dann Belege.** Stufe 4 baut typisierte Fakttabellen (50076 bis 50084) aus der Stufenschicht `openbeatz_stage`. Sie wartet nicht auf die Belege 50100 bis 50121 und nicht auf die Buchung (Audit-Aufgaben T-35 und T-36). Die Belege kommen nach Stufe 4 (Migration 0018 und folgende). Ab dann prüft das Tor Q-30, dass Fakt und Beleg übereinstimmen, und die Jobs lesen aus den Belegen. Die Statusmatrix (50103, 50104) und die Zuordnungstabellen gibt es nur einmal. Sie gelten für Fakten und Belege gleichermaßen.                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| E-03   | **Fakten haben keine Kundenspalte.** Der Kunde wird in jedem Lauf über die festgeschriebene Zuordnung 50092 bestimmt. Der Weg ist: Beobachtung, aktives Clustermitglied, nicht zurückgezogener Cluster, `v_openbeatz_customer_resolved`. Zusammenführen, Trennen und Löschen machen deshalb keinen Neubau der Fakten nötig. Die Zuordnung liest die Cluster, nicht `ob_customer_source_link`. Manuelle Verknüpfungen kommen als zweite Quelle hinzu (Abschnitt 4.21). Das gilt auch für die späteren Belege: `openbeatz_ledger.ob_posting_line.customer_row_id` bleibt in Stufe 4 leer und wird in 0018 nur aus 50092 abgeleitet, nie fest geschrieben.                                                                                                                                                                                                                                                                                                                                         |
| E-04   | **Fachregeln sind Parameter der Berechnungsversion 50007**, keine Codeverzweigungen. Das betrifft `sold_ticket_rule`, `claimed_counts_as_sold`, `include_vouchered`, `resale_volume_policy`, `carryover_2020_policy`, `customer_fee_basis`, `admission_category_codes`, `admission_category_paths`, `visit_sources`, `credit_cent_factor`, `gift_credit_policy`, `addon_attribution`, `deposit_memo_policy` und alle Grenzwerte. Ein Wechsel der Version läuft zuerst im Schattenbetrieb über `v_fact_*_by_version`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| E-05   | **Zeit.** Verkauf und Zahlung zählen nach dem Kalendertag in der Zeitzone des Events (`calendar_date`). Der Festivalbetrieb zählt nach dem **Geschäftstag**. Er beginnt um **05:00 Uhr Ortszeit** (`business_date`, Spalte `ob_event.business_day_cutoff`, Vorgabe `05:00`). Dazu kommt der relative Schlüssel `days_before_start`. UTC wird nirgends verwendet. Messgrundlage: Zwischen 04:00 und 05:59 Uhr gab es in OB26 3 Kassenvorgänge `Pos Ok` von 372.572, in OB25 61 von 321.527.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| E-06   | **Flüsse und Bestände sind getrennt.** Tagestabellen enthalten nur Flüsse, die man über Tage addieren darf. Bestände und nicht additive Werte stehen je Stichtag in 50090. Das sind zum Beispiel gültige Eintrittsberechtigungen, offenes Guthaben, verschiedene Chips, Median und Quoten. Für jede Kennzahl ist in 50071 festgelegt, wie weit sie additiv ist.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| E-07   | **Betragsarten statt Spalten.** Jeder Betrag ist eine Zeile mit `amount_type_code` (50070) und einer der Einheiten `EUR_CENT`, `CREDIT_REAL` oder `CREDIT_GIFT`. Credits und Cent werden nie vermischt. Real-Credits werden nur dann in Cent umgerechnet (Faktor 100), wenn die Edition das Tor R-GET-02 bestanden hat. Geschenk-Credits sind nie Umsatz.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| E-08   | **Verkaufsart und „verkauft“ sind getrennt.** `sale_kind_code` (50029) beschreibt, woher ein Ticket kommt. `is_sold` ist die Zählregel nach Audit 4.2 und hängt an der Version. Ein Ticket stammt nur dann aus einem Verkaufsauftrag, wenn der Auftrag `paid` ist und den Status `approved` hat. Ein Produktpreis von 0 macht ein Ticket nur zum Freiticket, wenn auch der Ticketpreis 0 ist.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| E-09   | **GET wird über eine Zuordnungstabelle klassifiziert** (50106). Die Schlüssel sind Transaktionsart, Statusklasse, Positionsart, Systemschlüssel, kanonische Kategorie und Wertvorzeichen. Die Zuordnung deckt jede in den Daten vorkommende Kombination ab. Dazu gehören Geschenkguthaben beim Einlass (`TicketValidation`), Korrekturen (`ApiChange`), Umbuchungen (`MoneyTransfer`), Chiptausch (`TagRestore*`) und die Vorgänge ohne Geldbezug (`Info`, `DeviceReturned`, `Document`). Vorgänge mit Status `Canceled` werden nie summiert.                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| E-10   | **Kundenjobs in zwei Freigabestufen.** (a) Zuordnung 50092, Kunde je Edition 50016 und 50017, Lebenslaufzustände 50094 und Kohorten 50095 dienen dem Zweck `ANALYTICS_AGG`. Sie werden nur als Aggregat ausgegeben und veröffentlichen erst, wenn drei Bedingungen erfüllt sind: Ein vollständiger Identitätslauf über alle Editionen ist veröffentlicht (T-34), Tor Q-20 ist bestanden, und der Datenschutz hat den Zweck `ANALYTICS_AGG` in 50005 freigegeben. (b) Der Kennzahlen-Snapshot 50015, die Muster mit Einzelwerten und die Segmente mit Zweck `MKT_SEGMENT` brauchen zusätzlich eine Berechnungsversion mit Status `approved`. Diesen Status gibt es erst nach der Entscheidung F-P1 zur Rechtsgrundlage des Profilings. Der Finanzabgleich einer Edition ist in keiner der beiden Stufen eine Bedingung, er erscheint nur als Kennzeichen. Bis dahin gibt es nur Kennzahlen je Edition, Auftrag, Ticket und Chip-Session. Diese heißen „Auftragsgruppe“, nie „Kunde“ (Audit 4.8). |
| E-11   | **„Nicht bestimmbar“ ist nie 0.** Jede Kennzahl einer Edition trägt `availability` (`available`, `partial`, `not_determinable`, `not_applicable`) und `data_source_code`. Beides kommt aus der Datenlage je Edition (50069).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| E-12   | **Mindestzellgröße.** Die Version führt `min_cell_size`, Vorgabe 5, wie `min_export_size` im Segmentplan. Für Musterlebensläufe gilt `min_pattern_size`, Vorgabe 10. Ist in einer Zeile oder Spalte genau eine Zelle unterdrückt, wird dort auch die kleinste weitere Zelle unterdrückt (Sekundärunterdrückung). Rand- und Gesamtsummen erscheinen nur, wenn sich keine unterdrückte Zelle daraus zurückrechnen lässt. Die Regel gilt für jede Zählzelle einzeln, auch für Teilzählungen wie Käufer oder Besucher innerhalb einer Kohorte.                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| E-13   | **Löschung.** Datenschutzlöschungen laufen über die vorhandenen Funktionen `openbeatz_identity.erase_observation` und `openbeatz_identity.erase_customer` aus 0006. Die Zuordnung 50092 lässt Beobachtungen mit Status `erased` weg. Kundentabellen werden sofort bereinigt. Dafür gibt es einen Löschpfad `SECURITY DEFINER`, der die Anfüge- und Fence-Trigger nur für diese Funktion umgeht. Lebenslaufposten und Fakten sind an einen Lauf gebunden und hängen an Herkunftsdatensätzen, nicht an Kunden. Sie werden nicht umgeschrieben. Ab dem nächsten Lauf lassen sie sich keinem Kunden mehr zuordnen. So bleiben alle Summentore gültig, und es braucht keine Ersatzposten.                                                                                                                                                                                                                                                                                                            |
| E-14   | **Nummern und Migrationen** folgen Abschnitt 3.2 und Abschnitt 10. Stufe 4 belegt openbeatz-store 0010 bis 0017. `sales_documents` und `posting_guards` aus Audit 5.1 rücken auf 0018 und 0021. Audit 5.1 und die Migrationsliste 5.1 des Segmentplans werden entsprechend korrigiert (Aufgabe T-05). Die Migrationsliste des Segmentplans sah für 0010 bis 0013 andere Inhalte vor. Die Migrationen A bis D des Artikelplans bekommen ihre Nummern in Stufe 2, also vor 0010.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| E-15   | **Der Report-Generator liest nach Stufe 4 nur Sichten** in `openbeatz_analytics`. Er nutzt weder `dblink` noch die Quell-Stores. Die bisherigen Abweichungen dienen als Abnahmetest mit erklärter Differenz (Tor Q-24).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| E-16   | **Die Rolle `chip_user` zählt nur mit primärer Zuordnung.** Die Identitätsauflösung erzeugt heute für jede Tag-Zuordnung eine `chip_user`-Beobachtung und filtert nicht auf `is_primary_identity` (`packages/identity-resolution/src/observations.ts:530-590`). Die Analyseschicht setzt diesen Filter deshalb selbst um: Lebenslaufposten hängen nur an der primären Zuordnung einer Session, nicht primäre Beobachtungen bekommen keinen Anker. Außerdem wird der Filter in der Identitätsauflösung nachgezogen (Aufgabe T-S4-02). Nicht primäre Zuordnungen: OB25 2.202 von 38.615, OB26 10.781 von 50.187.                                                                                                                                                                                                                                                                                                                                                                                  |

---

## 2. Ist-Stand

### 2.1 Bestehende Analyseobjekte und Entscheidung

Heute schreibt kein Programm in die Analysetabellen der Stores. Alle 15 Analysetabellen und die Buchungsbücher sind lokal leer: je 5 in `openbeatz_analytics`, `ticketpay_analytics` und `get_analytics`. Die Sichten liefern 0 Zeilen, nur `v_get_sync_health` liefert 1 Zeile. Migration 0006 ist in der lokalen `obstore` nicht eingespielt. Dort fehlen das Schema `openbeatz_identity` und die Identitätssichten.

| Objekt                                                                                                                                                           | Stelle                            | Befund                                                                                                                                             | Entscheidung                                                                                                                                                         |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ob_item_daily_metric`                                                                                                                                           | `0000:74-91`                      | Körnung ohne Variante, Verkaufsart, Kanal und Kategorie                                                                                            | an Ort und Stelle zu 50085 umbauen                                                                                                                                   |
| `ob_event_daily_metric`                                                                                                                                          | `0000:37-54`                      | ohne Geschäftstag und Quelle                                                                                                                       | an Ort und Stelle zu 50086 umbauen                                                                                                                                   |
| `ob_finance_daily_metric`                                                                                                                                        | `0000:56-72`                      | keine Betragsarten, der Abgleich steht in der Faktzeile                                                                                            | an Ort und Stelle zu 50087 umbauen                                                                                                                                   |
| `ob_finance_reconciliation`                                                                                                                                      | `0000:155-175`                    | kein Anfügeschutz, keine Prüfregel „abgestimmt heißt Differenz 0“                                                                                  | zu 50088 härten (Muster ticketpay-store 0002, analytics-store 0004)                                                                                                  |
| `ob_customer_daily_metric`                                                                                                                                       | `0000:19-35`                      | Tageskörnung je Kunde, bricht bei Zusammenführungen, verstößt gegen Audit 4.8                                                                      | als veraltet kennzeichnen, Schreibrecht entziehen; ersetzt durch 50015 bis 50017                                                                                     |
| `v_openbeatz_customer_overview`                                                                                                                                  | `0001:396-441`                    | löst Zusammenführungen nicht auf                                                                                                                   | als veraltet kennzeichnen; ersetzt durch `v_customer_kpi_latest`                                                                                                     |
| `v_openbeatz_finance_report`                                                                                                                                     | `0001:534-590`                    | **Fehler:** Der Join bindet keinen Zeitraum. Mit mehreren Abstimmungszeiträumen wird die Tagessumme je Zeitraum wiederholt und damit vervielfacht. | durch `v_finance_reconciliation_status` ersetzen                                                                                                                     |
| `v_openbeatz_movement_day`                                                                                                                                       | `0001:592-624`                    | `posting_kind` fehlt, rechnet in UTC                                                                                                               | als veraltet kennzeichnen; die Postensichten 50200 bis 50203 folgen mit 0018                                                                                         |
| `v_openbeatz_event_overview`, `v_openbeatz_item_activity`                                                                                                        | `0001:443-532`                    | ohne Kategorie, Verkaufsart und Datenquelle                                                                                                        | mit gleichem Namen neu fassen, als Weiterleitung auf `v_edition_overview` und `v_sales_item_edition`                                                                 |
| `v_openbeatz_sync_health`, `v_openbeatz_customer_resolved`, `v_openbeatz_customer_identity`, `v_openbeatz_identity_review_queue`, `v_openbeatz_identity_quality` | `0001:626`, `0006:984-1203`       | tragfähig                                                                                                                                          | unverändert weiterverwenden                                                                                                                                          |
| `v_openbeatz_customer_journey`                                                                                                                                   | `0006:1101-1145`                  | nur Käufer; der Join mit `relation_kind='order'` hat keinen Ressourcenfilter; Körnung je GET-Transaktion                                           | nur als Nachweissicht behalten und den Ressourcenfilter `ticketpay:tickets` ergänzen. Kennzahlen stützen sich auf `v_customer_journey_role_neutral`.                 |
| `openbeatz_ledger.ob_posting_group`, `openbeatz_ledger.ob_posting_line`                                                                                          | `0000:225-273`                    | leer, nur anfügbar; `ob_posting_line` hat eine Spalte `customer_row_id`                                                                            | bleiben ab 0018 die Buchungswahrheit; `customer_row_id` nach E-03                                                                                                    |
| `ticketpay_analytics.*`, `get_analytics.*`, Quell-Buchungsbücher                                                                                                 | Quell-Stores                      | doppelte Rechenstelle                                                                                                                              | nicht befüllen; später per Kommentar als veraltet kennzeichnen                                                                                                       |
| analytics-store                                                                                                                                                  | eigene Datenbank                  | zweiter Abrufweg; seine Pseudonyme verwenden ein anderes Geheimnis und lassen sich nicht verknüpfen; `paid` am Ticket; Befund H16                  | nicht erweitern. Übernommen werden nur die Muster: veröffentlichte Zyklen, Frische, Abgleichsablauf, Klartextwächter. Befunde N1 und H16 kurzfristig beheben (T-02). |
| `analytics-core`                                                                                                                                                 | `src/index.ts:77-87`              | `summarizeGetTransactions` summiert alle Vorgänge, ohne Filter auf Status und Positionsart                                                         | Kennzahlenliste auf 50071 umstellen; Modus `combined` mit `synced` gegen die Sichten                                                                                 |
| `customer-journey`                                                                                                                                               | `src/collect.ts`                  | ruft live ab, hält den Bericht im Speicher                                                                                                         | bleibt außerhalb der Analyseschicht; Umstellung nach T-43                                                                                                            |
| Report-Generator                                                                                                                                                 | `scratchpad/report/build_data.py` | eigene Definitionen (Umsatz OB26: 47.899 Tickets und 581.058.210 Cent)                                                                             | auf Sichten umstellen (Tor Q-24)                                                                                                                                     |

### 2.2 Mengengerüst TicketPAY je Edition

| Edition                | Event  | Aufträge    | Tickets     | Gebühren    | Zahlungstransaktionen | Produkte |
| ---------------------- | ------ | ----------- | ----------- | ----------- | --------------------- | -------- |
| OB22                   | 33962  | 16.095      | 30.427      | 52.884      | 0                     | 133      |
| OB23                   | 79556  | 27.490      | 55.561      | 112.893     | 0                     | 191      |
| OB24                   | 94978  | 25.858      | 44.255      | 104.944     | 0                     | 297      |
| OB25                   | 109459 | 26.658      | 43.978      | 113.087     | 0                     | 233      |
| OB25, Referenzevent    | 109885 | 0           | 0           | 1           | 0                     | 64       |
| Testevent              | 108756 | 1           | 2           | 0           | 0                     | 5        |
| OB26                   | 118605 | 29.710      | 53.888      | 126.974     | 16.426                | 206      |
| OB27, Vorverkauf läuft | 125447 | 7.730       | 17.238      | 40.316      | 7.669                 | 340      |
| **Summe**              |        | **133.542** | **245.349** | **551.099** | **24.095**            |          |

- **Auftragsstatus in den Daten (13 Werte):** `aborted`, `approved`, `chargeback_settled`, `created`, `declined`, `free`, `invited`, `payment_required`, `refunded`, `reserved`, `timedout`, `uninvited`, `vouchered`.
- **Ticketstatus in den Daten (15 Werte):** `aborted`, `approved`, `chargeback_settled`, `claimed`, `deactivated`, `free`, `invited`, `payment_required`, `refunded`, `repersonalized`, `reserved`, `sold`, `timedout`, `uninvited`, `vouchered`. Die Werte `created` und `declined` kommen nur als Auftragsstatus vor.
- **Auftragskanäle:** `addon`, `manager`, `personalization_payment`, `resale_payment`, `shop`, `sponsor`.
- Die Matrix 50103 und 50104 deckt alle Werte ab.

### 2.3 Verkaufsart je Edition (Regel aus Abschnitt 4.4, vor dem Neuladen der Stufe 1)

Gezählt werden Tickets. „Verkauft“ folgt der Regel aus Audit 4.2 mit Version `KPI-2026.1`. „Gültig“ heißt Ticketstatus `approved`, `invited`, `free` oder `payment_required`. Eine Stornierung in GET ist hier noch nicht berücksichtigt.

| Verkaufsart                                   | OB22            | OB23            | OB24            | OB25            | OB26            | OB27            |
| --------------------------------------------- | --------------- | --------------- | --------------- | --------------- | --------------- | --------------- |
| `FIRST_SALE` (Tickets / davon verkauft)       | 15.880 / 15.796 | 39.350 / 38.217 | 31.322 / 31.060 | 34.538 / 34.029 | 43.700 / 41.913 | 16.725 / 16.710 |
| `ADDON_SALE`                                  | 0               | 5.728 / 5.686   | 4.201 / 4.194   | 1.946 / 1.915   | 3.075 / 3.020   | 276 / 276       |
| `BACKOFFICE_SALE`                             | 0               | 169 / 169       | 389 / 353       | 184 / 130       | 214 / 162       | 156 / 156       |
| `INVITATION` (davon gültig)                   | 13.909 (12.165) | 7.799 (7.718)   | 6.173 (6.041)   | 5.665 (5.551)   | 5.606 (5.420)   | 15 (11)         |
| `FREE` (davon gültig)                         | 2 (2)           | 59 (55)         | 737 (696)       | 229 (226)       | 48 (42)         | 2 (2)           |
| `RESALE_SUCCESSOR` (davon gültig)             | 0               | 914 (885)       | 578 (558)       | 894 (857)       | 1.020 (990)     | 0               |
| `WITHDRAWN`                                   | 2               | 1               | 247             | 93              | 21              | 1               |
| `VOUCHER_SALE`                                | 0               | 0               | 22              | 20              | 0               | 0               |
| `PENDING_PAYMENT` (`approved`, nicht bezahlt) | 0               | 0               | 0               | 226             | 94              | 5               |
| `CANCELLED_ORDER`                             | 30              | 70              | 36              | 88              | 22              | 1               |
| `NOT_CONCLUDED` (davon gültig, Prüfposten)    | 604 (0)         | 1.471 (9)       | 550 (0)         | 95 (0)          | 88 (14)         | 57 (1)          |
| **Verkaufte Tickets**                         | **15.796**      | **44.072**      | **35.607**      | **36.074**      | **45.095**      | **17.142**      |
| **Ticketumsatz in Cent**                      | **160.569.390** | **359.424.825** | **485.876.170** | **559.420.040** | **579.884.410** | **226.266.000** |
| Gültige Tickets (alle Kategorien)             | 27.993          | 51.757          | 41.848          | 41.379          | **50.823**      | 17.156          |

- Jede Zeile hat eine Verkaufsart.
- `WITHDRAWN` umfasst 360 Tickets aus 67 Aufträgen mit Status `uninvited` und 5 Tickets mit Ticketstatus `uninvited` in anderen Aufträgen, zusammen 365.
- Die Nachfolger aus Umpersonalisierungen (OB26: 1.514) erscheinen heute unter der Herkunft ihres Auftrags. Als `REPERS_SUCCESSOR` lassen sie sich erst mit dem Ticketkanal aus Stufe 1 erkennen.
- **Tickets mit Verkaufsherkunft, Verkaufsstatus und Preis 0:** OB22 30, OB23 945, OB24 166, OB25 273, OB26 1.649 (darunter die Umpersonalisierungsnachfolger), OB27 5. Diese Tickets kann der Regelwechsel auf `no_parent` in Abschnitt 4.4 höchstens betreffen.

### 2.4 Weitere TicketPAY-Kennwerte

| Kennwert                                                                             | OB22               | OB23                                  | OB24                       | OB25                       | OB26                | OB27      |
| ------------------------------------------------------------------------------------ | ------------------ | ------------------------------------- | -------------------------- | -------------------------- | ------------------- | --------- |
| Eintrittstickets verkauft (Namensregel als Abgleich)                                 | 11.155             | 21.773                                | 25.879                     | 30.538                     | 32.225              | 11.840    |
| Umsatz Eintritt in Euro                                                              | 1.416.912          | 2.866.349                             | 4.522.054                  | 5.301.348                  | 4.751.776           | 1.831.090 |
| Durchschnittspreis Eintritt in Euro                                                  | 127,02             | 131,65                                | 174,74 (Camping gebündelt) | 173,60 (Camping gebündelt) | 147,46              | 154,65    |
| Gültige Eintrittsberechtigungen (Namensregel)                                        | 19.986             | 28.802                                | 31.506                     | 34.844                     | 37.100              | 11.857    |
| Check-in-Quote gültiger Eintrittsberechtigungen                                      | 84,0 % (TicketPAY) | 81,5 % (TicketPAY)                    | nicht bestimmbar           | 92,5 % (nur GET)           | 93,8 % (beide)      | –         |
| Weiterverkauf: Aufträge `approved` / Vorgänger / Nachfolger                          | 0                  | 570 / 907 / 914                       | 486 / 573 / 578            | 752 / 878 / 894            | 737 / 1.000 / 1.020 | 0         |
| Umpersonalisierung: Gebührenaufträge `approved` / Vorgänger                          | 0                  | 1.056 / 1.048                         | 719 / 714                  | 1.001 / 995                | 1.521 / 1.495       | 5 / 5     |
| Ticketstorno `deactivated` / `refunded`                                              | 1.812 / 16         | 298 / 85                              | 259 / 42                   | 377 / 141                  | 426 / 34            | 4 / 10    |
| Hauptaufträge (Shop und Backoffice, bezahlt, mit mindestens einem verkauften Ticket) | 8.841              | 14.236                                | 16.773                     | 19.628                     | 21.224              | 7.448     |
| Anteil Hauptaufträge mit 4 oder mehr Tickets                                         | 8,3 %              | 19,9 % (Sammelgruppe „ZUSATZARTIKEL“) | 8,7 %                      | 6,7 %                      | 10,7 %              | 16,1 %    |

Die Werte zu Eintritt, Durchschnittspreis, Namensregel, Check-in-Quote und Anteil mit 4 oder mehr Tickets stammen aus der Namensregel des Report-Generators. Sie sind nur Abgleichswerte, bis die Kategoriezuordnung aus 0008 vorliegt. Bezahlte Shop- und Backoffice-Aufträge ohne verkauftes Ticket gibt es in OB26 192 (21.416 gegen 21.224). Sie zählen nicht als Hauptauftrag.

**Referenzwerte OB26:**

- **Weiterverkauf:** 737 Aufträge, Resale-Volumen 12.770.667 Cent. In OB23 kommen 2 Weiterverkaufsaufträge dazu, die nicht zustande gekommen sind (`aborted`, `timedout`).
- **Umpersonalisierung:** 1.522 Gebührenaufträge. Davon sind 1.521 `approved` mit 1.644.950 Cent, 1 ist `refunded` mit 1.000 Cent.
- **Nachkauf:** 2.358 Aufträge mit Elternauftrag, davon 2.357 mit Tickets. Sie enthalten 3.081 Tickets: 3.075 `ADDON_SALE`, 3 `CANCELLED_ORDER`, 3 `PENDING_PAYMENT`.

**Nachkäufe nach Klasse des Elternauftrags.** Gezählt sind verkaufte Tickets und ihr Umsatz in Cent.

| Elternauftrag                 | OB23              | OB24            | OB25            | OB26            | OB27       |
| ----------------------------- | ----------------- | --------------- | --------------- | --------------- | ---------- |
| Kaufauftrag                   | 4.369             | 3.528           | 1.625           | 2.612           | 272        |
| Einladung oder Freikontingent | 1.212 (4.070.390) | 589 (2.893.100) | 255 (1.984.700) | 352 (3.011.450) | 2 (14.800) |
| Weiterverkauf                 | 102 (247.910)     | 72 (230.600)    | 27 (205.100)    | 52 (478.060)    | 0          |
| `approved` ohne Zahlung       | 0                 | 0               | 8               | 4               | 0          |
| `vouchered`                   | 0                 | 5               | 0               | 0               | 0          |
| `refunded`                    | 3                 | 0               | 0               | 0               | 0          |

**Zahlungen.** Zahlungstransaktionen gibt es erst ab dem 04.12.2025. In OB26 fehlen sie für 7.422 bezahlte Kaufaufträge vor diesem Tag (Shop 7.006, Nachkauf 412, Backoffice 4). Deren Auftragsbetrag beträgt 2.257.572,50 Euro, die Summe der Ticketpreise 2.204.946 Euro. Weiterverkauf und Umpersonalisierung haben nie eine Zahlung.

| Edition | Zahlungen in Cent | Erstattungen in Cent | Zahlung gleich Summe der Ticketpreise                               |
| ------- | ----------------- | -------------------- | ------------------------------------------------------------------- |
| OB26    | 363.489.636       | −981.654             | bei 13.938 von 14.286 bezahlten Shop-Aufträgen mit Zahlung (97,6 %) |
| OB27    | 228.475.366       | −263.152             | bei 6.644 von 7.303 (91,0 %)                                        |

- Der Auftragsbetrag ist kein Umsatzmaß. In OB26 stimmt er nur bei 28 von 21.294 bezahlten Shop-Aufträgen mit der Summe der Ticketpreise überein.
- **Bezahlt, aber nicht zustande gekommen:** OB26 30 Aufträge mit 852.889 Cent, OB27 6 Aufträge mit 165.728 Cent. Bei `timedout`-Aufträgen wurde die Zahlung vollständig erstattet: OB26 22, OB27 6.

**Gebühren (`tp_fee`).**

- Die Vorzeichen sind gemischt. Jede Gebührenart kommt in Paaren aus positiver und negativer Hälfte vor. `status` ist immer leer.
- Damit ist `tp_fee` ein Abrechnungsposten zwischen TicketPAY und Veranstalter, keine Kundengebühr (Befunde W13 und H13).
- **Gebühren ohne Auftrag (9):**
  - je eine `accessibility_fee` über 34,90 Euro in 109459, 109885, 118605 und 125447,
  - OB25: eine `ticket_fee`,
  - OB23: zwei `chargeback_bank_fee` und eine `shipping_fee_eu`,
  - OB24: eine `commission_fee` und eine `refund_fee`.

### 2.5 GET je Projekt (Status `Ok` und `Refunded`, Werte aus Sicht des Chips: Zufluss positiv)

Nachgemessen am 28.09.2026 in `get.get_transaction` und `get.get_transaction_item`. Jeder Wert ist `−item_*_credits_gross`.

| Flussart (Transaktionsart / Positionsart)                                                      | OB25 real     | OB25 Geschenk | OB26 real     | OB26 Geschenk |
| ---------------------------------------------------------------------------------------------- | ------------- | ------------- | ------------- | ------------- |
| Aufladung an der Kasse (`Pos` / `TopupProduct`, netto)                                         | +1.473.095,00 | +31.530,00    | +1.352.833,00 | +49.526,00    |
| Wertaktivierung online (`BusinessCaseTo` / `OnlineDeliveryValueActivation`)                    | +835.895,00   | 0             | +1.387.200,00 | 0             |
| Wertaktivierung mit Ticket (`TicketDeliveryValueActivation` und `TicketOnlineValueActivation`) | +989.200,10   | 0             | +1.260.855,00 | 0             |
| Geschenkguthaben beim Einlass (`TicketValidation`)                                             | +150,00       | +29.750,00    | +600,00       | +43.430,00    |
| Korrektur über die Schnittstelle (`ApiOrder` / `ApiChange`)                                    | 0             | 0             | +109,20       | −509,20       |
| Umbuchung (`BusinessCaseFrom` und `BusinessCaseTo` / `MoneyTransfer`)                          | 0,00          | 0             | −2,99         | 0             |
| Chiptausch (`TagRestore*`)                                                                     | 0             | 0             | 0             | 0             |
| Kassenpositionen (`SellProduct`, alle Arten, netto)                                            | −2.637.506,11 | −37.074,17    | −3.227.675,90 | −64.227,06    |
| Auszahlung (`OnlinePayout`)                                                                    | −575.153,00   | −782,43       | −700.833,54   | −2.333,44     |
| **Offenes Guthaben (Summe über alle Sessions)**                                                | **85.680,99** | **23.423,40** | **73.084,77** | **25.886,30** |

- **Rückgaben von Aufladungen** heben sich auf. `Pos Refunded` und `PosRefund Ok` betragen in OB25 +750 und −750 real (Geschenk +120 und −120), in OB26 +265 und −265.
- **Aufladung real gesamt:** OB25 3.298.190,10, OB26 4.000.888,00.
- **Onlineanteil:** 25,3 % beziehungsweise 34,7 %.
- **Auszahlung im Verhältnis zur Aufladung:** 17,4 % beziehungsweise 17,5 %.
- **Auszahlungszeitraum:** In OB25 lief er vom 29.07.2025 bis zum 29.07.2026. In OB26 laufen die Auszahlungen seit dem 03.08.2026 und dauern am Stichtag noch an (letzte Auszahlung am 28.09.2026). Die OB26-Werte zu Auszahlung und offenem Guthaben gelten deshalb nur zum Stichtag.
- **Wertaktivierungen** laufen online und mit Ticket über die Transaktionsart `BusinessCaseTo`. In OB26 sind das 40.152 Positionen mit 2.648.581,48 Real-Credits, darin 61 Umbuchungen. Klassifiziert wird über die Positionsart, die Transaktionsart dient als Prüfdimension.
- **Vorgänge ohne Geldbezug** (werden nie gebucht):

  | Vorgang                    | OB25    | OB26    |
  | -------------------------- | ------- | ------- |
  | `Info Ok`                  | 113.366 | 75.499  |
  | `DeviceReturned Ok`        | 670     | 678     |
  | `Document Ok`              | 2       | 0       |
  | `AcCheck Ok` ohne Position | 119.189 | 126.080 |

  `AcCheck Ok` ohne Position ist ein Zutrittsereignis.

**Kasse (`Pos` und `PosRefund`, Status `Ok` und `Refunded`, Positionsart `SellProduct`):**

| Betragsart                                                                                                      | OB25 (Credits real + Geschenk)                    | OB26 (Credits real + Geschenk)                         |
| --------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- | ------------------------------------------------------ |
| Verkauf ohne Systemartikel                                                                                      | 2.616.963,79                                      | 3.237.943,59                                           |
| Kassenrabatt (`sys_m_se_discount`)                                                                              | −2.724,40                                         | −11.646,13                                             |
| **Kassenumsatz (Verkauf plus Rabatt)**                                                                          | **2.614.239,39**                                  | **3.226.297,46**                                       |
| davon real / Geschenk                                                                                           | 2.582.266,07 / 31.973,32                          | 3.170.341,12 / 55.956,34                               |
| **Pfand netto** (Systemschlüssel oder Kategorie Pfand, Vorzeichen des Werts)                                    | **54.695,00** (real 50.961,94, Geschenk 3.733,06) | **63.933,00** (real 56.347,43, Geschenk 7.585,57)      |
| Pfand in Stück, nur Systemschlüssel: Ausgabe / Rücknahme / Rücklaufquote                                        | 241.011 / 177.706 / 73,7 %                        | 306.845 / 230.794 / 75,2 %                             |
| Pfand-Merkzeilen ohne Wert (Kategorie Pfand, ohne Systemschlüssel, 0 Credits, 0 Geld): Positionen / Menge netto | 107.009 / 179.412                                 | 139.654 / 232.188                                      |
| **Trinkgeld** (Systemschlüssel oder Kategorie Trinkgeld)                                                        | **5.645,89**                                      | **1.672,50**                                           |
| **Direktzahlung ohne Chip** (`item_currency_value_gross`, Euro)                                                 | **21.222,91**                                     | **213.186,30** (davon laut Profil 200.950 Euro Parken) |
| Rückgabe: `Pos Refunded` gegen `PosRefund Ok` in Credits                                                        | +10.038,02 / −10.038,02                           | +12.080,62 / −12.080,62                                |

- **Pfand in OB25:** Nur über den Systemschlüssel ergäbe sich 54.995,00. Die Differenz von −300,00 stammt aus Positionen der Kategorie Pfand ohne Systemschlüssel:
  - 54 Positionen mit **positiver Menge** und −305 Credits (ein manuell angelegter Rücknahmeartikel),
  - dazu ein Paar aus +5 und −5 sowie eine Kassenrückgabe über +5.

  Verbindlich ist die Vereinigung aus Systemschlüssel und kanonischer Kategorie. Ob eine Position Ausgabe oder Rücknahme ist, entscheidet das **Vorzeichen des Werts**, nicht die Menge.

- **Pfand-Merkzeilen:** Die Positionen ohne Wert in der Kategorie Pfand sind kein Pfandfluss. Sie zählen weder zum Betrag noch zur Stückzahl, weil die Pfand-Stückzahlen sonst um 75 % bis 76 % zu hoch wären. Ihre Bedeutung ist Frage F-19.
- **Trinkgeld in OB25:** Darin stecken 999,49 aus Positionen der Kategorie Trinkgeld ohne Systemschlüssel.
- **Credits und Geld** stehen nie auf derselben Position. Positionen mit Geldwert haben 0 Credits: OB26 8.628, OB25 968.
- **Systemschlüssel:** Systemartikel sind nur die exakten Schlüssel `sys_m_se_pawn`, `sys_m_se_pawn_return`, `sys_tip` und `sys_m_se_discount`. Die 2.685 Positionen mit Schlüsseln `sys_m_api_*` in OB25 (Kategorie Bier, 17.264,29 Credits) sind echte Verkäufe.
- **Status `Canceled`:** In 13.811 Vorgängen weicht der Kopf bei den Real-Credits von der Summe der Positionen ab, in 13.873 bei mindestens einer Wertspalte. Alle haben den Status `Canceled`. Diese Vorgänge werden nie summiert. Abgebrochene Kassenvorgänge (`Pos Canceled`): OB25 28.551, OB26 27.665.

**Weitere GET-Kennwerte:**

| Kennwert                                                                  | OB25                                                              | OB26                         |
| ------------------------------------------------------------------------- | ----------------------------------------------------------------- | ---------------------------- |
| Transaktionen / Positionen / Tickets                                      | 683.532 / 877.557 / 44.097                                        | 723.174 / 1.107.426 / 54.028 |
| Tag-Zuordnungen / primär / nicht primär                                   | 38.615 / 36.413 / 2.202                                           | 50.187 / 39.406 / 10.781     |
| Art und Zeitpunkt der Tag-Zuordnungen                                     | alle `TicketScan` mit Status `Ok`, `source_created_at` immer leer | wie OB25                     |
| Chips mit Transaktion `Ok` oder `Refunded` / mit Kaufumsatz               | 36.779 / 29.614                                                   | 39.693 / 32.916              |
| Ausgabe je Chip: Mittelwert / Median / 90-Prozent-Wert (Euro)             | 88,28 / 64,90 / 186,75                                            | 98,02 / 70,80 / 207,20       |
| Chiptausch                                                                | 360                                                               | 283                          |
| Sessions ohne Ticket (Crew, Akkreditierung) / ohne Zuordnung              | 2.889 / 362                                                       | 2.854 / 284                  |
| Kassenumsatz aus Sessions mit Kaufauftrag (primäre Zuordnung über Brücke) | 84,1 %                                                            | 84,1 %                       |
| Kategoriedrift: gleichnamige Artikel mit Wechsel der Warengruppe          | 54 von 556 (OB25-Wert 203.777 Euro)                               |                              |
| Verkaufspositionen `Pos Ok` ohne Produktstammsatz                         | 279.034 (alle Status `Ok`)                                        | 361.486                      |

**Brücke TicketPAY und GET (`barcode_hmac`):**

- OB25: 43.978 von 43.978 Tickets, OB26: 53.888 von 53.888. Es gibt keine Dubletten.
- Statuskonflikte: OB25 95, OB26 5.
- In GET stammen ohne Brücke: OB25 119 Tickets, OB26 140 Tickets.
- Check-in OB26: TicketPAY und GET stimmen zu 99,9 % überein (3 Tickets nur in TicketPAY, 17 nur in GET).

**Tagesgrenze:** Kassenvorgänge `Pos Ok` je Stunde, Europe/Berlin.

| Stunde | 0      | 1      | 2     | 3   | 4   | 5   | 6   | 7     |
| ------ | ------ | ------ | ----- | --- | --- | --- | --- | ----- |
| OB25   | 17.155 | 10.481 | 3.989 | 331 | 54  | 7   | 54  | 1.075 |
| OB26   | 18.250 | 12.005 | 3.491 | 124 | 3   | 0   | 111 | 1.141 |

### 2.6 Datenlage je Edition (wird als 50069 geführt)

| Signal                        | OB22                                                                | OB23                  | OB24      | OB25                                                         | OB26                | OB27               |
| ----------------------------- | ------------------------------------------------------------------- | --------------------- | --------- | ------------------------------------------------------------ | ------------------- | ------------------ |
| TicketPAY geladen             | ja                                                                  | ja                    | ja        | ja                                                           | ja                  | ja, laufend        |
| GET-Projekt                   | –                                                                   | –                     | –         | 676af5b6                                                     | 110b2730            | –                  |
| Zahlungen beobachtet ab       | –                                                                   | –                     | –         | –                                                            | 04.12.2025          | Start (28.07.2026) |
| Check-in-Quelle               | TicketPAY-Kennzeichen                                               | TicketPAY-Kennzeichen | keine     | GET                                                          | beide               | –                  |
| Check-in-Zeitpunkt            | nein                                                                | nein                  | nein      | GET (Validierung und Zutrittskontrolle, nicht Tag-Zuordnung) | wie OB25            | –                  |
| Übertrag aus 2020             | ja (9.377 Tickets „Tickets 2020“, dazu 4.488 „Unsichtbare Tickets“) | nein                  | nein      | nein                                                         | nein                | nein               |
| Camping im Eintritt gebündelt | nein                                                                | nein                  | ja        | ja                                                           | nein                | offen              |
| Parken                        | TicketPAY                                                           | TicketPAY             | TicketPAY | TicketPAY                                                    | GET direkt          | offen              |
| Credit gleich Euro geprüft    | –                                                                   | –                     | –         | ja                                                           | ja                  | –                  |
| Links zensiert                | ja (Aufträge ab 31.03.2020)                                         | nein                  | nein      | nein                                                         | nein                | nein               |
| Referenzevent                 | –                                                                   | –                     | –         | 109885                                                       | –                   | –                  |
| Finanzabschluss GET           | –                                                                   | –                     | –         | Auszahlungen abgeschlossen                                   | Auszahlungen laufen | –                  |

### 2.7 Personenmerkmale und Kundensicht heute

- `obstore` ist leer: 0 Herkunftsdatensätze, 0 Debitoren, 0 Veranstaltungen.
- Die Quell-Stores enthalten keine Personenmerkmale.
- Geburtsdatum, Geschlecht, Postleitzahl und Einwilligung liest nur die Identitätsauflösung, und zwar live aus den Schnittstellen. Sie speichert davon nichts.
- Die Identitätsauflösung erkennt Inhaber an den Personalisierungsstatus `closed` und `auto_closed` (`packages/identity-resolution/src/config.ts:37`). Audit 4.8 nennt dagegen nur `closed` (Frage F-18).
- **Folge:** Heute lässt sich keine Kennzahl pro Kunde berechnen.

---

## 3. Zielmodell

### 3.1 Schemas und Rollen

| Schema                  | Inhalt                                                                                                                                                   | Schreibrolle                                                                                            | Leserolle        |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- | ---------------- |
| `openbeatz`             | Referenzen und Dimensionen (50025 bis 50029, 50040, 50070, 50091, 50103 bis 50106), Merkmale und Kunde (50005, 50006, 50009, 50010, 50012, 50013, 50014) | `openbeatz_store_writer`, Seeds per Migration                                                           | nur über Sichten |
| `openbeatz_link`        | 50026, 50028, 50047                                                                                                                                      | `openbeatz_store_writer`                                                                                | –                |
| `openbeatz_sync`        | 50008, 50048, 50053, 50097                                                                                                                               | `openbeatz_analytics_job` über Funktionen                                                               | –                |
| `openbeatz_ledger`      | bestehend (`ob_posting_group`, `ob_posting_line`), ab 0018                                                                                               | Belegprojektor ab 0018                                                                                  | –                |
| `openbeatz_stage` (neu) | Stufentabellen je Lauf, ohne Write-Ahead-Log                                                                                                             | nur `openbeatz_analytics_job`                                                                           | keine            |
| `openbeatz_analytics`   | Einrichtung, Fakten, Aggregate, Kunde, Lebenslauf, Segmente, Sichten                                                                                     | `openbeatz_analytics_job` (Fakten, Aggregate), `openbeatz_profile_writer` (Kunde, Lebenslauf, Segmente) | siehe unten      |

**Leserollen in `openbeatz_analytics`:**

- `openbeatz_analytics_reader`: nur Sichten ohne Kundenbezug.
- `openbeatz_report_reader`: Aggregatsichten mit Mindestgröße.
- `openbeatz_marketing_reader`: nur `v_customer_kpi_latest`, `v_segment_member_current` und `v_segment_size`.
- `openbeatz_privacy_officer`: Datenschutzfunktionen.

**Konventionen:**

- Jede Tabelle hat `row_id uuid` als Primärschlüssel, dazu `tenant_key` und `UNIQUE (tenant_key, row_id)`. Fremdschlüssel werden zusammengesetzt über `tenant_key` geführt.
- Zeilensicherheit ist erzwungen (`FORCE ROW LEVEL SECURITY`, Richtlinie `tenant_isolation`). Das gilt auch für die Stufentabellen.
- Aufzählungen und Codes (höchstens 20 Zeichen) werden per `CHECK` geprüft. Dazu kommt `mapping_version`.
- Beträge in Cent sind `bigint`, Credits sind `numeric(14,2)`.
- Sichten haben `security_barrier = true` und `security_invoker = false` und filtern auf `current_setting('app.tenant_key', true)`.
- Leserollen haben keinen Zugriff auf Tabellen.

### 3.2 Nummernvergabe (verbindlich)

- **Frei laut Segmentplan 2.1:** 50025 bis 50029, 50047 bis 50049, 50067 bis 50099, 50103 bis 50109, 50112 bis 50119 und 50122 bis 50199.
- **Belegt und unberührt:**
  - 50000 bis 50004, 50010, 50011, 50020, 50030 bis 50032, 50100 bis 50102, 50110, 50111, 50120, 50121, 50200 bis 50203,
  - Segmentplan: 50005 bis 50009, 50012 bis 50017, 50021 bis 50024, 50033 bis 50038, 50050 bis 50054,
  - Identitätsauflösung: 50018, 50019, 50061 bis 50066,
  - Artikelplan: 50039, 50041 bis 50046, 50055 bis 50060.
- **50040:** Die Nummer steht im Tabellenkatalog des Datenmodells („OB Location“, Verkaufsstelle, GET-Site und -Unit), ist aber noch nicht umgesetzt. Diese Spezifikation setzt sie um. Der Artikelplan verweist mit `default_location_code` (zum Beispiel INFIELD, CAMPGROUND) später auf dieselbe Tabelle. Deshalb enthält `location_kind` die Art `area`.

| Nummer          | Name                                                                            | Tabelle                                               | Migration |
| --------------- | ------------------------------------------------------------------------------- | ----------------------------------------------------- | --------- |
| 50005           | OB Processing Purpose (Verarbeitungszweck)                                      | `openbeatz.ob_processing_purpose`                     | 0014      |
| 50006           | OB Customer Attribute Definition (Merkmaldefinition)                            | `openbeatz.ob_customer_attribute_def`                 | 0014      |
| 50007           | OB KPI Calculation Version (Berechnungsversion)                                 | `openbeatz_analytics.ob_kpi_calc_version`             | 0010      |
| 50008           | OB Calculation Run (Berechnungslauf)                                            | `openbeatz_sync.ob_calc_run`                          | 0010      |
| 50009           | OB Postal Area (Postleitzahlgebiet)                                             | `openbeatz.ob_postal_area`                            | 0014      |
| 50010           | OB Customer (Erweiterung)                                                       | `openbeatz.ob_customer`                               | 0014      |
| 50012           | OB Customer Attribute Entry (Merkmalposten)                                     | `openbeatz.ob_customer_attribute_entry`               | 0014      |
| 50013           | OB Customer Consent Projection (Einwilligung)                                   | `openbeatz.ob_customer_consent_projection`            | 0017      |
| 50014           | OB Privacy Request (Datenschutzvorgang)                                         | `openbeatz.ob_privacy_request`                        | 0017      |
| 50015           | OB Customer KPI Snapshot (Kennzahlen-Snapshot)                                  | `openbeatz_analytics.ob_customer_kpi_snapshot`        | 0015      |
| 50016           | OB Customer Event Statistic (Kunde je Edition)                                  | `openbeatz_analytics.ob_customer_event_stat`          | 0015      |
| 50017           | OB Customer Event Category Statistic                                            | `openbeatz_analytics.ob_customer_event_category_stat` | 0015      |
| 50025           | OB Sales Channel (Verkaufskanal)                                                | `openbeatz.ob_sales_channel`                          | 0011      |
| 50026           | OB Sales Channel Source Map                                                     | `openbeatz_link.ob_sales_channel_source_map`          | 0011      |
| 50027           | OB Payment Method (Zahlart)                                                     | `openbeatz.ob_payment_method`                         | 0011      |
| 50028           | OB Payment Method Source Map                                                    | `openbeatz_link.ob_payment_method_source_map`         | 0011      |
| 50029           | OB Sale Kind (Verkaufsart)                                                      | `openbeatz.ob_sale_kind`                              | 0011      |
| 50040           | OB Location (Verkaufsstelle: Betreiber, Kasse, Bereich)                         | `openbeatz.ob_location`                               | 0011      |
| 50047           | OB Location Source Link                                                         | `openbeatz_link.ob_location_source_link`              | 0011      |
| 50048           | OB Calculation Run Partition (Laufpartition)                                    | `openbeatz_sync.ob_calc_run_partition`                | 0010      |
| 50049           | OB KPI Calc Version RFM Map (Segmentabbildung)                                  | `openbeatz_analytics.ob_kpi_calc_version_rfm_map`     | 0010      |
| 50050 bis 50054 | Segmentkopf, Segmentregelzeile, Zugehörigkeitsposten, Exportposten, Feldkatalog | wie Segmentplan (50053 in `openbeatz_sync`)           | 0016      |
| 50067           | OB Date (Kalendertag)                                                           | `openbeatz_analytics.ob_dim_date`                     | 0010      |
| 50068           | OB Hour (Stunde)                                                                | `openbeatz_analytics.ob_dim_hour`                     | 0010      |
| 50069           | OB Edition Data Coverage (Datenlage je Edition)                                 | `openbeatz_analytics.ob_edition_data_coverage`        | 0010      |
| 50070           | OB Amount Type (Betragsart)                                                     | `openbeatz.ob_amount_type`                            | 0010      |
| 50071           | OB KPI Definition (Kennzahldefinition)                                          | `openbeatz_analytics.ob_kpi_definition`               | 0010      |
| 50072           | OB Quality Check (Prüfregel)                                                    | `openbeatz_analytics.ob_quality_check`                | 0010      |
| 50073           | OB Quality Check Result (Prüfergebnis, nur anfügbar)                            | `openbeatz_analytics.ob_quality_check_result`         | 0010      |
| 50074           | OB Source Control Total (Quellkontrollsumme)                                    | `openbeatz_analytics.ob_source_control_total`         | 0010      |
| 50075           | OB Published Partition (Veröffentlichungszeiger)                                | `openbeatz_analytics.ob_calc_partition_current`       | 0010      |
| 50076           | OB Sales Order Fact (Auftragsfakt)                                              | `openbeatz_analytics.ob_fact_sales_order`             | 0012      |
| 50077           | OB Ticket Line Fact (Ticketfakt)                                                | `openbeatz_analytics.ob_fact_ticket_line`             | 0012      |
| 50078           | OB Fee Line Fact (Gebührenfakt)                                                 | `openbeatz_analytics.ob_fact_fee_line`                | 0012      |
| 50079           | OB Payment Fact (Zahlungsfakt)                                                  | `openbeatz_analytics.ob_fact_payment`                 | 0012      |
| 50080           | OB POS Line Fact (Kassenpositionsfakt)                                          | `openbeatz_analytics.ob_fact_pos_line`                | 0012      |
| 50081           | OB Credit Movement Fact (Guthabenbewegung)                                      | `openbeatz_analytics.ob_fact_credit_movement`         | 0012      |
| 50082           | OB Check-in Event Fact (Zutrittsereignis)                                       | `openbeatz_analytics.ob_fact_checkin_event`           | 0012      |
| 50083           | OB Admission Fact (Zutrittsberechtigung)                                        | `openbeatz_analytics.ob_fact_admission`               | 0012      |
| 50084           | OB Chip Session Fact                                                            | `openbeatz_analytics.ob_fact_chip_session`            | 0012      |
| 50085           | OB Item Daily Metric (umgebaut: Verkauf je Tag)                                 | `openbeatz_analytics.ob_item_daily_metric`            | 0013      |
| 50086           | OB Event Daily Metric (umgebaut: Betrieb je Geschäftstag)                       | `openbeatz_analytics.ob_event_daily_metric`           | 0013      |
| 50087           | OB Finance Daily Metric (umgebaut: Betragsarten)                                | `openbeatz_analytics.ob_finance_daily_metric`         | 0013      |
| 50088           | OB Finance Reconciliation (gehärtet)                                            | `openbeatz_analytics.ob_finance_reconciliation`       | 0013      |
| 50089           | OB POS Hour Metric (Kasse je Stunde)                                            | `openbeatz_analytics.ob_pos_hour_metric`              | 0013      |
| 50090           | OB Edition KPI Value (Editionskennzahl und Bestand)                             | `openbeatz_analytics.ob_edition_kpi_value`            | 0013      |
| 50091           | OB Lifecycle Event Type (Ereignisart)                                           | `openbeatz.ob_lifecycle_event_type`                   | 0015      |
| 50092           | OB Observation Customer Map (Beobachtung zu Kunde)                              | `openbeatz_analytics.ob_observation_customer_map`     | 0015      |
| 50093           | OB Lifecycle Entry (Lebenslaufposten)                                           | `openbeatz_analytics.ob_lifecycle_entry`              | 0015      |
| 50094           | OB Customer Edition Lifecycle (Lebenslaufzustand je Edition)                    | `openbeatz_analytics.ob_customer_edition_lifecycle`   | 0015      |
| 50095           | OB Cohort Edition Statistic (Kohorte)                                           | `openbeatz_analytics.ob_cohort_edition_stat`          | 0015      |
| 50096           | OB Report Publication (Berichtsstand)                                           | `openbeatz_analytics.ob_report_publication`           | 0013      |
| 50097           | OB Privacy Access Log (Datenschutzprotokoll: Auskunft und Löschung)             | `openbeatz_sync.ob_privacy_access_log`                | 0017      |
| 50103           | OB Order Status Source Map (Auftragsstatus-Zuordnung)                           | `openbeatz.ob_order_status_source_map`                | 0011      |
| 50104           | OB Ticket Status Map (Ticketstatus-Zuordnung)                                   | `openbeatz.ob_ticket_status_map`                      | 0011      |
| 50105           | OB Fee Type Map (Gebührenart-Zuordnung)                                         | `openbeatz.ob_fee_type_map`                           | 0011      |
| 50106           | OB GET Item Class Map (GET-Positionsklassen)                                    | `openbeatz.ob_get_item_class_map`                     | 0011      |

- **Reserviert:** 50098 und 50099 (Analyse), 50107 für die Aktionscodeklasse (Audit `ob_promo_code_class`, nach T-Q2), 50108 und 50109.
- **Den Belegen vorbehalten:** 50100 bis 50102, 50110, 50111, 50120, 50121 und 50200 bis 50203 (ab 0018).
- 50097 ersetzt die im Segmentplan (Migrationsliste 5.1) vorgesehene Tabelle `openbeatz_sync.ob_privacy_audit`. Es gibt nur ein Datenschutzprotokoll.
- Segmentplan 2.1 und 5.1 werden mit dieser Tabelle fortgeschrieben.

### 3.3 Einrichtung und Laufsteuerung

**50007 `ob_kpi_calc_version`.** Schlüssel ist `(tenant_key, calc_version_code)`. Übernommen werden alle Felder aus Segmentplan 2.3: Aktualität, Häufigkeit und Wert jeweils mit Basis und festen Grenzwerten, Frühbucher, Gruppe, Altersband, Status und Freigabe. Abweichend vom Segmentplan sind die Grenzwertfelder `recency_thresholds`, `frequency_thresholds` und `monetary_thresholds_cents` Felder mit **genau 4** Schwellen (`CHECK (cardinality(...) = 4)`), denn 5 Stufen brauchen 4 Schnittpunkte. Dazu kommen diese Felder:

| Feld                                 | Typ                                               | Startwert `KPI-2026.1`                                                               | Bedeutung                                                                                               |
| ------------------------------------ | ------------------------------------------------- | ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------- |
| `sold_ticket_rule`                   | Text: `price_gt_0`, `no_parent`                   | `price_gt_0`                                                                         | Audit 4.2. `no_parent` erst nach dem Neuladen der Stufe 1 (T-Q5), als Version `KPI-2026.2`              |
| `claimed_counts_as_sold`             | Wahrheitswert                                     | wahr                                                                                 | Frage F-D5                                                                                              |
| `include_vouchered`                  | Wahrheitswert                                     | falsch                                                                               | erst nach T-Q2 wahr                                                                                     |
| `resale_volume_policy`               | `separate`, `exclude`                             | `separate`                                                                           | Frage F-D6; nie im Ticketumsatz                                                                         |
| `carryover_2020_policy`              | `invitation`, `exchange_sale`, `exclude_from_kpi` | `invitation`                                                                         | Übertrag 2020 in OB22                                                                                   |
| `customer_fee_basis`                 | `ticket_fee`, `ticket_fee_plus_fee_types`         | `ticket_fee`                                                                         | vermeidet Doppelzählung mit `tp_fee` (Befund H13)                                                       |
| `admission_category_codes`           | `text[]`                                          | Knoten `ERL-EIN` ohne `ERL-EIN-AKK` und `ERL-EIN-BER` (Artikelplan 3.5)              | trennt Eintritt und Zusatzartikel                                                                       |
| `admission_category_paths`           | `ltree[]` oder `text[]` von Pfaden                | leer                                                                                 | optionale Pfadregel zusätzlich zu den Codes                                                             |
| `visit_sources`                      | `text[]`                                          | `{tp_flag,get_validation,get_access_check,get_assignment_scan,get_chip_transaction}` | Audit 4.9                                                                                               |
| `addon_attribution`                  | `parent_order`, `own_order`                       | `parent_order`                                                                       | Audit 4.3, Frage F-07                                                                                   |
| `credit_cent_factor`                 | integer                                           | 100                                                                                  | gilt nur bei bestandenem R-GET-02                                                                       |
| `gift_credit_policy`                 | `separate`                                        | `separate`                                                                           | Geschenk-Credits nie Umsatz                                                                             |
| `deposit_memo_policy`                | `exclude`, `count_quantity`                       | `exclude`                                                                            | Pfand-Merkzeilen ohne Wert (Frage F-19)                                                                 |
| `active_definition`                  | `buyer_or_participant`, `buyer_only`              | `buyer_or_participant`                                                               | Aktivität für Lebenslauf und für Aktualität, Häufigkeit und Wert                                        |
| `early_bird_max_price_tier_relative` | numeric                                           | 0,5                                                                                  | ersetzt `early_bird_max_price_tier` des Segmentplans, weil die Zahl der Preisstufen je Edition wechselt |
| `min_cell_size`, `min_pattern_size`  | integer                                           | 5, 10                                                                                | Entscheidung E-12                                                                                       |
| `clv_horizon_editions`               | integer                                           | 3                                                                                    | Prognose Kundenwert                                                                                     |
| `status`                             | `draft`, `approved`, `retired`                    | `draft`                                                                              | Kunden-Snapshots nur mit `approved`                                                                     |
| `is_default`                         | Wahrheitswert                                     | –                                                                                    | höchstens eine je Mandant (teilweiser eindeutiger Index)                                                |

- Sobald eine Version den Status `approved` hat, sperrt ein Trigger jede Änderung. Änderungen gehen dann nur über eine neue Version.
- **50049 `ob_kpi_calc_version_rfm_map`:** Spalten `calc_version_code`, `line_no`, `rfm_pattern` (regulärer Ausdruck über den dreistelligen Code) und `segment_code`. Schlüssel ist `(tenant_key, calc_version_code, line_no)`. Die erste passende Zeile gewinnt.

**50008 `ob_calc_run`.** Die Felder aus Segmentplan 2.3 werden übernommen und ergänzt:

| Feld          | Inhalt                                                                                                                                                                                                                                                                                                                                                                                                           |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `job_code`    | `analytics_prepare`, `stage_extract`, `dim_refresh`, `fact_ticketpay`, `fact_get`, `fact_admission`, `agg_build`, `reconciliation`, `quality_gate`, `publish`, `customer_map`, `lifecycle_project`, `customer_event_stats`, `customer_lifecycle`, `cohort_stats`, `customer_kpi`, `publish_customer`, `segment_eval`, `segment_export`, `report_publish`, `privacy_execute`, `retention_purge`, `purge_calc_run` |
| `fence_scope` | Text, zum Beispiel `analytics:facts` oder `analytics:customer`                                                                                                                                                                                                                                                                                                                                                   |
| `fence`       | Wert aus einer Sequenz je Bereich                                                                                                                                                                                                                                                                                                                                                                                |
| Eingänge      | `input_source_runs` (`text[]`, veröffentlichte Synchronisationsläufe der Quell-Stores), `input_import_run_row_ids` (`uuid[]`, Projektorläufe), `input_calc_run_row_ids` (`uuid[]`), `identity_generation` (integer, Clustergeneration)                                                                                                                                                                           |
| Weitere       | `as_of`, `calc_version_code`, `input_fingerprint char(64)`, `job_version`, `error_code` (ohne personenbezogene Inhalte)                                                                                                                                                                                                                                                                                          |
| `status`      | `running`, `gates_failed`, `published`, `unchanged`, `failed`, `superseded`                                                                                                                                                                                                                                                                                                                                      |

Eindeutig ist `(tenant_key, fence_scope, fence)`.

**50048 `ob_calc_run_partition`.** Eine Zeile je Lauf, Objektnummer und Edition. Spalten:

- `source_watermark` (größtes `observed_at` der Quelle je Event oder Projekt), `source_row_count`, `row_count`,
- `content_hash` (MD5 über die sortierten Zeilenprüfsummen),
- `gate_status` (`pending`, `passed`, `failed`) und `outcome` (`built`, `unchanged`, `skipped`).

Schlüssel ist `(tenant_key, calc_run_row_id, object_no, edition_event_row_id)`.

**50075 `ob_calc_partition_current`.** Die Tabelle bildet `(tenant_key, object_no, calc_version_code, edition_event_row_id)` auf `calc_run_row_id` und `published_at` ab. Geschrieben wird sie nur über `openbeatz_analytics.publish_calc_run(run uuid, fence bigint)` (`SECURITY DEFINER`).

**50071 `ob_kpi_definition`.** Schlüssel ist `(tenant_key, kpi_code, calc_version_code)`. Spalten:

- `caption`, `grain` (`edition`, `edition_day`, `customer`, `customer_edition`, `cohort`), `unit`,
- `additive` (`full`, `over_dimensions_only`, `none`), `source_view`, `definition_reference` (zum Beispiel „Audit 4.2“),
- `requires` (`text[]`, zum Beispiel `{T-34}`), `purpose_code`, `coverage_signal` (Spalte in 50069), `status`.

**50072 `ob_quality_check` und 50073 `ob_quality_check_result`.**

- 50072 hat die Spalten:
  - `check_code`, `check_class` (`reconciliation`, `quality_gate`, `privacy_gate`), `scope` (`edition`, `all`), `severity` (`blocking`, `warning`),
  - `tolerance_abs`, `tolerance_pct`, `expected_reference` (Text mit Quelle),
  - `check_function` (Name einer Funktion im Schema, kein freies SQL), `applies_to_job`, `status`.
- 50073 ist nur anfügbar. Es gibt eine Zeile je Lauf, Regel, Edition und Dimensionsschlüssel. Spalten: `left_value`, `right_value`, `difference`, `unit`, `result` (`pass`, `warn`, `fail`, `not_measurable`), `reason_code` und typisierte Zählerspalten.

**50074 `ob_source_control_total`.** Eine Zeile je Importlauf, Quellsystem, Ressource, Quell-Event und Maß. `measure_code` ist `row_count`, `sum_amount_cents`, `sum_real_credits`, `sum_gift_credits` oder `sum_money`, dazu kommt `value`. Der Projektor schreibt die Werte beim Import aus dem Quell-Store. Die Tore vergleichen gegen diese Werte desselben Laufs, nicht gegen feste Zahlen (Abschnitt 8.1).

**Erweiterung `ob_event`** (falls 0007 die Spalten nicht anlegt):

| Spalte                 | Typ und Vorgabe                                     |
| ---------------------- | --------------------------------------------------- |
| `timezone`             | Vorgabe `Europe/Berlin`                             |
| `business_day_cutoff`  | `interval`, Vorgabe `05:00`                         |
| `finance_close_status` | `open`, `festival_done`, `payout_running`, `closed` |
| `finance_closed_at`    | Zeitpunkt des Abschlusses                           |

### 3.4 Dimensionen und Zuordnungen

| Nummer                               | Spalten                                                                                                                                                                                                                                                                                                                                           | Schlüssel                                                                                         | Startwerte                                                                                                                                                                                                                                   |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 50025 `ob_sales_channel`             | `channel_code`, `caption`, `channel_group` (`online_shop`, `backoffice`, `addon`, `secondary_market`, `service_fee`, `box_office`, `pos`, `online_topup`), `is_main_order_channel`                                                                                                                                                                | `(tenant_key, channel_code)`                                                                      | `SHOP`, `BACKOFFICE`, `ADDON`, `RESALE`, `REPERS`, `SPONSOR`, `BOXOFFICE`, `GET-POS`, `GET-ONLINE`, `GET-TICKET`                                                                                                                             |
| 50026 `ob_sales_channel_source_map`  | `source_system`, `source_field` (`order.channel`, `ticket.channel`, `get.transaction_type`), `source_value`, `channel_code`, `valid_from`, `valid_to`, `evidence_reference`                                                                                                                                                                       | `(tenant_key, source_system, source_field, source_value, valid_from)`                             | `shop`→`SHOP`, `manager`→`BACKOFFICE`, `addon`→`ADDON`, `resale_payment`→`RESALE`, `personalization_payment`→`REPERS`, `sponsor`→`SPONSOR`. `BOXOFFICE` kommt aus dem Verkaufspreis 50041 (Preisart Tageskasse), nicht aus dem Kanal.        |
| 50027 `ob_payment_method`            | `payment_method_code`, `caption`, `method_group` (`card`, `bnpl`, `instant`, `direct_debit`, `prepayment`, `cash`, `voucher`, `none`, `unknown`)                                                                                                                                                                                                  | `(tenant_key, payment_method_code)`                                                               | `CARD`, `KLARNA-LATER`, `KLARNA-NOW`, `KLARNA-INST`, `SEPA`, `PREPAY`, `CASH`, `VOUCHER`, `NONE`, `UNKNOWN`                                                                                                                                  |
| 50028 `ob_payment_method_source_map` | wie 50026. `source_field` ist `order.payment_method_code`, `transaction.payment_method_code`, `transaction.payment_method_label` oder `get.payment_*`.                                                                                                                                                                                            | wie 50026                                                                                         | Werte nach dem Neuladen (T-Q5) aus der gemessenen Verteilung anlegen. Die Hypothesen aus Audit-Anhang A erst nach Prüfung übernehmen.                                                                                                        |
| 50029 `ob_sale_kind`                 | `sale_kind_code`, `caption`, `issue_type_code` (Verweis 50046), `sold_candidate`, `valid_candidate`, `revenue_relevant`, `sort_order`                                                                                                                                                                                                             | `(tenant_key, sale_kind_code)`                                                                    | `FIRST_SALE`, `ADDON_SALE`, `BACKOFFICE_SALE`, `VOUCHER_SALE`, `PENDING_PAYMENT`, `INVITATION`, `FREE`, `RESALE_SUCCESSOR`, `REPERS_SUCCESSOR`, `OTHER_SUCCESSOR`, `WITHDRAWN`, `CANCELLED_ORDER`, `NOT_CONCLUDED`, `GET_OWN_TICKET`, `TEST` |
| 50040 `ob_location`                  | `location_code`, `location_kind` (`operator`, `site`, `area`), `parent_location_row_id`, `display_label`, `has_legal_form`, `project_scope`                                                                                                                                                                                                       | `(tenant_key, location_code)`                                                                     | aus GET-Units und -Sites. `display_label` ist nur bei Betreibern mit Rechtsform ein Klarname, sonst `Betreiber B-0007` oder der Kassencode. `site_name` und `unit_name` aus `get_transaction` werden nie übernommen (T-01).                  |
| 50047 `ob_location_source_link`      | `location_row_id`, `source_record_row_id` (`get:units`, `get:sites`, `get:companies`), `link_method`, `evidence_reference`                                                                                                                                                                                                                        | `(tenant_key, source_record_row_id)`                                                              | Betreibernamen schwanken in der Schreibweise. Über Projekte hinweg nur manuell und mit Nachweis zusammenführen.                                                                                                                              |
| 50067 `ob_dim_date`                  | `calendar_date`, `iso_year`, `iso_week`, `weekday_no`, `weekday_caption`, `month_no`, `quarter_no`, `is_weekend`, `is_public_holiday_by`                                                                                                                                                                                                          | `(tenant_key, calendar_date)`                                                                     | 01.01.2019 bis 31.12.2031 per `generate_series`                                                                                                                                                                                              |
| 50068 `ob_dim_hour`                  | `hour_no`, `daypart_code` (`NIGHT` 0 bis 4, `MORNING` 5 bis 10, `MIDDAY` 11 bis 14, `AFTERNOON` 15 bis 17, `EVENING` 18 bis 21, `LATE` 22 und 23), `business_hour_order` (5 Uhr = 1 bis 4 Uhr = 24)                                                                                                                                               | `(tenant_key, hour_no)`                                                                           | 24 Zeilen                                                                                                                                                                                                                                    |
| 50069 `ob_edition_data_coverage`     | siehe unten                                                                                                                                                                                                                                                                                                                                       | `(tenant_key, calc_run_row_id, edition_event_row_id)`                                             | Messwerte schreibt der Job `analytics_prepare` in jedem Lauf, Stammsignale kommen per Seed                                                                                                                                                   |
| 50070 `ob_amount_type`               | `amount_type_code`, `source_system`, `unit` (`EUR_CENT`, `CREDIT_REAL`, `CREDIT_GIFT`), `revenue_relevance` (`revenue`, `revenue_reduction`, `revenue_ancillary`, `liability`, `passthrough`, `deposit`, `tip`, `memo`, `expense`), `sign_rule`, `category_code` (50033), `future_posting_kind`                                                   | `(tenant_key, amount_type_code)`                                                                  | Liste in 4.14 und 4.15                                                                                                                                                                                                                       |
| 50103 `ob_order_status_source_map`   | `source_status`, `order_class` (`sale`, `voucher_sale`, `pending_payment`, `free_quota`, `withdrawn`, `not_concluded`, `cancelled`), `has_document`, `revenue_relevant`, `creates_cancellation`, `variance_if_paid`, `review_required`                                                                                                            | `(tenant_key, source_status)`                                                                     | Audit 4.1, siehe 4.3; alle 13 Auftragsstatus                                                                                                                                                                                                 |
| 50104 `ob_ticket_status_map`         | `source_status`, `sold_status` (`approved`, `sold`, `repersonalized`; `claimed` über die Version), `valid_status` (`approved`, `invited`, `free`, `payment_required`), `cancel_kind` (`deactivated`, `refunded`), `transfer_out_kind` (`resale` bei `sold`, `repersonalization` bei `repersonalized`), `is_invitation`, `is_free`, `is_withdrawn` | `(tenant_key, source_status)`                                                                     | alle 15 Ticketstatus aus 2.2                                                                                                                                                                                                                 |
| 50105 `ob_fee_type_map`              | `fee_type`, `sign`, `event_scope`, `direction` (`customer_fee`, `provider_commission`, `payment_processing`, `service_passthrough`, `review`), `amount_type_code`, `category_code` (`GEB-KUN-*` oder `GEB-ANB-*`), `sign_factor`, `approval_status` (`provisional`, `approved`)                                                                   | `(tenant_key, fee_type, sign, event_scope)`                                                       | alle Arten mit Status `provisional`, bis H13 und F-D7 entschieden sind                                                                                                                                                                       |
| 50106 `ob_get_item_class_map`        | `transaction_type`, `status_class` (`ok`, `refunded`, `canceled`), `item_type` (auch `none` für Vorgänge ohne Position), `system_key`, `category_class`, `value_sign` (`positive`, `negative`, `zero`, `any`), `fact_target` (`pos_line`, `credit_movement`, `checkin`, `none`), `line_kind`, `amount_type_code`, `movement_kind`                 | `(tenant_key, transaction_type, status_class, item_type, system_key, category_class, value_sign)` | Tabelle in 4.13                                                                                                                                                                                                                              |

**Spalten von 50069 `ob_edition_data_coverage`.** Stammsignale kommen per Seed mit Nachweis, Messwerte aus dem Lauf.

| Gruppe              | Spalten                                                                                                              |
| ------------------- | -------------------------------------------------------------------------------------------------------------------- |
| Einordnung          | `edition_seq`, `event_kind`                                                                                          |
| Quellen und Zahlung | `ticketpay_loaded`, `get_project_row_id`, `payments_observed_from`, `payment_coverage_pct`                           |
| Felder aus Stufe 1  | `has_ticket_lineage`, `has_ticket_fee`, `has_original_price`, `has_payment_method_code`                              |
| Check-in            | `checkin_source` (`tp_flag`, `get`, `both`, `none`), `checkin_timestamp_source` (`none`, `get`)                      |
| GET-Signale         | `has_get_cashless`, `credit_normalization_verified`, `payout_open`                                                   |
| Strukturbrüche      | `carryover_2020_ticket_count`, `camping_bundled_in_admission`, `parking_channel`                                     |
| Zeitraum            | `presale_start_date`, `real_presale_start_date`, `left_censored`, `edition_closed`                                   |
| Beziehungen         | `reference_event_row_ids`, `identity_run_row_id`                                                                     |
| Abdeckungen         | `holder_observation_share_pct`, `personalized_status_share_pct`, `bridge_share_pct`, `cashless_attributed_share_pct` |

### 3.5 Stufenschicht `openbeatz_stage` (Migration 0012)

- **Tabellen:** `UNLOGGED`, Schlüssel `(tenant_key, calc_run_row_id, source_row_id)`. Zugriff hat nur `openbeatz_analytics_job`. Zeilensicherheit ist erzwungen. Nach der Veröffentlichung werden die Tabellen mit `TRUNCATE` geleert. Nach einem Absturz sind sie leer, der Lauf beginnt dann neu.
- **Spalten:** Die Namen entsprechen 1:1 den Quell-Stores. Übernommen werden nur pseudonymisierte oder fachliche Spalten, kein Klartext mit Personenbezug. Ausgeschlossen sind insbesondere `get_transaction.site_name`, `get_transaction.unit_name`, `get_transaction_item.name`, `product_ean`, `tp_shop_order.bill_number` und alle Namens- und Adressfelder. Tor Q-12 prüft auch die Stufentabellen.
- **Schlüsselauflösung:** Der Extraktionsschritt nutzt dieselbe Nachschlagefunktion wie der Projektor der Stufe 3. Die Zuordnung ist: Quellzeile (`source_system`, `source_resource`, `source_row_id`) → `ob_source_record.row_id` und `ob_source_observation.row_id`.
- **Folge:** Barcode- und Session-Hashwerte werden schon in der Stufe durch Herkunftsdatensätze ersetzt. Fakten tragen keinen Hashwert.

| Stufentabelle                      | Quelle                     | Spalten (Stufe-1-Spalten kursiv)                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ---------------------------------- | -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `stg_tp_order`                     | `ticketpay.tp_shop_order`  | `row_id`, `source_record_row_id`, `event_row_id`, `parent_order_row_id`, `status`, `paid`, `channel`, `amount_cents`, `source_created_at`, `source_updated_at`, _`payment_method_code`_, _`has_used_code` (Wahrheitswert statt Hashwert)_, _`campaign_row_id`_, _`language_code`_                                                                                                                                                                       |
| `stg_tp_ticket`                    | `tp_ticket`                | `row_id`, `source_record_row_id`, `order_row_id`, `product_row_id`, `event_row_id`, `status`, `checked_in`, `valid_from`, `valid_until`, `ticket_type`, `price_cents`, `source_created_at`, `source_updated_at`, `bridge_get_ticket_record_row_id` (über Brücke 50003), _`parent_ticket_source_id`_, _`parent_ticket_row_id`_, _`channel`_, _`personalize`_, _`personalize_status`_, _`original_price_cents`_, _`ticket_fee_cents`_, _`vat_percentage`_ |
| `stg_tp_product`                   | `tp_product`               | `row_id`, `source_record_row_id`, `event_row_id`, `amount_cents`, Kennung der Artikelgruppe, `item_row_id` (0008)                                                                                                                                                                                                                                                                                                                                       |
| `stg_tp_fee`, `stg_tp_transaction` | `tp_fee`, `tp_transaction` | `fee_type`, `amount_cents`, _`percentage`_; `transaction_type`, `amount_cents`, `country`, `payment_handle_type`, _`payment_method_code`_                                                                                                                                                                                                                                                                                                               |
| `stg_get_ticket`                   | `get.get_ticket`           | `source_record_row_id`, `cancelled`, Herkunftsklasse, _`ticket_type_alias`_, _`real_credits`_, _`gift_credits`_                                                                                                                                                                                                                                                                                                                                         |
| `stg_get_tag_assignment`           | `get_tag_assignment`       | `source_record_row_id`, `ticket_record_row_id`, `session_record_row_id` (ersetzt `tag_session_hmac`), `is_primary_identity`, `status`, `assignment_type`                                                                                                                                                                                                                                                                                                |
| `stg_get_transaction`              | `get_transaction`          | `source_record_row_id`, `project_row_id`, `transaction_type`, `status`, `transaction_at`, `site_row_id`, `unit_row_id`, `session_record_row_id`, Kopfwerte (real, Geschenk, Geld), _`payment_*`_                                                                                                                                                                                                                                                        |
| `stg_get_transaction_item`         | `get_transaction_item`     | `source_record_row_id`, `transaction_row_id`, `item_type`, `product_row_id`, `product_variant_row_id`, `product_key` (nur für Systemschlüssel ausgewertet), `accounting_category_row_id`, `item_count`, `item_real_credits_gross`, `item_gift_credits_gross`, `item_currency_value_gross`, `tax_rate`, _`ticket_record_row_id` (aus `ticket_barcode_hmac`)_                                                                                             |

**Voraussetzung an Stufe 3 (Aufgabe T-30).** Der Projektor legt Herkunftsdatensätze (50001) auch für diese Ressourcen an:

- `get:transaction_items` (1,98 Millionen),
- `get:tag_assignments`,
- die abgeleitete Ressource `get:tag_sessions`.

Fehlen sie, blockiert Tor Q-01. Eine Ausweichlösung mit dem Schlüssel aus der Quellzeile ist nur per Entscheid zulässig (Frage F-12).

### 3.6 Fakttabellen (Migration 0012)

**Gemeinsame Spalten aller Fakten:**

| Gruppe           | Spalten                                                                                                                                    |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Kopf             | `row_id`, `tenant_key`                                                                                                                     |
| Lauf und Version | `calc_run_row_id` (Fremdschlüssel 50008), `calc_version_code` (Fremdschlüssel 50007)                                                       |
| Edition          | `edition_event_row_id` (Fremdschlüssel `ob_event`, Pflicht)                                                                                |
| Herkunft         | `source_record_row_id` (Fremdschlüssel 50001), `source_observation_row_id` (Revisionsnachweis)                                             |
| Ausschluss       | `is_excluded`, `exclusion_reason` (`test_event`, `test_item`, `reference_event_only`, `accreditation`, `crew_no_ticket`, `carryover_2020`) |
| Zeitqualität     | `occurred_at_quality` (`exact`, `derived_from_successor`, `last_update_proxy`, `edition_only`)                                             |
| Prüfsumme        | `row_hash` (MD5 der Fachspalten), `mapping_version`                                                                                        |

- **Schlüssel:** `UNIQUE (tenant_key, calc_run_row_id, source_record_row_id [, leg_no])`. Indizes liegen auf `(tenant_key, calc_run_row_id, edition_event_row_id)` und auf den Fachschlüsseln.
- **Schreibschutz:** Ein Anweisungstrigger (`AFTER INSERT … REFERENCING NEW TABLE`) prüft je Einfügung einmal zwei Dinge: Der Lauf hat den Status `running`, und seine Fence ist die höchste im Bereich.
- **Ändern** ist verboten. **Löschen** geht nur über `openbeatz_analytics.purge_calc_run(run uuid)`: für abgelöste, fehlgeschlagene und an den Toren gescheiterte Läufe vollständig, für einen veröffentlichten Lauf nur für Fakten, auf die kein Zeiger in 50068 (Lauf, Version, Objekt, Edition) mehr zeigt (verwaiste Fakten ersetzter Partitionen). Fakten mit Zeiger bleiben immer.

| Nummer                          | Körnung                                                             | Wichtige Spalten                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| ------------------------------- | ------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 50076 `ob_fact_sales_order`     | ein TicketPAY-Auftrag                                               | siehe unten                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| 50077 `ob_fact_ticket_line`     | ein TicketPAY-Ticket                                                | siehe unten                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| 50078 `ob_fact_fee_line`        | eine TicketPAY-Gebühr                                               | `order_record_row_id` (darf fehlen), `fee_type`, `fee_item_row_id`, `direction`, `category_code`, `source_amount_cents` (Vorzeichen wie in der Quelle), `openbeatz_amount_cents` (nur bei `approval_status='approved'` in 50105, sonst leer), `direction_status`, `is_percentage`, `calendar_date`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| 50079 `ob_fact_payment`         | eine Geldbewegung                                                   | `source_system`, `payment_kind` (`payment`, `refund`, `derived_payment`, `get_topup_money`, `get_direct_payment`, `get_payout`), `payment_method_code`, `country_code` (nur das TicketPAY-Zahlungsland), `amount_cents` (Vorzeichen aus Sicht von OpenBeatz), `order_record_row_id` oder `transaction_record_row_id`, `calendar_date`, `business_date`                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| 50080 `ob_fact_pos_line`        | eine GET-Position mit Warenbezug (`fact_target='pos_line'`)         | `transaction_record_row_id`, `chip_session_record_row_id` (darf fehlen), `location_operator_row_id`, `location_site_row_id`, `transaction_type`, `line_kind` (`sale`, `return`, `memo`), `amount_type_code` (`POS_SALE`, `POS_RETURN`, `POS_DISCOUNT`, `DEPOSIT_ISSUED`, `DEPOSIT_RETURNED`, `DEPOSIT_MEMO`, `TIP`, `TECHNICAL`), `item_row_id`, `item_variant_row_id`, `item_category_row_id` (Pflicht), `category_resolution` (`item`, `source_category`, `unresolved`), `source_accounting_category_row_id`, `revenue_class`, `is_revenue`, `quantity`, `credits_real`, `credits_gift` (Belastung positiv, Rückgabe negativ), `real_amount_cents` (nur bei geprüfter Normalisierung), `direct_money_cents`, `transaction_at`, `calendar_date`, `business_date`, `business_hour_no`, `festival_day_no` |
| 50081 `ob_fact_credit_movement` | eine GET-Position ohne Warenbezug (`fact_target='credit_movement'`) | `movement_kind` (`topup_pos`, `preload_online`, `preload_ticket`, `gift_at_entry`, `api_correction`, `money_transfer`, `restore_out`, `restore_in`, `payout_online`), `real_credit_delta`, `gift_credit_delta` (Sicht des Chips, Zufluss positiv), `money_cents`, `payment_method_code`, `chip_session_record_row_id`, `business_date`                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| 50082 `ob_fact_checkin_event`   | ein Zutrittsereignis                                                | `checkin_kind` (`tp_flag`, `get_validation`, `get_access_check`, `get_assignment_scan`), `admission_record_row_id` (TicketPAY- oder GET-Ticket), `is_admission_category`, `chip_session_record_row_id`, `checkin_at` (fehlt bei `tp_flag` und `get_assignment_scan`, weil die Tag-Zuordnung keinen Zeitpunkt hat), `business_date`, `festival_day_no`                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| 50083 `ob_fact_admission`       | eine Zutrittsberechtigung, akkumulierender Snapshot                 | siehe unten                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| 50084 `ob_fact_chip_session`    | eine GET-Tag-Session je Projekt                                     | siehe unten                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |

**Spalten von 50076 `ob_fact_sales_order`:**

| Gruppe              | Spalten                                                                                                                                                                                                  |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Bezug               | `order_record_row_id`, `attributed_order_record_row_id` (bei einem Nachkauf der Elternauftrag, sonst der Auftrag selbst), `parent_order_class`                                                           |
| Einordnung          | `order_class` (50103), `channel_code` (50026), `sale_kind_code` (Kopf), `is_main_order` (Shop oder Backoffice, `order_class='sale'`, mindestens ein verkauftes Ticket), `is_guest_list`                  |
| Abweichung          | `is_variance` (bezahlt, aber nicht zustande gekommen)                                                                                                                                                    |
| Beträge und Summen  | `order_amount_cents` (nur als Nachweis, kein Umsatzmaß), `resale_volume_cents`, `repersonalization_fee_cents`, `sold_ticket_count`, `sold_admission_count`, `ticket_revenue_cents`, `customer_fee_cents` |
| Zahlung und Werbung | `payment_method_code`, `has_payment_transaction`, `has_promo_code` (Wahrheitswert), `campaign_row_id`, `language_code`                                                                                   |
| Zeit                | `order_created_at`, `calendar_date`, `days_before_start`, `days_after_presale_start`                                                                                                                     |

**Spalten von 50077 `ob_fact_ticket_line`:**

| Gruppe          | Spalten                                                                                                                                                                                                                                                                              |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Bezug           | `ticket_record_row_id`, `order_record_row_id`, `attributed_order_record_row_id`, `parent_ticket_record_row_id` (Stufe 1), `get_ticket_record_row_id`                                                                                                                                 |
| Artikel         | `item_row_id`, `item_variant_row_id`, `item_category_row_id`, `is_admission`, `issue_type_code`, `price_phase_row_id`, `price_tier_no`, `price_tier_denominator`, `price_tier_relative`                                                                                              |
| Klassifikation  | `channel_code`, `ticket_channel_code`, `payment_method_code`, `sale_kind_code`, `order_status`, `ticket_status` (Quellwerte als Nachweis)                                                                                                                                            |
| Kennzeichen     | `is_sold`, `was_sold_origin`, `is_valid_ticket`, `is_valid_admission`, `is_invitation`, `is_free`, `is_withdrawn`, `ticket_cancel_kind`, `order_cancelled`, `transfer_out_kind`, `transfer_in_kind`, `is_carryover_2020`, `holder_role_eligible`, `status_conflict_get`              |
| Beträge in Cent | `ticket_revenue_cents` (nur bei `is_sold`), `origin_revenue_cents` (Preis bei `was_sold_origin`, auch wenn das Ticket heute storniert ist), `origin_customer_fee_cents`, `origin_discount_cents`, `list_price_cents`, `original_price_cents`, `discount_cents`, `customer_fee_cents` |
| Zeit            | `ticket_created_at`, `status_changed_at` (Näherung über `source_updated_at`), `calendar_date`, `days_before_start`, `days_after_presale_start`                                                                                                                                       |

**Spalten von 50083 `ob_fact_admission`.** Eine Zeile gibt es für jedes TicketPAY-Ticket und für jedes GET-Ticket ohne TicketPAY-Herkunft.

| Gruppe     | Spalten                                                                                                                         |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------- |
| Bezug      | `admission_record_row_id`, `bridged_get_ticket_record_row_id`, `admission_origin` (`ticketpay`, `get_only`)                     |
| Gültigkeit | `is_admission_category`, `is_valid`, `get_cancelled`, `status_conflict`                                                         |
| Chip       | `primary_chip_session_record_row_id`, `primary_assignment_record_row_id`, `secondary_assignment_count`                          |
| Check-in   | `checked_in_tp`, `checked_in_get` (leer, wenn kein GET geladen ist), `first_checkin_at`, `last_checkin_at`, `checkin_day_count` |
| Besuch     | `visit_status` (`visited`, `not_visited`, `not_determinable`), `visit_source`                                                   |
| Rolle      | `holder_role_eligible`                                                                                                          |

**Spalten von 50084 `ob_fact_chip_session`:**

| Gruppe     | Spalten                                                                                                                                          |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| Bezug      | `chip_session_record_row_id`, `primary_assignment_record_row_id`, `primary_admission_record_row_id`                                              |
| Einordnung | `session_class` (`purchase_order`, `invitation`, `resale_other`, `get_own_ticket`, `no_ticket`, `no_assignment`)                                 |
| Zeit       | `first_transaction_at`, `last_transaction_at`, `active_business_days`                                                                            |
| Kasse      | `pos_transaction_count`, `spend_credits_real`, `spend_credits_gift`, `spend_real_cents` (nur `is_revenue`), `deposit_net_credits`, `tip_credits` |
| Guthaben   | `topup_pos_real`, `preload_online_real`, `preload_ticket_real`, `gift_received`, `payout_real`, `open_real_credits`, `open_gift_credits`         |
| Chiptausch | `restore_count`, `restored_from_session_record_row_id`                                                                                           |

**Lesesichten.** Für jeden Fakt gibt es eine Sicht auf den veröffentlichten Stand. Sie verknüpft über 50075 und die Standardversion:

```sql
CREATE VIEW openbeatz_analytics.v_fact_ticket_line
WITH (security_barrier = true, security_invoker = false) AS
SELECT f.*
FROM openbeatz_analytics.ob_fact_ticket_line f
JOIN openbeatz_analytics.ob_calc_partition_current p
  ON p.tenant_key = f.tenant_key AND p.object_no = 50077
 AND p.calc_version_code = f.calc_version_code
 AND p.edition_event_row_id = f.edition_event_row_id
 AND p.calc_run_row_id = f.calc_run_row_id
JOIN openbeatz_analytics.ob_kpi_calc_version v
  ON v.tenant_key = f.tenant_key AND v.calc_version_code = f.calc_version_code AND v.is_default
WHERE f.tenant_key = current_setting('app.tenant_key', true);
```

- Nach demselben Muster entstehen `v_fact_sales_order`, `v_fact_fee_line`, `v_fact_payment`, `v_fact_pos_line`, `v_fact_credit_movement`, `v_fact_checkin_event`, `v_fact_admission` und `v_fact_chip_session`.
- Für den Schattenvergleich gibt es zusätzlich `v_fact_*_by_version` ohne Filter auf `is_default`.
- Die Leserolle bekommt nur die aggregierenden Sichten, nicht die Faktsichten.

### 3.7 Aggregate und Bestände (Migration 0013)

Die bestehenden Tagestabellen sind leer und haben keinen Schreiber. Sie werden an Ort und Stelle umgebaut:

- `calc_run_row_id` und `calc_version_code` kommen als Pflichtspalten mit Fremdschlüssel hinzu.
- `calculated_from_import_run_row_id` und die Abgleichsspalten entfallen.
- Der eindeutige Schlüssel wird ersetzt, weiterhin mit `NULLS NOT DISTINCT`.

Alle Aggregate lesen nur die Fakten desselben Laufs und werden je Edition vollständig neu gebaut. In der folgenden Tabelle sind `tenant_key` und `calc_run_row_id` aus den Schlüsseln weggelassen.

| Nummer                            | Körnung (eindeutiger Schlüssel)                                                                                                                     | Kennzahlspalten                                                                                                                                                                                                                                                                                     | Additiv        |
| --------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------- |
| 50085 `ob_item_daily_metric`      | Edition × Kalendertag × Artikel × Variante × Kategorie × Kanal × Verkaufsart × Zahlart × Preisphase × Ausgabeart                                    | `sold_ticket_count`, `ticket_revenue_cents`, `customer_fee_cents`, `discount_cents`, `valid_ticket_issued_count`, `invitation_count`, `free_count`, `ticket_cancelled_deactivated_count`, `ticket_cancelled_refunded_count`, `transferred_out_count`, `transferred_in_count`, `resale_volume_cents` | voll           |
| 50086 `ob_event_daily_metric`     | Edition × Geschäftstag × Kategorie × Verkaufsart × Check-in-Quelle                                                                                  | `first_validation_count`, `validation_count`, `tickets_checked_in_first_time`, `pos_transaction_count`, `topup_transaction_count`                                                                                                                                                                   | voll           |
| 50087 `ob_finance_daily_metric`   | Edition × Kalendertag oder Geschäftstag × Quellsystem × Betragsart × Kanal × Zahlart × Kategorie (Ebene 2) × Verkaufsart × Session-Klasse × Einheit | `document_count`, `line_count`, `quantity`, `amount_cents` (nur `EUR_CENT`), `credits` (nur Credit-Einheiten), `money_cents`, `derived_share_cents`                                                                                                                                                 | voll           |
| 50088 `ob_finance_reconciliation` | wie bisher: Edition × System × Währung × Zeitraum × Revision; dazu `check_code`, `amount_type_code`, `calc_run_row_id`                              | –                                                                                                                                                                                                                                                                                                   | –              |
| 50089 `ob_pos_hour_metric`        | Edition × Geschäftstag × Stunde × Betreiber × Kasse × Kategorie                                                                                     | `line_count`, `quantity`, `credits_real`, `credits_gift`, `real_amount_cents`, `direct_money_cents`, `transaction_count`                                                                                                                                                                            | voll           |
| 50090 `ob_edition_kpi_value`      | Edition × Kennzahlcode × Dimensionsschlüssel (Kategorie, Verkaufsart, Kanal, Rolle; Standard `ALL`) × `as_of_date`                                  | `value_numeric`, `unit_code`, `availability`, `data_source_code`, `note_code`                                                                                                                                                                                                                       | nein (Bestand) |

**Härtung von 50088** (Muster ticketpay-store 0002 und analytics-store 0004):

- Ein Trigger sperrt Ändern und Löschen. Neue Stände kommen nur als neue Revision je Zeitraum hinzu.
- `CHECK (financial_status <> 'reconciled' OR variance_amount = 0)`.
- Die Bereichsfunktion `openbeatz_analytics.observed_amount(edition uuid, amount_type text, period_start date, period_end date)` summiert 50087.

**50096 `ob_report_publication`:** `report_code`, `calc_version_code`, `calc_run_row_ids uuid[]`, `min_cell_size`, `published_at`, `evidence_reference`.

**Aggregierende Sichten:**

| Sicht                                                                         | Inhalt                                                                                                                                                                                                               |
| ----------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `v_item_daily_current`                                                        | veröffentlichter Stand von 50085                                                                                                                                                                                     |
| `v_edition_overview`                                                          | Pivot aus 50090 plus Datenlage 50069                                                                                                                                                                                 |
| `v_sales_day`                                                                 | 50085 mit Dimensionen                                                                                                                                                                                                |
| `v_sales_item_edition`, `v_sales_category_edition`, `v_sales_channel_edition` | Artikel, Kategoriepfad Ebene 1 bis 3, Kanal × Verkaufsart × Zahlart                                                                                                                                                  |
| `v_presale_curve`                                                             | Abschnitt 4.18                                                                                                                                                                                                       |
| `v_pos_hour`                                                                  | 50089, Betreiber maskiert                                                                                                                                                                                            |
| `v_cashless_edition`                                                          | Chips, Mittelwert, Median, 90-Prozent-Wert, offenes Guthaben                                                                                                                                                         |
| `v_cashless_balance_bridge`                                                   | Edition × Einheit × Flussart; die Summe ist das offene Guthaben zum Stichtag                                                                                                                                         |
| `v_deposit_edition`                                                           | Ausgabe, Rücknahme, Rücklaufquote, Netto; Pfand-Merkzeilen getrennt                                                                                                                                                  |
| `v_admission_edition`                                                         | Check-in-Quote nach Quelle                                                                                                                                                                                           |
| `v_ticket_revenue_waterfall`                                                  | Auftragsvolumen → Ticketumsatz, Kundengebühr, Rabatt, Storno, Resale-Volumen, Umpersonalisierungsgebühr, Rest                                                                                                        |
| `v_payment_coverage`                                                          | Edition × Kanal × Monat: Deckung durch Zahlungstransaktionen                                                                                                                                                         |
| `v_finance_reconciliation_status`                                             | ersetzt `v_openbeatz_finance_report`. Die Schlüsselmenge ist Beobachtung ∪ Abstimmung, gebunden an Zeitraum und `check_code`. Dazu kommt die jüngste Revision je Zeitraum und die Summe nur innerhalb des Zeitraums. |
| `v_data_coverage`                                                             | 50069 des jüngsten veröffentlichten Laufs je Edition                                                                                                                                                                 |
| `v_quality_latest`                                                            | jüngste Prüfergebnisse je Regel und Edition                                                                                                                                                                          |
| `v_kpi_catalog`                                                               | 50071 × 50069: welche Kennzahl für welche Edition bestimmbar ist                                                                                                                                                     |

### 3.8 Kunde und Lebenslauf (Migration 0014 und 0015)

| Nummer                                  | Körnung und Schlüssel                                                                                    | Spalten                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| --------------------------------------- | -------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 50005, 50006, 50009, 50012              | wie Segmentplan 2.3                                                                                      | 50012 bekommt zusätzlich `observation_row_id`, damit Rolle und Edition erkennbar sind. Geschrieben von der Identitätsauflösung, nur grobe Werte: Altersband am Eventstart, Leitregion mit zwei Stellen, Land, Geschlechtscode aus der Quelle, Sprache.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| 50010 `ob_customer` (Erweiterung)       | bestehend                                                                                                | `privacy_blocked` (Vorgabe falsch), `profiling_objection_at`, `first_seen_at`, `last_seen_at`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| 50091 `ob_lifecycle_event_type`         | `(tenant_key, event_type_code)`                                                                          | `caption`, `phase` (`purchase`, `ownership`, `participation`, `visit`, `cashless`, `after_sales`), `primary_role`, `secondary_role`, `attribution_mode` (`single`, `first_resolvable`, `all_distinct`), `value_kind`, `sign_convention` (`inflow_positive`, `charge_positive`, `count`), `owned_measures text[]` (Messspalten, die diese Ereignisart füllen darf), `conserved_measures text[]` (Messspalten, deren Summe über Kunden plus nicht zugeordnet gleich der Postensumme sein muss), `is_reversal_type`, `reverses_event_type_code`, `audit_reference`, `purpose_code`, `sequence_rank`, `status`. Prüfregel: `attribution_mode = 'all_distinct'` ⇒ `value_kind = 'none'` und `conserved_measures` ist leer.                                                                                                                                                                                                                            |
| 50092 `ob_observation_customer_map`     | `(tenant_key, calc_run_row_id, source_record_row_id, role)`                                              | `observation_row_id`, `edition_event_row_id` (bei manuellen Verknüpfungen aus dem Event des Herkunftsdatensatzes), `cluster_row_id`, `cluster_generation`, `customer_row_id`, `resolved_customer_row_id`, `verification` (`rule_verified`, `manual_verified`, `sso_verified`), `verification_rank` (1 = `rule_verified`, 2 = `manual_verified`, 3 = `sso_verified`), `map_method` (`cluster`, `manual_link`), `identity_confidence`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| 50093 `ob_lifecycle_entry`              | `(tenant_key, calc_run_row_id, lifecycle_key)`                                                           | siehe unten                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| 50094 `ob_customer_edition_lifecycle`   | `(tenant_key, calc_run_row_id, customer_row_id, edition_event_row_id)`                                   | `role_set` (`buyer`, `holder`, `get_holder`, `chip_user`, `guest`, `resale_buyer`), `purchase_stage_code`, `participation_stage_code`, `visit_stage_code`, `prev_purchase_stage_code`, `editions_since_last_purchase`, `editions_since_last_participation`, `guest_to_buyer`, `holder_to_buyer`, `buyer_to_holder_only`, `resale_seller`, `repersonalized_out`, `edition_closed`, `left_censored`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| 50095 `ob_cohort_edition_stat`          | `(tenant_key, calc_run_row_id, cohort_basis, cohort_event_row_id, edition_event_row_id)`                 | `customers_in_cohort` (Größe der ganzen Kohorte), `active_customers`, `buyers`, `participants`, `visitors` (leer, wenn Besuch nicht bestimmbar ist), `ticket_net_cents`, `cashless_revenue_cents`, `suppressed_mask` (je Zählspalte)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| 50016 `ob_customer_event_stat`          | `(tenant_key, calc_run_row_id, customer_row_id, edition_event_row_id)`                                   | Felder aus Segmentplan 2.3 und zusätzlich: `edition_seq`, `is_buyer`, `is_holder`, `is_chip_user`, `purchased`, `participated`, `visited` (wahr, falsch oder leer; leer nur bei nicht bestimmbarem Besuch), `visit_source`, `guest_only`, `cashless_only`, `orders_count`, `tickets_bought`, `admission_tickets_bought`, `addon_tickets_bought`, `guest_tickets`, `ticket_net_cents`, `customer_fee_cents`, `discount_cents`, `resale_volume_bought_cents`, `repersonalization_fee_cents`, `tickets_held`, `valid_admissions_held`, `first_checkin_date`, `days_present_count`, `relative_price_tier_min`, `days_after_presale_start_min`, `max_admission_per_order`, `cashless_spend_credits_real`, `cashless_spend_credits_gift`, `cashless_revenue_cents`, `deposit_net_credits`, `tip_credits`, `topup_real`, `topup_online_real`, `payout_real`, `open_real_credits`, `carryover_2020_flag`, `identity_verification`, `finance_status_flag` |
| 50017 `ob_customer_event_category_stat` | `(tenant_key, calc_run_row_id, customer_row_id, edition_event_row_id, item_category_row_id, value_side)` | `value_side` (`ticket`, `cashless`), `quantity`, `gross_cents`, `credits_real`, `credits_gift`, `positions_count`, `revenue_class`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| 50015 `ob_customer_kpi_snapshot`        | `(tenant_key, customer_row_id, as_of_date, calc_version_code)`                                           | Felder aus Segmentplan 2.3 und zusätzlich: `lifecycle_stage_code`, `purchase_stage_code`, `participation_stage_code`, `cohort_event_row_id`, `cohort_role`, `left_censored`, `returning_visitor_last`, `repeat_buyer_last`, `rebuy_running_edition_flag`, `clv_realized_cents`, `clv_forecast_cents`, `preferred_ticket_category_code`, `preferred_cashless_category_code`, `topup_online_share_pct`, `payout_share_pct`, `has_cashless_normalized`. `explain_inputs` sind typisierte Zählerspalten, kein JSON.                                                                                                                                                                                                                                                                                                                                                                                                                                  |

**Funktion `openbeatz_analytics.ob_customer_event_stat_run(p_run uuid)`** (0015, `STABLE`, nur für `openbeatz_profile_writer` und den Job): Sie liefert 50016 eines Laufs mit `edition_seq` aus `v_dim_edition`, nur für `event_kind = 'festival_edition'`.

**Spalten von 50093 `ob_lifecycle_entry`** (Lebenslaufposten, an den Lauf gebunden, nur anfügbar):

| Gruppe                 | Spalten                                                                                                                                                                                                                                                                         |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Kopf                   | `row_id`, `tenant_key`, `calc_run_row_id`, `calc_version_code`, `event_type_code` (Fremdschlüssel 50091), `entry_kind` (`original`, `reversal`), `reversal_of_lifecycle_key`, `lifecycle_key` (SHA-256 hex über Ereignisart, Art, Quellfakt, Anker, Geschäftstag und Kategorie) |
| Zeit                   | `edition_event_row_id`, `event_day_row_id`, `occurred_on` (Datum), `occurred_at`, `occurred_at_quality`, `business_date`, `days_before_start`                                                                                                                                   |
| Anker                  | `anchor_role`, `anchor_source_record_row_id`, `secondary_anchor_role`, `secondary_anchor_source_record_row_id`, `origin_source_record_row_id`, `unattributed_reason` (`no_assignment`, `no_session`, `non_personalized_no_chip`, `no_observation`)                              |
| Nachweis               | `fact_object_no` (50076 bis 50084), `fact_source_record_row_id`, `evidence_sources text[]`                                                                                                                                                                                      |
| Dimensionen            | `item_row_id`, `item_variant_row_id`, `item_category_row_id`, `revenue_class`, `is_admission`, `channel_code`, `payment_method_code`, `sale_kind_code`, `price_tier_relative`, `topup_channel` (`pos`, `online`, `ticket`)                                                      |
| Mengen                 | `quantity`, `sold_ticket_delta`, `entitlement_delta`, `checkin_delta`, `order_delta`                                                                                                                                                                                            |
| Beträge in Euro (Cent) | `ticket_revenue_cents`, `customer_fee_cents`, `discount_cents`, `resale_volume_cents`, `repersonalization_fee_cents`, `refund_cents`                                                                                                                                            |
| Beträge in Credits     | `credits_real`, `credits_gift`, `amount_cents_normalized`, `direct_money_cents`                                                                                                                                                                                                 |
| Qualität               | `kpi_exclusion_reason` (`crew_no_ticket`, `accreditation`, `test_item`), `quality_flags text[]` (`carryover_2020`, `timestamp_proxy`, `status_conflict_get`, `chip_transfer_suspect`, `addon_parent_not_sale`)                                                                  |
| Datenschutz            | `purpose_code` (Vorgabe `ANALYTICS_AGG`)                                                                                                                                                                                                                                        |

- **Indizes:** `(tenant_key, calc_run_row_id, anchor_source_record_row_id, anchor_role)`, dasselbe für den Zweitanker, und `(tenant_key, calc_run_row_id, edition_event_row_id, event_type_code)`.
- **Prüfregeln:**
  - Ohne Anker muss `unattributed_reason` gesetzt sein.
  - Ein Posten mit `reversal` braucht `reversal_of_lifecycle_key`.
  - Jede Messspalte ungleich 0 muss in `owned_measures` ihrer Ereignisart stehen. Das prüft ein Anweisungstrigger gegen 50091.
  - Vorzeichen: Ereignisarten mit `inflow_positive` und `charge_positive` dürfen nie gemeinsam summiert werden. Sichten summieren Credit-Spalten nur je Ereignisart.

**Sichten auf Kunde und Lebenslauf:**

| Sicht                                                                                    | Leser                                     | Inhalt                                                                                                                                                                                                                               |
| ---------------------------------------------------------------------------------------- | ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `v_lifecycle_reconciliation`                                                             | Finanzen, Datenqualität                   | Edition × Ereignisart × zugeordnet ja oder nein, Summen                                                                                                                                                                              |
| `v_customer_journey_role_neutral`                                                        | Prüfung                                   | Kunde × Edition × Rolle, alle vier Rollen, Nachweissicht                                                                                                                                                                             |
| `v_customer_event_stat_current`, `v_customer_event_category_current`                     | Profilrolle                               | jüngster veröffentlichter Lauf; ohne `merged` und ohne `privacy_blocked`                                                                                                                                                             |
| `v_customer_kpi_latest`                                                                  | Marketing                                 | jüngster Snapshot der Standardversion mit `customer_no`, ohne Hashwerte und ohne Anker. Ausgeschlossen sind `privacy_blocked`, Widerspruch gegen Profiling (`profiling_objection_at`), Altersband unter 16 und fehlendes Altersband. |
| `v_customer_kpi_history`                                                                 | Profilrolle                               | Monatsendstände                                                                                                                                                                                                                      |
| `v_customer_lifecycle_current`                                                           | Profilrolle                               | 50094                                                                                                                                                                                                                                |
| `v_lifecycle_trigger`                                                                    | Segmentauswerter                          | Kunde, Ereignisart, `occurred_on`, Edition. Nur hier ist der Operator `within_days` erlaubt (JUNE A13).                                                                                                                              |
| `v_edition_customer_summary`                                                             | Bericht                                   | Edition × Rolle × Zustand, maskiert                                                                                                                                                                                                  |
| `v_lifecycle_transition`                                                                 | Bericht                                   | Zustand in N−1 → N, maskiert                                                                                                                                                                                                         |
| `v_cohort_retention`                                                                     | Bericht, Marketing                        | 50095, maskiert je Zelle                                                                                                                                                                                                             |
| `v_rfm_grid`                                                                             | Bericht, Marketing                        | Aktualität × Häufigkeit mit Anzahl und Wertdurchschnitt, maskiert                                                                                                                                                                    |
| `v_lifecycle_pattern`                                                                    | Bericht                                   | Musterlebensläufe ab `min_pattern_size` (Abschnitt 5.7)                                                                                                                                                                              |
| `v_customer_attribute_current`, `v_customer_attribute_conflict`                          | Profilrolle                               | wie Segmentplan                                                                                                                                                                                                                      |
| `v_dim_customer`                                                                         | Job, Profilrolle                          | Kunde mit Status, `privacy_blocked`, Widerspruch, Altersband                                                                                                                                                                         |
| Funktion `openbeatz_analytics.customer_lifecycle(customer_no bigint, purpose_code text)` | nur Zwecke `SUPPORT` und `PRIVACY_ACCESS` | Posten eines Kunden ohne Hashwerte. Jeder Aufruf erzeugt eine Zeile in 50097.                                                                                                                                                        |

### 3.9 Segmente, Einwilligung, Datenschutz (Migration 0016 und 0017)

Die Tabellen 50050 bis 50054, 50013 und 50014 werden aus dem Segmentplan übernommen (Abschnitte 2.5 und 2.6). Ergänzt wird:

- **50050:** neue Spalte `requires_identity_verification` (`any`, `rule_or_better`).
- **50054:** `source_view` darf zusätzlich `v_lifecycle_trigger` sein. Jedes Feld trägt `availability_by_edition`.
- **`validate_segment_version()`** weist ab:
  - Regeln auf nicht bestimmbare Editionen (zum Beispiel `NOSHOW` für OB24),
  - Zwecke ohne Freigabe,
  - jedes Segment mit Zweck `MKT_SEGMENT`, solange F-P1 offen ist.
- **50097 `ob_privacy_access_log`:** enthält nur Zählwerte, Zweck, Rolle, Vorgangsart (`access`, `erase`, `retention`) und Zeitpunkt.
- **`execute_privacy_request(request uuid)`:** siehe Abschnitt 5.8.

### 3.10 Datenfluss

```mermaid
flowchart LR
  subgraph Q["Quell-Stores (Stufe 1)"]
    TP["tpstore: ticketpay.*"]
    GS["getstore: get.*"]
  end
  subgraph S3["obstore Stufe 2 und 3"]
    SR["50001 Herkunftsdatensatz<br/>ob_source_observation<br/>Brücke 50003, Relationen 0009"]
    EV["ob_event, ob_event_day, ob_event_reference (0007)"]
    IT["ob_item, Variante, Kategorie 50033, Verkaufspreis 50041 (0008)"]
    ID["openbeatz_identity (0006)<br/>Beobachtung, Cluster, Mitglied"]
  end
  subgraph ST["openbeatz_stage (je Lauf)"]
    STG["stg_tp_* und stg_get_*"]
  end
  subgraph AN["openbeatz_analytics"]
    CFG["50007 Version, 50008 Lauf, 50048 Partition<br/>50069 Datenlage, 50070 Betragsart<br/>50103 bis 50106 Zuordnungen"]
    FACT["Fakten 50076 bis 50084"]
    AGG["Aggregate 50085 bis 50090<br/>Abgleich 50088"]
    PUB["50075 Veröffentlichungszeiger<br/>Tore 50072 und 50073"]
    LC["50093 Lebenslaufposten<br/>Anker = Herkunftsdatensatz + Rolle"]
    MAP["50092 Beobachtung zu Kunde"]
    CUS["50016, 50017, 50094, 50095, 50015"]
    SEG["Segmente 50050 bis 50054"]
    V["Sichten v_*"]
  end
  TP --> STG
  GS --> STG
  SR --> STG
  EV --> FACT
  IT --> FACT
  STG --> FACT
  CFG --> FACT
  FACT --> AGG
  FACT --> PUB
  AGG --> PUB
  FACT --> LC
  ID --> MAP
  LC --> CUS
  MAP --> CUS
  CUS --> SEG
  PUB --> V
  CUS --> V
  SEG --> ODOO["Odoo-Export 50053"]
  V --> REP["Report-Generator, Artefakt, analytics-core"]
```

```mermaid
erDiagram
  OB_EVENT ||--o{ OB_FACT_TICKET_LINE : "Edition"
  OB_SOURCE_RECORD ||--o{ OB_FACT_TICKET_LINE : "Herkunft"
  OB_CALC_RUN ||--o{ OB_FACT_TICKET_LINE : "Lauf"
  OB_FACT_TICKET_LINE ||--o{ OB_LIFECYCLE_ENTRY : "Nachweis"
  OB_SOURCE_RECORD ||--o{ OB_LIFECYCLE_ENTRY : "Anker"
  OB_IDENTITY_OBSERVATION ||--|| OB_OBSERVATION_CUSTOMER_MAP : "je Lauf"
  OB_OBSERVATION_CUSTOMER_MAP }o--|| OB_CUSTOMER : "aufgelöster Kunde"
  OB_CUSTOMER ||--o{ OB_CUSTOMER_EVENT_STAT : "je Edition"
  OB_CUSTOMER ||--o{ OB_CUSTOMER_KPI_SNAPSHOT : "je Stichtag"
  OB_CUSTOMER ||--o{ OB_SEGMENT_MEMBERSHIP_ENTRY : "Zugehörigkeit"
```

---

## 4. Berechnungsregeln

Alle Regeln laufen als SQL-Funktionen `openbeatz_analytics.build_<objekt>(p_run uuid, p_edition uuid)`. Jede läuft in einer Transaktion, die mit `SELECT set_config('app.tenant_key','openbeatz',true)` beginnt. Kurzbezeichnungen in den Skizzen:

| Kürzel | Bedeutung                                                              |
| ------ | ---------------------------------------------------------------------- |
| `v`    | Zeile der Version aus 50007                                            |
| `s`    | Schema `openbeatz_stage`                                               |
| `ed`   | Editionszeile (Event, Zeitzone, Beginn, Vorverkaufsstart, Tagesgrenze) |
| `cov`  | Datenlage 50069 des Laufs                                              |

### 4.1 Zeit

```sql
CREATE FUNCTION openbeatz_analytics.ob_calendar_date(p_at timestamptz, p_timezone text)
RETURNS date LANGUAGE sql STABLE PARALLEL SAFE
AS $$ SELECT (p_at AT TIME ZONE p_timezone)::date $$;

CREATE FUNCTION openbeatz_analytics.ob_business_date(p_at timestamptz, p_timezone text, p_cutoff interval)
RETURNS date LANGUAGE sql STABLE PARALLEL SAFE
AS $$ SELECT ((p_at AT TIME ZONE p_timezone) - p_cutoff)::date $$;

-- Verkauf, Zahlung:   calendar_date := ob_calendar_date(ts, ed.timezone)
-- Festivalbetrieb:    business_date := ob_business_date(ts, ed.timezone, ed.business_day_cutoff)
-- Stunde:             business_hour_no := extract(hour FROM ts AT TIME ZONE ed.timezone)::int
-- Relativtag:         days_before_start := (ed.starts_at AT TIME ZONE ed.timezone)::date - <Datum>
-- Festivaltag:        festival_day_no := ob_event_day.day_no mit day_date = business_date
```

Sicht `v_dim_edition_day` (Edition × Kalendertag):

- `days_before_start`, `days_after_presale_start`, `festival_day_no`,
- `phase` (`before_presale`, `presale`, `festival`, `after`).

### 4.2 Edition, Test- und Referenzevents

```sql
-- Edition nur über die Veranstaltungsreferenz (0007), nie über Namen
SELECT r.reference_no AS tp_event_source_id, e.row_id AS edition_event_row_id, e.event_kind, r.role
FROM openbeatz_link.ob_event_reference r
JOIN openbeatz.ob_event e ON e.tenant_key = r.tenant_key AND e.row_id = r.event_row_id
WHERE r.reference_system IN ('ticketpay_event', 'get_project') AND r.link_status = 'active';
-- 109885: Referenz von OB25. Zeilen zählen zur Edition OB25, exclusion_reason = 'reference_event_only',
--         nur für Kampagnen- und Produktstammdaten (0 Aufträge, 1 Gebühr).
-- 108756: event_kind = 'test' -> is_excluded, exclusion_reason = 'test_event' (1 Auftrag, 2 Tickets).
-- OB23-Produkt „Test Ticket“: Artikelmerkmal PRICE_TYPE = 'TEST' -> exclusion_reason = 'test_item'.
```

### 4.3 Auftragsklasse (Audit 4.1) über 50103

| Quellstatus                                                                  | `order_class`     | Umsatz                                       | Beleg (ab 0018)          | Besonderheit                                                                                                                                     |
| ---------------------------------------------------------------------------- | ----------------- | -------------------------------------------- | ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `approved` mit `paid = true`                                                 | `sale`            | ja                                           | Verkaufskopf             | –                                                                                                                                                |
| `approved` mit `paid = false`                                                | `pending_payment` | nein, Finanzstatus `awaiting_reconciliation` | Verkaufskopf             | OB25 226 Tickets, OB26 94, OB27 5                                                                                                                |
| `vouchered`                                                                  | `voucher_sale`    | nur mit `include_vouchered`                  | Verkaufskopf             | 18 Aufträge mit 42 Tickets (OB24, OB25)                                                                                                          |
| `invited`, `free`; Kanal `sponsor`                                           | `free_quota`      | 0                                            | Freikarte                | –                                                                                                                                                |
| `uninvited`                                                                  | `withdrawn`       | 0                                            | keiner                   | zurückgezogen und ungültig (Audit 4.1 und 4.7); 67 Aufträge                                                                                      |
| `timedout`, `aborted`, `declined`, `reserved`, `payment_required`, `created` | `not_concluded`   | nein                                         | keiner                   | Abweichung bei `paid = true` (OB26 30 Fälle mit 852.889 Cent, OB27 6 Fälle mit 165.728 Cent); `created` (6 Aufträge in 109459) auf der Prüfliste |
| `refunded`, `chargeback_settled`                                             | `cancelled`       | Beleg plus Storno                            | Verkaufskopf plus Storno | –                                                                                                                                                |
| unbekannt                                                                    | –                 | –                                            | –                        | Tor Q-09 blockiert                                                                                                                               |

`tp_ticket.paid` wird nie gelesen. `tp_shop_order.paid` gilt nur zusammen mit dem Status.

### 4.4 Verkaufsart und verkauftes Ticket (Audit 4.2, 4.5 bis 4.7)

```sql
-- Herkunft des Tickets; die erste passende Zeile gewinnt
sale_kind_code := CASE
  WHEN ed.event_kind = 'test' OR it.price_type_code = 'TEST'                         THEN 'TEST'
  WHEN o.channel = 'resale_payment'                                                  THEN 'RESALE_SUCCESSOR'  -- 4.5
  WHEN t.channel = 'personalization_payment'                                         THEN 'REPERS_SUCCESSOR'  -- 4.6, Ticketkanal (Stufe 1)
  WHEN t.parent_ticket_source_id IS NOT NULL                                         THEN 'OTHER_SUCCESSOR'   -- Stufe 1
  WHEN o.status = 'uninvited' OR t.status = 'uninvited'                              THEN 'WITHDRAWN'         -- 4.7
  WHEN o.status = 'invited' OR o.channel = 'sponsor' OR t.status = 'invited'         THEN 'INVITATION'        -- 4.7
  WHEN o.status = 'free' OR t.status = 'free'                                        THEN 'FREE'              -- 4.7
  WHEN o.status = 'approved' AND o.paid IS TRUE AND o.channel IN ('shop','addon','manager')
       AND p.amount_cents = 0 AND t.price_cents = 0                                  THEN 'FREE'              -- Produkt „FREE TICKETS“
  WHEN o.status = 'approved' AND o.paid IS TRUE AND o.channel = 'shop'               THEN 'FIRST_SALE'
  WHEN o.status = 'approved' AND o.paid IS TRUE AND o.channel = 'addon'              THEN 'ADDON_SALE'
  WHEN o.status = 'approved' AND o.paid IS TRUE AND o.channel = 'manager'            THEN 'BACKOFFICE_SALE'
  WHEN o.status = 'vouchered'                                                        THEN 'VOUCHER_SALE'
  WHEN o.status = 'approved' AND o.paid IS NOT TRUE                                  THEN 'PENDING_PAYMENT'
  WHEN o.status IN ('refunded','chargeback_settled')                                 THEN 'CANCELLED_ORDER'
  WHEN os.order_class = 'not_concluded'                                              THEN 'NOT_CONCLUDED'
END;  -- NULL => Prüfposten, Tor Q-09 blockiert die Veröffentlichung

price_rule := CASE v.sold_ticket_rule
                WHEN 'price_gt_0' THEN t.price_cents > 0
                WHEN 'no_parent'  THEN t.parent_ticket_source_id IS NULL
              END;
sold_status := t.status IN ('approved','sold','repersonalized')
               OR (t.status = 'claimed' AND v.claimed_counts_as_sold);
sale_origin := sale_kind_code IN ('FIRST_SALE','ADDON_SALE','BACKOFFICE_SALE')
               OR (sale_kind_code = 'VOUCHER_SALE' AND v.include_vouchered);

-- Audit 4.2
is_sold := sale_origin AND sold_status AND price_rule
           AND NOT (is_carryover_2020 AND v.carryover_2020_policy = 'exclude_from_kpi');
-- Für den Lebenslauf: Das Ticket wurde einmal verkauft, auch wenn es heute storniert ist
was_sold_origin := sale_origin AND price_rule
                   AND (sold_status OR t.status IN ('deactivated','refunded'))
                   AND NOT (is_carryover_2020 AND v.carryover_2020_policy = 'exclude_from_kpi');

ticket_revenue_cents := CASE WHEN is_sold THEN t.price_cents ELSE 0 END;          -- ohne Kundengebühr
origin_revenue_cents := CASE WHEN was_sold_origin THEN t.price_cents ELSE 0 END;  -- Grundlage TICKET_SOLD
customer_fee_cents   := CASE WHEN is_sold THEN t.ticket_fee_cents END;            -- Stufe 1, eigene Betragsart
origin_customer_fee_cents := CASE WHEN was_sold_origin THEN t.ticket_fee_cents END;
discount_cents       := CASE WHEN is_sold AND t.original_price_cents IS NOT NULL
                             THEN greatest(t.original_price_cents - t.price_cents, 0) END;
origin_discount_cents := CASE WHEN was_sold_origin AND t.original_price_cents IS NOT NULL
                             THEN greatest(t.original_price_cents - t.price_cents, 0) END;
```

- **Warum diese Reihenfolge:**
  - Die Zweige für Erstverkauf, Nachkauf und Backoffice verlangen `paid` und `approved`.
  - `vouchered` wird nie zum Erstverkauf.
  - Ein Produktpreis von 0 macht ein Ticket nur dann zum Freiticket, wenn auch der Ticketpreis 0 ist. So werden die 62 verkauften Tickets mit Preis über 0 und Produktpreis 0 nicht zugleich als frei gezählt (OB23 2, OB24 1, OB25 24 mit 190.390 Cent, OB26 35 mit 354.500 Cent).
- **Referenz mit Version `KPI-2026.1`:** Tabelle 2.3, exakt auf Ticket und Cent.
- **Wechsel auf `no_parent` (Version `KPI-2026.2`):** Danach wird neu gemessen. Die Differenz je Edition darf höchstens die Zahl der Tickets mit Verkaufsherkunft, Verkaufsstatus und Preis 0 aus Abschnitt 2.3 erreichen, abzüglich der Nachfolger, die dann als `REPERS_SUCCESSOR` oder `OTHER_SUCCESSOR` erkannt werden. Jedes neu verkaufte Ticket mit Umsatz 0 muss ein Ticket ohne Vorgänger sein, zum Beispiel mit einem Gutschein über 100 Prozent.

### 4.5 Gültige Ticketberechtigung und gültige Eintrittsberechtigung (Audit 4.2 Ende)

```sql
is_valid_ticket    := t.status IN ('approved','invited','free','payment_required')
                      AND NOT coalesce(gt.cancelled, false);            -- gt über Brücke 50003
is_admission_category := cat.category_code = ANY (v.admission_category_codes)
                         OR cat.category_path = ANY (v.admission_category_paths);
is_valid_admission := is_valid_ticket AND is_admission_category;
-- Konflikt nur bei gebrückten Tickets, sonst wäre in OB22 bis OB24 jedes ungültige Ticket ein Konflikt
status_conflict_get := gt.source_record_row_id IS NOT NULL
                       AND (t.status IN ('approved','invited','free','payment_required')) <> NOT gt.cancelled;
```

- Referenz OB26: 50.823 gültige TicketPAY-Tickets vor dem GET-Abgleich. Laut Audit sind es in GET 50.824. Nach dem GET-Abgleich sind 50.821 Tickets in beiden Systemen gültig.
- Gültige Eintrittsberechtigungen OB26 nach Namensregel: 37.100. Das Tor gleicht die Kategorie gegen die Namensregel ab.
- Statuskonflikte: OB25 95, OB26 5. Sie kommen als Prüfposten auf die Liste (Befund M7).

### 4.6 Zusatzartikel und Nachkauf (Audit 4.3)

```sql
is_addon_item  := NOT is_admission_category;                               -- über die Kategorie, nie über den Kanal
is_addon_order := o.channel = 'addon' AND o.parent_order_row_id IS NOT NULL; -- OB26: 2.358 Aufträge, 3.081 Tickets
attributed_order_record_row_id :=
  CASE WHEN is_addon_order AND v.addon_attribution = 'parent_order' THEN po.source_record_row_id
       ELSE o.source_record_row_id END;
parent_order_class := po_class.order_class;   -- Nachweis: Elternauftrag ist Kauf, Einladung, Weiterverkauf oder anderes
-- quality_flag 'addon_parent_not_sale', wenn der Elternauftrag kein Kaufauftrag ist (Mengen je Edition: Tabelle in 2.4)
```

- Nachkäufe werden dem Käufer des Elternauftrags zugerechnet (Vorgabe nach Audit 4.3):
  - Ist der Elternauftrag eine Einladung, ist das der Gast, sofern die Beobachtung des Einladungsauftrags der Gast ist.
  - Ist er ein Weiterverkauf, ist es der Zweitkäufer.
- Der Fachentscheid steht aus (Frage F-07). Tor Q-15 weist die Mengen je Edition aus.

### 4.7 Storno (Audit 4.4)

```sql
ticket_cancel_kind := m.cancel_kind;                                   -- 50104: deactivated, refunded
order_cancelled    := os.order_class = 'cancelled';                   -- refunded, chargeback_settled
-- kein Storno: timedout, uninvited, reserved (nie gültig), sold, repersonalized (Besitzwechsel)
status_changed_at  := coalesce(canc.cancelled_at, t.source_updated_at); -- tp_cancellation nur als Nachweis (127 gegen 460)
occurred_at_quality := CASE WHEN canc.cancelled_at IS NOT NULL THEN 'exact' ELSE 'last_update_proxy' END;
```

In `ticketpay_history.tp_source_revision` ist `changed_fields` leer. Statuswechsel haben deshalb keinen echten Zeitpunkt.

### 4.8 Weiterverkauf (Audit 4.5)

```sql
transfer_out_kind := m.transfer_out_kind;          -- sold -> 'resale', repersonalized -> 'repersonalization'
transfer_in_kind  := CASE WHEN o.channel = 'resale_payment' THEN 'resale'
                          WHEN t.channel = 'personalization_payment' THEN 'repersonalization' END;
resale_volume_cents := CASE WHEN o.channel = 'resale_payment' AND os.order_class = 'sale'
                             AND v.resale_volume_policy = 'separate' THEN o.amount_cents END;  -- Kopf 50076
-- Erlös für OpenBeatz nur über resale_percentage_fee (50105, Kategorie GEB-KUN-WVK)
```

- **Referenz OB26:** 737 Aufträge mit 12.770.667 Cent Volumen, 1.000 Vorgänger, 1.020 Nachfolger (davon 990 gültig).
- Nachfolger sind gültige Berechtigungen, aber nie verkauft.

### 4.9 Umpersonalisierung (Audit 4.6)

- Der Gebührenauftrag (`personalization_payment`) ist nur ein Kopf in 50076 mit der Betragsart `REPERSONALIZATION_FEE`. Referenz OB26: 1.521 Aufträge `approved` mit 1.644.950 Cent und 1 Auftrag `refunded` mit 1.000 Cent.
- Der Vorgänger hat den Status `repersonalized` (1.495). Der Nachfolger hat den Ticketkanal `personalization_payment` (1.514, Stufe 1).
- Die Kette Vorgänger → Nachfolger → Gebührenauftrag entsteht erst mit `parent_ticket_row_id` (Stufe 1). Bis dahin gibt es nur Aggregate, und die Kennzeichen je Person bleiben leer.

### 4.10 Einladung, Freiticket, Übertrag 2020 (Audit 4.7)

```sql
is_invitation := sale_kind_code = 'INVITATION';
is_free       := sale_kind_code = 'FREE';
is_withdrawn  := sale_kind_code = 'WITHDRAWN';
is_carryover_2020 := it.price_type_code = 'UMTAUSCH_2020';   -- Artikelmerkmal aus der Artikelzuordnung (T-33), keine Namensregel
-- carryover_2020_policy:
--   invitation       (Vorgabe, Audit): zählt als Einladung
--   exchange_sale    sale_kind_code bleibt INVITATION, zählt aber nicht in Gästequote und Einladungskennzahl
--   exclude_from_kpi aus allen Kennzahlen, die Zeile bleibt mit exclusion_reason = 'carryover_2020'
```

Einladungen und Freitickets sind gültige Berechtigungen mit Umsatz 0. Manager-Aufträge mit Status `approved` und `paid = true` sind Backoffice-Verkäufe.

### 4.11 Gebühren

```sql
openbeatz_amount_cents := CASE WHEN ref.approval_status = 'approved'
                               THEN f.amount_cents * ref.sign_factor END;   -- sonst leer, Kennzahl 'partial'
-- Die Kundengebühr folgt customer_fee_basis. Vorgabe 'ticket_fee': Nur tp_ticket.ticket_fee_cents (Stufe 1)
-- zählt als Kundengebühr. tp_fee bleibt Merkposten, bis H13 und F-D7 entschieden sind.
-- Gebühren ohne Auftrag (9, siehe 2.4) -> Prüfliste; sie zählen zur Edition ihres Events.
```

### 4.12 Zahlungen und Zahlart

```sql
payment_method_code := coalesce(
  pm_o.payment_method_code,      -- tp_shop_order.payment_method_code über 50028 (alle Editionen nach dem Neuladen)
  pm_t.payment_method_code,      -- erste Zahlungstransaktion (ab 04.12.2025) über 50028
  CASE WHEN sale_kind_code IN ('INVITATION','FREE','WITHDRAWN') THEN 'NONE' END,
  'UNKNOWN');
-- RESALE und REPERS bleiben UNKNOWN: Die Quelle hat dort nie eine Zahlung.
-- Abgeleitete Zahlung (payment_kind = 'derived_payment', Befund H14): bezahlter Auftrag ohne Transaktion,
-- Betrag = Summe der Ticketpreise; nur Merkposten, nie in PAYMENT_RECEIVED.
```

Der Anteil `UNKNOWN` je Edition ist eine Qualitätskennzahl.

### 4.13 GET-Klassifikation (Startbelegung 50106)

„Kategorie“ meint hier die kanonische Kategorie aus 50038 (Quellkategoriezuordnung). Die Systemschlüssel sind exakt `sys_m_se_pawn`, `sys_m_se_pawn_return`, `sys_tip` und `sys_m_se_discount`. Schlüssel mit dem Präfix `sys_m_api_` sind normale Verkäufe. „Wert“ ist `item_real_credits_gross + item_gift_credits_gross + item_currency_value_gross`.

| Transaktionsart                      | Status           | Positionsart                                                   | Systemschlüssel oder Kategorie, Wert                                                                                                                                                             | Ziel            | Betragsart beziehungsweise Bewegungsart                                            |
| ------------------------------------ | ---------------- | -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------- | ---------------------------------------------------------------------------------- |
| `Pos`                                | `Ok`, `Refunded` | `SellProduct`                                                  | `sys_m_se_pawn`, oder Kategorie Pfand ohne Systemschlüssel mit positivem Wert                                                                                                                    | 50080           | `DEPOSIT_ISSUED`                                                                   |
| `Pos`                                | `Ok`, `Refunded` | `SellProduct`                                                  | `sys_m_se_pawn_return`, oder Kategorie Pfand ohne Systemschlüssel mit negativem Wert                                                                                                             | 50080           | `DEPOSIT_RETURNED`                                                                 |
| `Pos`, `PosRefund`                   | `Ok`, `Refunded` | `SellProduct`                                                  | Kategorie Pfand ohne Systemschlüssel, Wert 0                                                                                                                                                     | 50080           | `DEPOSIT_MEMO`, `line_kind = 'memo'`, nicht in Stückzahlen (`deposit_memo_policy`) |
| `Pos`                                | `Ok`, `Refunded` | `SellProduct`                                                  | `sys_tip` oder Kategorie Trinkgeld                                                                                                                                                               | 50080           | `TIP`                                                                              |
| `Pos`                                | `Ok`, `Refunded` | `SellProduct`                                                  | `sys_m_se_discount`                                                                                                                                                                              | 50080           | `POS_DISCOUNT`                                                                     |
| `Pos`                                | `Ok`, `Refunded` | `SellProduct`                                                  | sonst                                                                                                                                                                                            | 50080           | `POS_SALE`, `line_kind = 'sale'`                                                   |
| `PosRefund`                          | `Ok`             | `SellProduct`                                                  | wie oben, in der Reihenfolge Pfand, Trinkgeld, Rabatt; bei Pfand entscheidet das Vorzeichen des Werts der Ursprungsbuchung (Rückgabe einer Ausgabe bleibt `DEPOSIT_ISSUED` mit negativem Betrag) | 50080           | gleiche Betragsart wie oben mit `line_kind = 'return'`; sonst `POS_RETURN`         |
| `AcCheck`                            | `Ok`             | `SellProduct`                                                  | – (56 Zeilen, 0 Credits)                                                                                                                                                                         | 50080           | `TECHNICAL`                                                                        |
| `Pos`                                | `Ok`, `Refunded` | `TopupProduct`                                                 | –                                                                                                                                                                                                | 50081           | `topup_pos`                                                                        |
| `PosRefund`                          | `Ok`             | `TopupProduct`                                                 | –                                                                                                                                                                                                | 50081           | `topup_pos` (Gegenposten)                                                          |
| `BusinessCaseTo`                     | `Ok`             | `OnlineDeliveryValueActivation`                                | –                                                                                                                                                                                                | 50081           | `preload_online`                                                                   |
| `BusinessCaseTo`                     | `Ok`             | `TicketDeliveryValueActivation`, `TicketOnlineValueActivation` | –                                                                                                                                                                                                | 50081           | `preload_ticket`                                                                   |
| `BusinessCaseTo`, `BusinessCaseFrom` | `Ok`             | `MoneyTransfer`                                                | –                                                                                                                                                                                                | 50081           | `money_transfer`                                                                   |
| `ApiOrder`                           | `Ok`             | `ApiChange`                                                    | –                                                                                                                                                                                                | 50081           | `api_correction`                                                                   |
| `TicketValidation`                   | `Ok`             | `TicketValidation`                                             | –                                                                                                                                                                                                | 50081 und 50082 | `gift_at_entry` und Zutrittsereignis `get_validation`                              |
| `TagRestoreFromOldTag`               | `Ok`             | `TagRestoreToNewTagSrc`                                        | –                                                                                                                                                                                                | 50081           | `restore_out`                                                                      |
| `TagRestoreToNewTag`                 | `Ok`             | `TagRestoreToNewTagDest`                                       | –                                                                                                                                                                                                | 50081           | `restore_in`                                                                       |
| `OnlinePayout`                       | `Ok`             | `OnlinePayout`                                                 | –                                                                                                                                                                                                | 50081 und 50079 | `payout_online` und `get_payout`                                                   |
| `AcCheck`                            | `Ok`             | ohne Position                                                  | –                                                                                                                                                                                                | 50082           | `get_access_check`                                                                 |
| `Info`, `DeviceReturned`, `Document` | `Ok`             | ohne Position                                                  | –                                                                                                                                                                                                | keines          | nicht gebucht, nur in 50074 gezählt                                                |
| jede                                 | `Canceled`       | jede, auch ohne Position                                       | –                                                                                                                                                                                                | keines          | nie summiert                                                                       |
| unbekannte Kombination               | –                | –                                                              | –                                                                                                                                                                                                | –               | Tor Q-09 blockiert                                                                 |

Zu den Pfandregeln: Ob eine Position Ausgabe oder Rücknahme ist, entscheidet das Vorzeichen des Werts, nicht die Menge. Die OB25-Positionen der Kategorie Pfand ohne Systemschlüssel werden so abgebildet: 54 Positionen mit positiver Menge und −305 Credits werden Rücknahme, die übrigen heben sich auf. Positionen ohne Wert sind Merkzeilen.

### 4.14 Kassenumsatz, Pfand, Trinkgeld, Rabatt, Direktzahlung

```sql
-- Vorzeichen in 50080: Belastung des Chips positiv (Quelle item_*_credits_gross), Rückgabe negativ
credits_real := i.item_real_credits_gross;
credits_gift := i.item_gift_credits_gross;
direct_money_cents := round(i.item_currency_value_gross * 100);    -- Zahlung ohne Chip, nie zugleich mit Credits
is_revenue := amt.revenue_relevance IN ('revenue','revenue_reduction');   -- POS_SALE, POS_RETURN, POS_DISCOUNT
real_amount_cents := CASE WHEN cov.credit_normalization_verified
                          THEN round(i.item_real_credits_gross * v.credit_cent_factor) END;
-- Kassenumsatz in Credits = Σ (credits_real + credits_gift) über POS_SALE, POS_RETURN, POS_DISCOUNT
-- Kassenumsatz in Euro    = Σ real_amount_cents über dieselben Betragsarten + Σ direct_money_cents (POS_SALE, POS_RETURN)
-- Geschenk-Credits werden getrennt ausgewiesen und sind nie Euro-Umsatz.
-- Pfand in Stück: nur Positionen mit Systemschlüssel (DEPOSIT_MEMO nie)
```

**Referenzen (Tor Q-05):**

| Größe                               | OB25                                                            | OB26                                             |
| ----------------------------------- | --------------------------------------------------------------- | ------------------------------------------------ |
| Kassenumsatz in Credits             | 2.614.239,39                                                    | 3.226.297,46                                     |
| davon real / Geschenk               | 2.582.266,07 / 31.973,32                                        | 3.170.341,12 / 55.956,34                         |
| Pfand netto                         | 54.695,00                                                       | 63.933,00                                        |
| Pfand in Stück: Ausgabe / Rücknahme | 241.011 / 177.706                                               | 306.845 / 230.794                                |
| Pfand-Merkzeilen: Positionen        | 107.009                                                         | 139.654                                          |
| Trinkgeld                           | 5.645,89                                                        | 1.672,50                                         |
| Kassenrabatt                        | −2.724,40                                                       | −11.646,13                                       |
| Direktzahlung in Euro               | 21.222,91 (Verkauf 19.600,50, Pfand 608,00, Trinkgeld 1.014,41) | 213.186,30 (Verkauf 214.214,30, Pfand −1.028,00) |

**Betragsarten (Startbelegung 50070):**

| Gruppe        | Betragsarten                                                                                                                                                                 |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Ticketverkauf | `TICKET_REVENUE`, `CUSTOMER_FEE`, `DISCOUNT`, `ORDER_VOLUME` (Merkposten), `RESALE_VOLUME`, `REPERSONALIZATION_FEE`, `PROVIDER_FEE`, `TICKET_REFUND`, `VARIANCE_NO_DOCUMENT` |
| Zahlung       | `PAYMENT_RECEIVED`, `PAYMENT_REFUNDED`, `PAYMENT_DERIVED`                                                                                                                    |
| Kasse         | `POS_SALE`, `POS_RETURN`, `POS_DISCOUNT`, `POS_DIRECT_MONEY`, `DEPOSIT_ISSUED`, `DEPOSIT_RETURNED`, `DEPOSIT_MEMO`, `TIP`, `TECHNICAL`                                       |
| Guthaben      | `CREDIT_TOPUP_POS`, `CREDIT_PRELOAD_ONLINE`, `CREDIT_PRELOAD_TICKET`, `CREDIT_GIFT_AT_ENTRY`, `CREDIT_API_CORRECTION`, `CREDIT_TRANSFER`, `CREDIT_RESTORE`, `CREDIT_PAYOUT`  |
| Sonstige      | `VOUCHER_SOLD`, `DONATION`                                                                                                                                                   |

### 4.15 Guthabenbrücke und offenes Guthaben

```sql
-- Guthabenwirkung aus Sicht des Chips, Zufluss positiv, getrennt für real und Geschenk
real_delta := - i.item_real_credits_gross;
gift_delta := - i.item_gift_credits_gross;
-- Offenes Guthaben einer Session zum Stichtag = Σ delta aller Positionen mit Status Ok oder Refunded
--   und transaction_at <= as_of (Verkauf, Pfand, Trinkgeld, Rabatt, Rückgabe, Aufladung, Wertaktivierung,
--   Einlassguthaben, Korrektur, Umbuchung, Chiptausch, Auszahlung)
-- Offenes Guthaben der Edition = Σ über alle Sessions (Bestand in 50090, nie über Tage summiert)
```

- **Referenz zum Stichtag 28.09.2026 (Tor R-GET-01, Toleranz 0,00):**

  | Projekt | Offen real | Offen Geschenk |
  | ------- | ---------- | -------------- |
  | OB25    | 85.680,99  | 23.423,40      |
  | OB26    | 73.084,77  | 25.886,30      |

- In OB26 laufen noch Auszahlungen. Der Wert gilt deshalb nur zum Stichtag. Im Betrieb vergleicht das Tor die Summe der Flüsse mit den Kontrollsummen 50074 desselben Laufs, nicht mit einer festen Zahl.
- Sessions mit negativem Real-Saldo (OB25 5, OB26 9) kommen auf die Prüfliste. Negative Geschenksalden gibt es nicht.
- Die Werte des Datenprofils (94.965 und 84.870) beruhten auf einer anderen Formel und gelten nicht.
- **Finanzabschluss:** `ob_event.finance_close_status` wird erst `closed`, wenn R-GET-01 zum Stichtag nach der letzten Auszahlung bestanden ist. OB25 kann schließen, die letzte Auszahlung war am 29.07.2026. OB26 bleibt `payout_running`.

### 4.16 Check-in und Besuch (Audit 4.9)

```sql
checked_in_tp  := t.checked_in IS TRUE;                               -- ohne Zeitpunkt (checked_in_at in allen Editionen leer)
checked_in_get := EXISTS (Validierung Ok auf dem Ticket, über ticket_record_row_id aus Stufe 1 oder die primäre Zuordnung)
               OR EXISTS (AcCheck Ok auf der primären Session)
               OR EXISTS (Tag-Zuordnung Ok vom Typ TicketScan auf dem Ticket)       -- ohne Zeitpunkt
               OR EXISTS (Transaktion Ok der primären Session im Festivalzeitraum);   -- „Chip-Transaktion auf der Session“
visit_status := CASE
  WHEN cov.checkin_source = 'none' THEN 'not_determinable'                           -- OB24
  WHEN NOT is_admission_category OR NOT is_valid_ticket THEN NULL                    -- kein Besuchsobjekt
  WHEN (checked_in_tp AND 'tp_flag' = ANY (v.visit_sources))
    OR (checked_in_get AND v.visit_sources && ARRAY['get_validation','get_access_check',
                                                    'get_assignment_scan','get_chip_transaction'])
                                        THEN 'visited'
  ELSE 'not_visited' END;
visit_source := <Liste der Signale, die den Besuch begründen>;
```

- Auch Nicht-Eintrittstickets werden gescannt, zum Beispiel 10.205 Campingpässe in OB26. Besuch zählt deshalb nur auf der Eintrittskategorie.
- Alle Tag-Zuordnungen sind vom Typ `TicketScan` und haben den Status `Ok`. Sie haben keinen Zeitpunkt. Das Signal `get_assignment_scan` belegt deshalb nur „Chip zugeordnet“, nicht den Tag. Für Kennzahlen je Festivaltag zählen nur Validierung, Zutrittskontrolle und Chip-Transaktion.
- Die Chip-Rolle zählt nur über die primäre Zuordnung.
- **Referenzen:** OB26 Check-in-Quote gesamt 93,8 %, Übereinstimmung TicketPAY und GET 99,9 %. OB25 92,5 % (32.218 von 34.844).

### 4.17 Klasse der Chip-Session

Der Weg ist: primäre Zuordnung → GET-Ticket → Brücke 50003 → TicketPAY-Ticket → Verkaufsart. Daraus folgt die Klasse:

| Bedingung                                                                                        | Klasse                                                                                  |
| ------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------- |
| Verkaufsart `FIRST_SALE`, `ADDON_SALE`, `BACKOFFICE_SALE`, `VOUCHER_SALE` oder `PENDING_PAYMENT` | `purchase_order`                                                                        |
| Verkaufsart `INVITATION` oder `FREE`                                                             | `invitation`                                                                            |
| übrige Verkaufsarten                                                                             | `resale_other`                                                                          |
| GET-Ticket ohne Brücke                                                                           | `get_own_ticket` (Verkaufsart `GET_OWN_TICKET`)                                         |
| Zuordnung ohne Ticket                                                                            | `no_ticket` (Crew, Akkreditierung, kein Kunde, `kpi_exclusion_reason='crew_no_ticket'`) |
| Session ohne Zuordnung                                                                           | `no_assignment`                                                                         |

Referenz: Die Klasse `purchase_order` trägt in OB25 und OB26 je 84,1 % des Kassenumsatzes.

### 4.18 Vorverkaufskurve und gleicher Stichtag

```sql
CREATE VIEW openbeatz_analytics.v_presale_curve
WITH (security_barrier = true, security_invoker = false) AS
WITH d AS (
  SELECT m.edition_event_row_id, dd.days_before_start, c.is_admission,
         sum(m.sold_ticket_count) AS sold_day, sum(m.ticket_revenue_cents) AS revenue_day_cents
  FROM openbeatz_analytics.v_item_daily_current m
  JOIN openbeatz_analytics.v_dim_edition_day dd
    ON dd.edition_event_row_id = m.edition_event_row_id AND dd.calendar_date = m.calendar_date
  JOIN openbeatz_analytics.v_dim_item_category c ON c.item_category_row_id = m.item_category_row_id
  GROUP BY 1, 2, 3)
SELECT d.*,
       sum(sold_day) OVER w AS sold_cumulative,
       sum(revenue_day_cents) OVER w AS revenue_cumulative_cents,
       CASE WHEN cov.edition_closed
            THEN sum(sold_day) OVER w / nullif(sum(sold_day) OVER (PARTITION BY d.edition_event_row_id, d.is_admission), 0)
       END AS share_of_final
FROM d
JOIN openbeatz_analytics.v_data_coverage cov ON cov.edition_event_row_id = d.edition_event_row_id
WINDOW w AS (PARTITION BY d.edition_event_row_id, d.is_admission ORDER BY d.days_before_start DESC);
```

- „Gleicher Stichtag“ heißt: derselbe `days_before_start` in Edition N und N−1.
- **Referenz (298 Tage vor Beginn, Tickets nach Audit 4.2):**
  - OB27: 17.142 verkaufte Tickets aller Kategorien mit 2,26 Millionen Euro Ticketumsatz, davon 11.836 Eintrittstickets nach Namensregel.
  - OB26 zum gleichen Zeitpunkt: 13.227 Tickets mit 1,84 Millionen Euro, davon 8.886 Eintrittstickets nach Namensregel.
  - Der Euro-Wert gilt für alle Kategorien, nicht nur für den Eintritt.
- **Anteil bis zum Festival (Referenz):**

  | Edition | 6 Monate vorher | 3 Monate vorher | 1 Monat vorher | vor Festivaltag 1 |
  | ------- | --------------- | --------------- | -------------- | ----------------- |
  | OB26    | 42,5 %          | 62,9 %          | 80,0 %         | 96,5 %            |

### 4.19 Preisstufe, Frühbucher, Gruppenbesteller

```sql
price_tier_no, price_tier_denominator := aus Preisphase 50043 beziehungsweise Verkaufspreis 50041 (nicht aus dem Namen)
price_tier_relative := price_tier_no::numeric / nullif(price_tier_denominator, 0);   -- Nenner wechseln je Edition
early_bird := (days_after_presale_start <= v.early_bird_days_after_presale_start AND NOT cov.left_censored)
              OR price_tier_relative <= v.early_bird_max_price_tier_relative;        -- OB22 nur über die Preisstufe
max_admission_per_order := max(count(*) FILTER (WHERE is_sold AND is_admission)) je Hauptauftrag;
group_buyer := max_admission_per_order >= v.group_min_tickets;                        -- nur Eintrittstickets
```

Bis 50043 befüllt ist, wird die Preisstufe aus dem Produktnamen nur als Prüfabgleich gezeigt. Die Abdeckung liegt je Edition zwischen 39 % und 90 %.

### 4.20 Aggregat (Beispiel 50085)

```sql
INSERT INTO openbeatz_analytics.ob_item_daily_metric (
  tenant_key, calc_run_row_id, calc_version_code, edition_event_row_id, calendar_date,
  item_row_id, item_variant_row_id, item_category_row_id, channel_code, sale_kind_code,
  payment_method_code, price_phase_row_id, issue_type_code,
  sold_ticket_count, ticket_revenue_cents, customer_fee_cents, discount_cents,
  valid_ticket_issued_count, invitation_count, free_count,
  ticket_cancelled_deactivated_count, ticket_cancelled_refunded_count,
  transferred_out_count, transferred_in_count)
SELECT f.tenant_key, p_run, f.calc_version_code, f.edition_event_row_id, f.calendar_date,
       f.item_row_id, f.item_variant_row_id, f.item_category_row_id, f.channel_code, f.sale_kind_code,
       f.payment_method_code, f.price_phase_row_id, f.issue_type_code,
       count(*) FILTER (WHERE f.is_sold),
       sum(f.ticket_revenue_cents),
       sum(f.customer_fee_cents) FILTER (WHERE f.is_sold),
       sum(f.discount_cents) FILTER (WHERE f.is_sold),
       count(*) FILTER (WHERE f.is_valid_ticket),
       count(*) FILTER (WHERE f.is_invitation),
       count(*) FILTER (WHERE f.is_free),
       count(*) FILTER (WHERE f.ticket_cancel_kind = 'deactivated'),
       count(*) FILTER (WHERE f.ticket_cancel_kind = 'refunded'),
       count(*) FILTER (WHERE f.transfer_out_kind IS NOT NULL),
       count(*) FILTER (WHERE f.transfer_in_kind IS NOT NULL)
FROM openbeatz_analytics.ob_fact_ticket_line f          -- Stand des Laufs, nicht die veröffentlichte Sicht
WHERE f.calc_run_row_id = p_run AND f.edition_event_row_id = p_edition AND NOT f.is_excluded
GROUP BY f.tenant_key, f.calc_version_code, f.edition_event_row_id, f.calendar_date,
         f.item_row_id, f.item_variant_row_id, f.item_category_row_id, f.channel_code, f.sale_kind_code,
         f.payment_method_code, f.price_phase_row_id, f.issue_type_code;
```

- `valid_ticket_issued_count` ist ein Zugang an dem Tag, an dem das Ticket angelegt wurde.
- Der Bestand gültiger Berechtigungen zum Stichtag steht nur in 50090.

### 4.21 Kundenzuordnung 50092 (erst nach T-34)

```sql
INSERT INTO openbeatz_analytics.ob_observation_customer_map (
  tenant_key, calc_run_row_id, observation_row_id, source_record_row_id, role, edition_event_row_id,
  cluster_row_id, cluster_generation, customer_row_id, resolved_customer_row_id, verification,
  verification_rank, map_method)
SELECT DISTINCT ON (x.source_record_row_id, x.role)
       x.tenant_key, p_run, x.observation_row_id, x.source_record_row_id, x.role, x.edition_event_row_id,
       x.cluster_row_id, x.cluster_generation, x.customer_row_id, x.resolved_customer_row_id, x.verification,
       CASE x.verification WHEN 'rule_verified' THEN 1 WHEN 'manual_verified' THEN 2 WHEN 'sso_verified' THEN 3 END,
       x.map_method
FROM (
  SELECT o.tenant_key, o.row_id AS observation_row_id, o.source_record_row_id, o.role, o.event_row_id AS edition_event_row_id,
         cl.row_id AS cluster_row_id, cl.generation AS cluster_generation, cl.customer_row_id,
         r.resolved_customer_row_id, cl.verification, 'cluster'::text AS map_method, 2 AS precedence
  FROM openbeatz_identity.ob_identity_observation o
  JOIN openbeatz_identity.ob_identity_cluster_member m
    ON m.tenant_key = o.tenant_key AND m.observation_row_id = o.row_id AND m.status = 'active'
  JOIN openbeatz_identity.ob_identity_cluster cl
    ON cl.tenant_key = m.tenant_key AND cl.row_id = m.cluster_row_id AND cl.retired_in_run_row_id IS NULL
  JOIN openbeatz_analytics.v_openbeatz_customer_resolved r
    ON r.tenant_key = cl.tenant_key AND r.customer_row_id = cl.customer_row_id
  JOIN openbeatz.ob_customer c
    ON c.tenant_key = r.tenant_key AND c.row_id = r.resolved_customer_row_id
  WHERE o.status = 'active'                          -- 'erased' und 'superseded' fallen heraus
    AND c.status <> 'merged' AND NOT c.privacy_blocked
  UNION ALL
  SELECT l.tenant_key, NULL::uuid, l.source_record_row_id, l.identity_role, sr_ev.event_row_id,
         NULL::uuid, NULL::integer, l.customer_row_id, r.resolved_customer_row_id, 'manual_verified', 'manual_link', 1
  FROM openbeatz_link.ob_customer_source_link l
  JOIN openbeatz_analytics.v_openbeatz_customer_resolved r
    ON r.tenant_key = l.tenant_key AND r.customer_row_id = l.customer_row_id
  JOIN openbeatz.ob_customer c ON c.tenant_key = r.tenant_key AND c.row_id = r.resolved_customer_row_id
  LEFT JOIN openbeatz_analytics.v_source_record_edition sr_ev
    ON sr_ev.tenant_key = l.tenant_key AND sr_ev.source_record_row_id = l.source_record_row_id
  WHERE l.link_status = 'active' AND l.link_method = 'manual_verified'
    AND l.identity_role IS NOT NULL                  -- ohne Rolle: Prüfposten, keine Zuordnung
    AND NOT c.privacy_blocked
    AND NOT EXISTS (SELECT 1 FROM openbeatz_identity.ob_identity_observation e
                    WHERE e.tenant_key = l.tenant_key AND e.source_record_row_id = l.source_record_row_id
                      AND e.role = l.identity_role AND e.status = 'erased')
) x
ORDER BY x.source_record_row_id, x.role, x.precedence;   -- manuelle Verknüpfung gewinnt
```

- Widersprechen sich die manuelle Verknüpfung und der Cluster, weil sie verschiedene aufgelöste Kunden liefern, schreibt der Job einen Prüfposten und zählt ihn in Tor Q-28.
- `v_source_record_edition` (0012) bildet einen Herkunftsdatensatz auf seine Edition ab.
- Der Kundenstatus kennt nach 0006 nur `active`, `inactive`, `archived` und `merged`. `erased` ist ein Status der Beobachtung, nicht des Kunden. Gesperrt wird deshalb über den Beobachtungsstatus und `privacy_blocked`.
- Der Job bricht mit `error_code = 'identity_not_published'` ab, wenn kein veröffentlichter Identitätslauf über alle Editionen existiert (Tor Q-20).

### 4.22 Zurechnung und Kunde je Edition (50016, 50017)

```sql
-- Schritt 1: Zurechnung der Lebenslaufposten (im Job als temporäre Tabelle materialisiert)
CREATE TEMP TABLE lc_attr ON COMMIT DROP AS
WITH a AS (
  SELECT e.*, m1.resolved_customer_row_id AS c1, m2.resolved_customer_row_id AS c2,
         m1.verification_rank AS v1, m2.verification_rank AS v2
  FROM openbeatz_analytics.ob_lifecycle_entry e
  LEFT JOIN openbeatz_analytics.ob_observation_customer_map m1
    ON m1.tenant_key = e.tenant_key AND m1.calc_run_row_id = :map_run
   AND m1.source_record_row_id = e.anchor_source_record_row_id AND m1.role = e.anchor_role
  LEFT JOIN openbeatz_analytics.ob_observation_customer_map m2
    ON m2.tenant_key = e.tenant_key AND m2.calc_run_row_id = :map_run
   AND m2.source_record_row_id = e.secondary_anchor_source_record_row_id AND m2.role = e.secondary_anchor_role
  WHERE e.calc_run_row_id = :lifecycle_run)
SELECT a.*, leg.customer_row_id, leg.attribution_leg, leg.verification_rank
FROM a
JOIN openbeatz.ob_lifecycle_event_type et
  ON et.tenant_key = a.tenant_key AND et.event_type_code = a.event_type_code
CROSS JOIN LATERAL (
  SELECT a.c1, 1, a.v1 WHERE a.c1 IS NOT NULL
  UNION ALL
  SELECT a.c2, 2, a.v2 WHERE a.c2 IS NOT NULL
     AND ((et.attribution_mode = 'first_resolvable' AND a.c1 IS NULL)
       OR (et.attribution_mode = 'all_distinct' AND a.c2 IS DISTINCT FROM a.c1))
  UNION ALL
  SELECT NULL::uuid, 0, NULL::smallint WHERE a.c1 IS NULL
     AND (a.c2 IS NULL OR et.attribution_mode = 'single')          -- nicht zugeordnet, bleibt für die Bilanz
) AS leg(customer_row_id, attribution_leg, verification_rank);

-- Schritt 2: Kunde je Edition
INSERT INTO openbeatz_analytics.ob_customer_event_stat (tenant_key, calc_run_row_id, customer_row_id, edition_event_row_id, ...)
SELECT l.tenant_key, :run, l.customer_row_id, l.edition_event_row_id,
  bool_or(l.anchor_role = 'buyer' AND l.attribution_leg = 1)                               AS is_buyer,
  bool_or(l.anchor_role IN ('holder','get_holder') AND l.attribution_leg = 1)              AS is_holder,
  bool_or(l.event_type_code LIKE 'CHIP%')                                                  AS is_chip_user,
  coalesce(sum(l.order_delta), 0)                                                          AS orders_count,
  coalesce(sum(l.sold_ticket_delta), 0)                                                    AS tickets_bought,   -- nur TICKET_SOLD, TICKET_CANCELLED
  coalesce(sum(l.sold_ticket_delta) FILTER (WHERE l.is_admission), 0)                      AS admission_tickets_bought,
  coalesce(sum(l.sold_ticket_delta) FILTER (WHERE NOT l.is_admission), 0)                  AS addon_tickets_bought,
  coalesce(sum(l.quantity) FILTER (WHERE l.event_type_code IN ('INVITATION_RECEIVED','FREE_TICKET_RECEIVED')), 0) AS guest_tickets,
  coalesce(sum(l.ticket_revenue_cents), 0)                                                 AS ticket_net_cents,
  sum(l.customer_fee_cents)                                                                AS customer_fee_cents,   -- leer vor Stufe 1
  sum(l.discount_cents)                                                                    AS discount_cents,
  coalesce(sum(l.resale_volume_cents), 0)                                                  AS resale_volume_bought_cents,
  coalesce(sum(l.repersonalization_fee_cents), 0)                                          AS repersonalization_fee_cents,
  coalesce(sum(l.sold_ticket_delta), 0) > 0                                                AS purchased,
  coalesce(sum(l.entitlement_delta) FILTER (WHERE l.is_admission), 0) > 0                  AS participated,
  min(l.occurred_on) FILTER (WHERE l.event_type_code = 'CHECK_IN')                         AS first_checkin_date,
  count(DISTINCT l.business_date) FILTER (WHERE l.event_type_code = 'PRESENCE_DAY')        AS days_present_count,
  min(l.price_tier_relative) FILTER (WHERE l.event_type_code = 'TICKET_SOLD' AND l.is_admission) AS relative_price_tier_min,
  sum(l.credits_real) FILTER (WHERE l.event_type_code IN ('CHIP_PURCHASE','CHIP_PURCHASE_RETURN')) AS cashless_spend_credits_real,
  sum(l.credits_gift) FILTER (WHERE l.event_type_code IN ('CHIP_PURCHASE','CHIP_PURCHASE_RETURN')) AS cashless_spend_credits_gift,
  sum(l.amount_cents_normalized) FILTER (WHERE l.event_type_code IN ('CHIP_PURCHASE','CHIP_PURCHASE_RETURN')) AS cashless_revenue_cents,
  sum(l.credits_real + l.credits_gift) FILTER (WHERE l.event_type_code = 'CHIP_DEPOSIT')   AS deposit_net_credits,
  sum(l.credits_real + l.credits_gift) FILTER (WHERE l.event_type_code = 'CHIP_TIP')       AS tip_credits,
  sum(l.credits_real) FILTER (WHERE l.event_type_code = 'CHIP_TOPUP')                      AS topup_real,
  sum(l.credits_real) FILTER (WHERE l.event_type_code = 'CHIP_TOPUP' AND l.topup_channel = 'online') AS topup_online_real,
  sum(l.credits_real) FILTER (WHERE l.event_type_code = 'CHIP_PAYOUT')                     AS payout_real,
  bool_or('carryover_2020' = ANY (l.quality_flags))                                        AS carryover_2020_flag,
  CASE min(l.verification_rank) WHEN 1 THEN 'rule_verified' WHEN 2 THEN 'manual_verified'
                                WHEN 3 THEN 'sso_verified' END                             AS identity_verification  -- schwächste Stufe
FROM lc_attr l
WHERE l.customer_row_id IS NOT NULL AND l.kpi_exclusion_reason IS NULL
GROUP BY l.tenant_key, l.customer_row_id, l.edition_event_row_id;
```

- **Keine Doppelzählung:** Jede Kennzahlspalte filtert auf die Ereignisarten, die die Messspalte besitzen (Abschnitt 5.3).
  - Die Credit-Spalten gehören mehreren Ereignisarten mit verschiedener Vorzeichenregel. Sie werden deshalb nur mit Filter auf die Ereignisart summiert.
  - `ORDER_PURCHASE` trägt nur `order_delta`.
  - Ticketmengen und Ticketbeträge tragen nur `TICKET_SOLD` und `TICKET_CANCELLED`.
- **Zweiter Schritt:** Danach werden diese Spalten gesetzt:
  - `visited`: leer, wenn die Edition `checkin_source='none'` hat. Sonst wahr, wenn `participated` gilt und ein `CHECK_IN` mit `checkin_delta > 0` vorliegt. In allen anderen Fällen **falsch**, auch für Käufer ohne Teilnahme. Leer darf der Wert nur bei nicht bestimmbarem Besuch sein, sonst würde 4.23 jede Edition als nicht bestimmbar werten.
  - `visit_source` aus 50069.
  - `guest_only`: Gasttickets, aber keine verkauften.
  - `cashless_only`: nur Chip-Posten.
- **50017** gruppiert zusätzlich nach `item_category_row_id` und `value_side`. `ticket` gilt für `TICKET_SOLD` und `TICKET_CANCELLED`, `cashless` für `CHIP_PURCHASE` und `CHIP_PURCHASE_RETURN` mit Erlösklasse.
- Gekaufte und gehaltene Tickets werden nie addiert. Cashless-Werte gehören dem Chip-Nutzer, Ticketwerte dem Käufer.

### 4.23 Wiederkäufer und Wiederkehrer (Audit 4.9)

```sql
WITH s AS (
  SELECT st.customer_row_id, e.edition_seq, st.edition_event_row_id,
         st.purchased, st.participated, st.visited, st.visit_source
  FROM openbeatz_analytics.v_customer_event_stat_current st
  JOIN openbeatz_analytics.v_dim_edition e
    ON e.edition_event_row_id = st.edition_event_row_id AND e.event_kind = 'festival_edition')
SELECT n.edition_event_row_id,
  count(*) FILTER (WHERE n.purchased)                                                    AS buyers,
  count(*) FILTER (WHERE n.purchased AND EXISTS (
      SELECT 1 FROM s p WHERE p.customer_row_id = n.customer_row_id
        AND p.edition_seq < n.edition_seq AND p.purchased))                              AS repeat_buyers,
  CASE WHEN cov.checkin_source = 'none' THEN NULL ELSE
  count(*) FILTER (WHERE n.visited AND EXISTS (
      SELECT 1 FROM s p WHERE p.customer_row_id = n.customer_row_id
        AND p.edition_seq < n.edition_seq AND p.participated)) END                       AS returning_visitors,
  cov.checkin_source                                                                     AS visit_source
FROM s n
JOIN openbeatz_analytics.v_data_coverage cov ON cov.edition_event_row_id = n.edition_event_row_id
GROUP BY n.edition_event_row_id, cov.checkin_source;
```

- In OB24 ist `returning_visitors` leer und erscheint als „nicht bestimmbar“. Dort wird nur die Teilnahme ausgewiesen.
- OB22 hat kein Vorjahr und ist links zensiert. Wiederkäufer sind deshalb erst ab OB23 sinnvoll.

### 4.24 Lebenslaufzustände je Edition (50094)

```sql
-- Raster: jede festival_edition ab der ersten Edition des Kunden bis zur laufenden Edition.
-- Fehlende Editionen werden mit purchased = participated = false und visited nach Datenlage ergänzt.
active := CASE v.active_definition WHEN 'buyer_or_participant' THEN purchased OR participated
                                   WHEN 'buyer_only' THEN purchased END;
bought_prev   := coalesce(lag(purchased) OVER w, false);
bought_before := coalesce(bool_or(purchased) OVER (w ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING), false);
active_prev   := coalesce(lag(active) OVER w, false);
active_before := coalesce(bool_or(active) OVER (w ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING), false);
purchase_stage_code := CASE
  WHEN NOT cov.edition_closed AND NOT purchased                          THEN 'PENDING'
  WHEN purchased AND NOT bought_before AND cov.left_censored             THEN 'NEW_CENSORED'
  WHEN purchased AND NOT bought_before                                   THEN 'NEW'
  WHEN purchased AND bought_prev                                         THEN 'RETAINED'
  WHEN purchased                                                         THEN 'REACTIVATED'
  WHEN bought_prev                                                       THEN 'LAPSED'
  WHEN bought_before                                                     THEN 'DORMANT'
END;   -- NULL: bisher nie gekauft (zum Beispiel reiner Gast)
-- participation_stage_code gleich mit participated; visit_stage_code mit visited,
-- dort 'NOT_DETERMINABLE' bei checkin_source = 'none'
guest_to_buyer       := coalesce(lag(guest_only) OVER w, false) AND purchased;
holder_to_buyer      := coalesce(lag(is_holder AND NOT purchased) OVER w, false) AND purchased;
buyer_to_holder_only := coalesce(lag(purchased) OVER w, false) AND is_holder AND NOT purchased;
WINDOW w AS (PARTITION BY customer_row_id ORDER BY edition_seq);
```

### 4.25 Aktualität, Häufigkeit, Wert und Kundenwert (50015)

```sql
CREATE FUNCTION openbeatz_analytics.ob_score_desc(v numeric, t numeric[]) RETURNS smallint
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN v IS NULL THEN NULL WHEN v >= t[1] THEN 5 WHEN v >= t[2] THEN 4
              WHEN v >= t[3] THEN 3 WHEN v >= t[4] THEN 2 ELSE 1 END::smallint $$;
CREATE FUNCTION openbeatz_analytics.ob_score_asc(v numeric, t numeric[]) RETURNS smallint
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN v IS NULL THEN NULL WHEN v <= t[1] THEN 5 WHEN v <= t[2] THEN 4
              WHEN v <= t[3] THEN 3 WHEN v <= t[4] THEN 2 ELSE 1 END::smallint $$;

recency_editions := current_edition_seq - max(edition_seq) FILTER (WHERE active);
frequency_value  := count(*) FILTER (WHERE active AND edition_seq > current_edition_seq - 5);
monetary_cents   := sum(coalesce(ticket_net_cents, 0) + coalesce(customer_fee_cents, 0)
                        + CASE WHEN v.monetary_basis = 'ticket_net_plus_cashless' AND cov.credit_normalization_verified
                               THEN coalesce(cashless_revenue_cents, 0) ELSE 0 END)
                    FILTER (WHERE edition_seq > current_edition_seq - v.monetary_window_editions);
-- cashless_revenue_cents enthält nur Real-Credits; Geschenk-Credits sind nach gift_credit_policy nie enthalten
r_score := ob_score_asc(recency_editions, v.recency_thresholds);          -- 4 Schwellen
f_score := ob_score_desc(frequency_value, v.frequency_thresholds);        -- 4 Schwellen
m_score := ob_score_desc(monetary_cents, v.monetary_thresholds_cents);    -- 4 Schwellen
rfm_code := r_score::text || f_score::text || m_score::text;              -- leer, wenn nie aktiv
rfm_segment_code := (SELECT segment_code FROM openbeatz_analytics.ob_kpi_calc_version_rfm_map m
                     WHERE m.calc_version_code = v.calc_version_code AND rfm_code ~ m.rfm_pattern
                     ORDER BY m.line_no LIMIT 1);
```

**Startwerte zur Freigabe (Frage F-K3).** Grundlage aus den Daten: Der Eintrittspreis liegt im Mittel bei 127 bis 175 Euro, die Ausgabe je Chip im Median bei 65 bis 71 Euro, der 90-Prozent-Wert bei 187 bis 207 Euro.

| Kennzahl                                    | Grenzwerte                                                          | Feld (4 Schwellen)          |
| ------------------------------------------- | ------------------------------------------------------------------- | --------------------------- |
| Aktualität in Editionen                     | 0 → 5; 1 → 4; 2 → 3; 3 → 2; ab 4 → 1                                | `{0,1,2,3}`                 |
| Häufigkeit (aktive Editionen der letzten 5) | 5 → 5; 4 → 4; 3 → 3; 2 → 2; 1 oder 0 → 1                            | `{5,4,3,2}`                 |
| Wert (3 Editionen, Cent)                    | ab 60.000 → 5; ab 35.000 → 4; ab 20.000 → 3; ab 10.000 → 2; sonst 1 | `{60000,35000,20000,10000}` |

Segmentabbildung 50049 (Startvorschlag). Die erste passende Zeile gewinnt:

| Zeile | Muster           | Segment       |
| ----- | ---------------- | ------------- |
| 1     | `5[45][45]`      | `CHAMPION`    |
| 2     | `[45][345][345]` | `LOYAL`       |
| 3     | `5[12].`         | `NEW`         |
| 4     | `3[345].`        | `AT_RISK`     |
| 5     | `2.[345]`        | `CANT_LOSE`   |
| 6     | `2..`            | `HIBERNATING` |
| 7     | `1..`            | `LOST`        |
| 8     | `...`            | `OTHER`       |

**Kundenwert:**

- **Realisiert:** `clv_realized_cents` ist die Summe über alle Editionen aus drei Teilen:
  - Ticketumsatz netto nach Storno,
  - Kundengebühr (erst nach Stufe 1 vorhanden),
  - Cashless-Umsatz in Euro (nur bei geprüfter Normalisierung).

  Nicht enthalten sind Resale-Volumen, Aufladung, Auszahlung, Pfand, Trinkgeld und Geschenk-Credits.

- **Prognose:** `clv_forecast_cents = m̄ × Σ_{k=1..H} p_s^k`.
  - `m̄` ist der Wert je aktiver Edition des Kunden.
  - `p_s` ist die gemessene Übergangsquote seines Segments von N−1 nach N, aus dem letzten vollständigen Paar (heute OB25 → OB26).
  - `H` ist `clv_horizon_editions`.
  - Es wird nicht diskontiert. Die Prognose wird immer als „Prognose“ gekennzeichnet.

**Zustand zum Stichtag (`lifecycle_stage_code`):**

| Code                 | Bedeutung                                                                                                                       |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `ACTIVE_RUNNING`     | Kauf für die laufende Edition (am Stichtag OB27)                                                                                |
| `ACTIVE_LAST`        | aktiv in der letzten abgeschlossenen Edition, noch kein Kauf für die laufende                                                   |
| `AT_RISK`            | wie `ACTIVE_LAST`, und die Wiederkaufquote desselben Zustands aus dem Vorjahr zum gleichen Relativtag ist bereits überschritten |
| `LAPSED_1`           | letzte Aktivität zwei Editionen zurück                                                                                          |
| `LAPSED_2PLUS`       | letzte Aktivität drei oder mehr Editionen zurück                                                                                |
| `GUEST_ONLY_HISTORY` | bisher nur als Gast aktiv                                                                                                       |

**Weitere Felder:**

- `preferred_*_category_code`: die Kategorie mit dem höchsten Anteil am Euro-Wert der letzten 3 Editionen, bei Gleichstand nach Menge. Cashless wird nur über kanonische Kategorien bestimmt, weil 54 von 556 Artikeln die Warengruppe gewechselt haben.
- `topup_online_share_pct`: Onlineanteil der Aufladungen.
- `payout_share_pct`: Auszahlung geteilt durch Aufladung.

### 4.26 Kohorten (50095)

```sql
WITH s AS (SELECT * FROM openbeatz_analytics.ob_customer_event_stat_run(:run)),
f AS (
  SELECT customer_row_id,
         min(edition_seq) FILTER (WHERE CASE :basis WHEN 'any' THEN purchased OR participated
                                                    WHEN 'buyer' THEN purchased
                                                    WHEN 'participant' THEN participated END) AS cohort_seq
  FROM s GROUP BY 1),
size AS (SELECT cohort_seq, count(*) AS customers_in_cohort FROM f WHERE cohort_seq IS NOT NULL GROUP BY 1),
grid AS (SELECT sz.cohort_seq, e.edition_seq, e.edition_event_row_id, sz.customers_in_cohort
         FROM size sz JOIN openbeatz_analytics.v_dim_edition e
           ON e.event_kind = 'festival_edition' AND e.edition_seq >= sz.cohort_seq)
SELECT :run, :basis, g.cohort_seq, g.edition_seq,
       g.customers_in_cohort,                                                    -- ganze Kohorte, nicht nur Aktive
       count(DISTINCT s.customer_row_id) FILTER (WHERE s.purchased OR s.participated) AS active_customers,
       count(DISTINCT s.customer_row_id) FILTER (WHERE s.purchased)             AS buyers,
       count(DISTINCT s.customer_row_id) FILTER (WHERE s.participated)          AS participants,
       CASE WHEN cov.checkin_source = 'none' THEN NULL
            ELSE count(DISTINCT s.customer_row_id) FILTER (WHERE s.visited) END  AS visitors,
       coalesce(sum(s.ticket_net_cents), 0), sum(s.cashless_revenue_cents)
FROM grid g
JOIN openbeatz_analytics.v_data_coverage cov ON cov.edition_event_row_id = g.edition_event_row_id
LEFT JOIN f ON f.cohort_seq = g.cohort_seq
LEFT JOIN s ON s.customer_row_id = f.customer_row_id AND s.edition_seq = g.edition_seq
GROUP BY g.cohort_seq, g.edition_seq, g.customers_in_cohort, cov.checkin_source;
-- suppressed_mask: jede Zählzelle < v.min_cell_size wird unterdrückt, dazu Sekundärunterdrückung nach E-12
```

Die Kohorte OB22 enthält Umtauschkäufer aus 2020. Sie wird zusätzlich mit `carryover_2020_flag = false` ausgewiesen.

---

## 5. Kunden-Lebenslauf

### 5.1 Grundsätze

1. **Ein Lebenslauf ist eine Folge von Posten je Rollenanker, nicht je Kunde.** Der Anker ist Herkunftsdatensatz plus Rolle. Die Identitätsspezifikation garantiert höchstens eine aktive Beobachtung je Mandant, Herkunftsdatensatz und Rolle (eindeutiger Index `ob_active_identity_observation_unique`). Den Kunden bestimmt erst die Zuordnung 50092 in jedem Lauf.
2. **Posten entstehen aus den Fakten desselben Veröffentlichungsstands** (Job `lifecycle_project`), nie direkt aus den Quell-Stores. Ab 0018 entstehen sie aus den Belegen, mit gleicher Körnung und gleichem Herkunftsdatensatz.
3. **Posten sind an den Lauf gebunden und nur anfügbar.** Ein neuer Lauf baut die Posten einer Edition neu. Leser sehen nur den veröffentlichten Lauf. Zusammenführen, Trennen und Löschen von Kunden ändern keinen Posten.
4. **Jede Messspalte darf nur von den Ereignisarten gefüllt werden, die sie in `owned_measures` führen.** Für Ticketmengen und Ticketbeträge ist das genau ein Paar (`TICKET_SOLD` und `TICKET_CANCELLED`), für `order_delta` genau eine Ereignisart. Die Credit-Spalten füllen mehrere Cashless-Ereignisarten mit eigener Vorzeichenregel (`sign_convention`). Sie werden deshalb nur je Ereignisart summiert, nie über Ereignisarten hinweg.
5. **Vor T-34** laufen `lifecycle_project` und die Bilanzsichten schon. Alle Posten sind dann „nicht zugeordnet“. Die Summen stimmen trotzdem und werden gegen die Fakten geprüft.

### 5.2 Anker und Zurechnung

| Zurechnungsart     | Regel                                                                      | Verwendet für                                                                                                                                                |
| ------------------ | -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `single`           | Kunde des Hauptankers, sonst nicht zugeordnet                              | alle Posten mit Wert                                                                                                                                         |
| `first_resolvable` | Kunde des Hauptankers; fehlt er, der Kunde des Zweitankers                 | Check-in (Inhaber, sonst Chip-Nutzer), Weiterverkauf nach außen (Inhaber, sonst Käufer des Vorgängers)                                                       |
| `all_distinct`     | jeder verschiedene auflösbare Kunde beider Anker, je einmal; nur ohne Wert | Eintrittsberechtigung (Teilnahme heißt `holder` oder `chip_user`, Audit 4.9). `entitlement_delta` wird dabei je Kunde gezählt und ist keine erhaltene Summe. |

**Zurechnung (verbindlich):**

| Wert oder Ereignis                                         | Gehört zu                                                                                                                    |
| ---------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Ticketwert, Kundengebühr, Rabatt, Zahlart, Kanal, Kampagne | Käufer. Beim Nachkauf ist das der Käufer des Elternauftrags (`addon_attribution`).                                           |
| Resale-Volumen                                             | Zweitkäufer (eigene Betragsart, nie Ticketumsatz)                                                                            |
| Umpersonalisierungsgebühr                                  | Käufer des Gebührenauftrags                                                                                                  |
| Personalisierung, gehaltenes Ticket                        | Inhaber (nur bei `personalize = true` und `personalize_status` in `PERSONALIZED_STATUSES`, heute `closed` und `auto_closed`) |
| Weiterverkauf und Umpersonalisierung nach außen            | Inhaber des Vorgängers, sonst dessen Käufer                                                                                  |
| Weiterverkauf und Umpersonalisierung nach innen            | Inhaber des Nachfolgers                                                                                                      |
| Eintrittsberechtigung                                      | Inhaber und Chip-Nutzer der primären Zuordnung                                                                               |
| Check-in                                                   | Inhaber, sonst Chip-Nutzer                                                                                                   |
| Cashless, Anwesenheitstage, Chiptausch                     | Chip-Nutzer der primären Zuordnung                                                                                           |

**Kein Kunde.** Die Posten werden trotzdem geschrieben, damit die Summen stimmen:

| Fall                                        | Kennzeichnung                             |
| ------------------------------------------- | ----------------------------------------- |
| Crew- und Akkreditierungs-Chips ohne Ticket | `kpi_exclusion_reason = 'crew_no_ticket'` |
| Kategorie `ERL-EIN-AKK`                     | `kpi_exclusion_reason = 'accreditation'`  |
| Session ohne Zuordnung                      | `unattributed_reason = 'no_assignment'`   |
| Direktzahlung ohne Chip                     | `unattributed_reason = 'no_session'`      |
| Testevent 108756                            | kein Posten, nur gezählt                  |

### 5.3 Ereigniskatalog (Startbelegung 50091)

| Code                                          | Phase       | Rolle / Zurechnung                                    | Quelle (Fakt) | Definition                                                                                                                                                                         | Messspalten (`owned_measures`) und Vorzeichen                                                                                                                       |
| --------------------------------------------- | ----------- | ----------------------------------------------------- | ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ORDER_PURCHASE`                              | Kauf        | buyer / single                                        | 50076         | Hauptauftrag: `order_class='sale'`, Kanal `shop` oder `manager`, mindestens ein verkauftes Ticket (`is_main_order`)                                                                | `order_delta`                                                                                                                                                       |
| `ADDON_PURCHASE`                              | Kauf        | buyer des Elternauftrags / single                     | 50076         | Nachkauf mit aufgelöstem Elternauftrag                                                                                                                                             | – (nur Ereignis)                                                                                                                                                    |
| `TICKET_SOLD`                                 | Kauf        | buyer (beim Nachkauf: Elternauftrag) / single         | 50077         | `was_sold_origin`                                                                                                                                                                  | `sold_ticket_delta = +1`, `ticket_revenue_cents = origin_revenue_cents`, `customer_fee_cents = origin_customer_fee_cents`, `discount_cents = origin_discount_cents` |
| `TICKET_CANCELLED`                            | Nachverkauf | wie `TICKET_SOLD` / single, Gegenposten               | 50077         | `was_sold_origin` und Status `deactivated` oder `refunded`                                                                                                                         | dieselben Spalten negiert, dazu `refund_cents` (nur bei `refunded`)                                                                                                 |
| `ORDER_CANCELLED`                             | Nachverkauf | buyer / single                                        | 50076         | Auftrag `refunded` oder `chargeback_settled`                                                                                                                                       | – (nur Ereignis; die Tickets des Auftrags waren nie verkauft)                                                                                                       |
| `INVITATION_RECEIVED`                         | Kauf        | buyer des Einladungsauftrags / single                 | 50077         | Verkaufsart `INVITATION`                                                                                                                                                           | `quantity`                                                                                                                                                          |
| `FREE_TICKET_RECEIVED`                        | Kauf        | buyer / single                                        | 50077         | Verkaufsart `FREE`                                                                                                                                                                 | `quantity`                                                                                                                                                          |
| `RESALE_PURCHASE`                             | Nachverkauf | buyer (Zweitkäufer) / single                          | 50076         | Kanal `resale_payment`, `order_class='sale'`                                                                                                                                       | `resale_volume_cents`                                                                                                                                               |
| `RESALE_OUT`                                  | Besitz      | holder des Vorgängers, sonst buyer / first_resolvable | 50077         | Vorgängerstatus `sold`                                                                                                                                                             | –                                                                                                                                                                   |
| `RESALE_IN`                                   | Besitz      | holder des Nachfolgers / single                       | 50077         | Verkaufsart `RESALE_SUCCESSOR`                                                                                                                                                     | –                                                                                                                                                                   |
| `REPERSONALIZATION_FEE`                       | Nachverkauf | buyer des Gebührenauftrags / single                   | 50076         | Kanal `personalization_payment`, `order_class='sale'`                                                                                                                              | `repersonalization_fee_cents`                                                                                                                                       |
| `REPERSONALIZED_OUT` / `REPERSONALIZED_IN`    | Besitz      | holder Vorgänger / Nachfolger                         | 50077         | Audit 4.6, nach Stufe 1                                                                                                                                                            | –                                                                                                                                                                   |
| `PERSONALIZED`                                | Besitz      | holder / single                                       | 50077         | `holder_role_eligible`                                                                                                                                                             | –                                                                                                                                                                   |
| `ENTITLEMENT_GRANTED` / `ENTITLEMENT_REVOKED` | Teilnahme   | holder und chip_user / all_distinct                   | 50083         | gültige Eintrittsberechtigung; Widerruf bei Storno oder GET-Stornierung                                                                                                            | `entitlement_delta` ±1 (Zählung, nicht erhalten)                                                                                                                    |
| `CHECK_IN`                                    | Besuch      | holder, sonst chip_user / first_resolvable            | 50082, 50083  | nur Eintrittskategorie; ein Posten je Berechtigung und Geschäftstag. Bei `tp_flag` und `get_assignment_scan` ohne Zeitpunkt nur einer je Berechtigung mit Qualität `edition_only`. | `checkin_delta = 1`                                                                                                                                                 |
| `PRESENCE_DAY`                                | Besuch      | chip_user / single                                    | 50084         | mindestens eine Transaktion `Ok` je Session und Geschäftstag                                                                                                                       | –                                                                                                                                                                   |
| `CHIP_ACTIVATED`                              | Cashless    | chip_user / single                                    | 50084         | erste primäre Zuordnung der Session                                                                                                                                                | –                                                                                                                                                                   |
| `CHIP_TOPUP`                                  | Cashless    | chip_user / single                                    | 50081         | `topup_pos`, `preload_online`, `preload_ticket` (Kanal in `topup_channel`)                                                                                                         | `credits_real`, `credits_gift`, `direct_money_cents`; Vorzeichen `inflow_positive`                                                                                  |
| `CHIP_GIFT_AT_ENTRY`                          | Cashless    | chip_user / single                                    | 50081         | `gift_at_entry`                                                                                                                                                                    | `credits_real`, `credits_gift`; `inflow_positive`                                                                                                                   |
| `CHIP_ADJUSTMENT`                             | Cashless    | chip_user / single                                    | 50081         | `api_correction`, `money_transfer`, `restore_out`, `restore_in`                                                                                                                    | `credits_real`, `credits_gift`; `inflow_positive`                                                                                                                   |
| `CHIP_PURCHASE`                               | Cashless    | chip_user / single                                    | 50080         | `POS_SALE` und `POS_DISCOUNT` aus `Pos` mit Status `Ok` oder `Refunded`; verdichtet je Session × Geschäftstag × Kategorie                                                          | `quantity`, `credits_real`, `credits_gift`, `amount_cents_normalized`, `direct_money_cents`; `charge_positive`                                                      |
| `CHIP_PURCHASE_RETURN`                        | Cashless    | chip_user / single, Gegenposten                       | 50080         | `PosRefund` mit Status `Ok`, Betragsart `POS_RETURN`                                                                                                                               | dieselben Spalten negativ; `charge_positive`                                                                                                                        |
| `CHIP_DEPOSIT`                                | Cashless    | chip_user / single                                    | 50080         | `DEPOSIT_ISSUED` und `DEPOSIT_RETURNED`, Saldo je Session × Geschäftstag; `DEPOSIT_MEMO` nie                                                                                       | `credits_real`, `credits_gift` (kein Umsatz); `charge_positive`                                                                                                     |
| `CHIP_TIP`                                    | Cashless    | chip_user / single                                    | 50080         | `TIP`                                                                                                                                                                              | `credits_real`, `credits_gift` (kein Umsatz); `charge_positive`                                                                                                     |
| `CHIP_PAYOUT`                                 | Cashless    | chip_user / single                                    | 50081         | `payout_online`                                                                                                                                                                    | `credits_real`, `credits_gift`, `direct_money_cents` als ausgezahlter Betrag; `charge_positive`                                                                     |
| `CHIP_REPLACED`                               | Cashless    | chip_user / single                                    | 50084         | Chiptausch (OB25 360, OB26 283)                                                                                                                                                    | –                                                                                                                                                                   |

- **Mengengerüst:** ungefähr 1,7 Millionen Posten je Version und Lauf. TicketPAY liefert ungefähr 0,8 Millionen, GET je Projekt ungefähr 0,4 Millionen.
- **Verdichtung:** Die Chip-Käufe fassen sich in OB26 von 880.566 Positionen auf 265.586 Kombinationen zusammen, in OB25 von 691.461 auf 217.185.
- **Zur Rückgabe:** Ein `Pos`-Vorgang mit Status `Refunded` ist ein Verkauf und zählt unter `CHIP_PURCHASE`. Sein Gegenposten ist der zugehörige `PosRefund` mit Status `Ok`. Beide heben sich exakt auf.

### 5.4 Quellen und Reihenfolge

Innerhalb einer Edition wird der Lebenslauf so sortiert: zuerst nach `occurred_on`, dann nach `occurred_at` (falls `exact`), dann nach `sequence_rank` der Ereignisart.

| Rang | Ereignisarten                     |
| ---- | --------------------------------- |
| 1    | Kauf, Einladung, Freiticket       |
| 2    | Personalisierung                  |
| 3    | Berechtigung                      |
| 4    | Weiterverkauf, Umpersonalisierung |
| 5    | Storno                            |
| 6    | Chip-Aktivierung                  |
| 7    | Aufladung                         |
| 8    | Check-in                          |
| 9    | Anwesenheitstag                   |
| 10   | Chip-Kauf, Pfand, Trinkgeld       |
| 11   | Chiptausch                        |
| 12   | Auszahlung                        |

Die Editionen folgen `edition_seq` der `festival_edition`: OB22 = 1 bis OB27 = 6.

| Quelle                          | Editionen                | Einschränkung                                              |
| ------------------------------- | ------------------------ | ---------------------------------------------------------- |
| TicketPAY-Aufträge und -Tickets | OB22 bis OB27            | Statuswechsel nur mit dem Zeitpunkt der letzten Änderung   |
| TicketPAY-Zahlungen             | OB26 ab 04.12.2025, OB27 | davor kommt die Zahlart nur aus dem Auftragsfeld (Stufe 1) |
| TicketPAY-Check-in-Kennzeichen  | OB22, OB23, OB26         | ohne Zeitpunkt                                             |
| GET-Kasse, Guthaben, Einlass    | OB25, OB26               | Tag-Zuordnungen ohne Zeitpunkt                             |
| Nachfolgerlinie                 | alle, nach Stufe 1       | vorher nur Aggregate                                       |

### 5.5 Zeitqualität

| Qualität                 | Bedeutung                     | Beispiele                                                                                                                                                                      |
| ------------------------ | ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `exact`                  | echter Zeitpunkt              | Auftragsanlage, Ticketanlage, GET-Transaktion, Nachfolgeranlage ab Stufe 1                                                                                                     |
| `derived_from_successor` | aus dem Nachfolger abgeleitet | Weiterverkauf und Umpersonalisierung nach außen, ab Stufe 1                                                                                                                    |
| `last_update_proxy`      | letzte Änderung als Näherung  | Storno und Statuswechsel. In `tp_source_revision` ist `changed_fields` leer. Betroffen sind 11.119 Tickets mit Status `sold`, `repersonalized`, `refunded` oder `deactivated`. |
| `edition_only`           | nur die Edition bekannt       | TicketPAY-Check-in (`checked_in_at` leer) und GET-Tag-Zuordnung (`source_created_at` leer); ersatzweise gilt der erste Festivaltag                                             |

### 5.6 Zustände

- **Je Edition (50094):** Kauf, Teilnahme und Besuch werden getrennt geführt. Die Codes sind `NEW`, `NEW_CENSORED`, `RETAINED`, `REACTIVATED`, `LAPSED`, `DORMANT`, `PENDING` und `NOT_DETERMINABLE` (Regeln in 4.24). Dazu kommen die Übergangskennzeichen `guest_to_buyer`, `holder_to_buyer`, `buyer_to_holder_only`, `resale_seller` und `repersonalized_out`.
- **Zum Stichtag (50015):** `ACTIVE_RUNNING`, `ACTIVE_LAST`, `AT_RISK`, `LAPSED_1`, `LAPSED_2PLUS`, `GUEST_ONLY_HISTORY` (4.25).
- **Einschränkungen:**
  - OB22 ist links zensiert und enthält den Übertrag 2020.
  - OB24 kennt nur Teilnahme, keinen Besuch.
  - Cashless gibt es nur für OB25 und OB26.
  - OB27 hat den Zustand `PENDING`, bis das Festival abgeschlossen ist.

### 5.7 Beispiel-Darstellung (maskiert)

Im Bericht erscheinen nur **Muster**, nie echte Einzelverläufe.

- **Musterzeichen je Edition:**

  | Zeichen | Bedeutung                       |
  | ------- | ------------------------------- |
  | K       | Käufer eines verkauften Tickets |
  | G       | Gast                            |
  | M       | Inhaber ohne eigenen Kauf       |
  | B       | Besuch                          |
  | C       | Chip mit Kauf                   |
  | –       | keine Aktivität                 |
  | ?       | nicht bestimmbar                |

- **Ausgabe:** nur Muster, die mindestens `min_pattern_size` Kunden teilen (Vorgabe 10). Ausgeschlossen sind Kunden mit Altersband unter 18, Kunden ohne Altersband, Kunden mit Widerspruch gegen Profiling und Kunden mit `privacy_blocked`.
- **Werte:** Median der Gruppe. Beträge werden auf 10 Euro gerundet, Zeitpunkte als ganze Wochen vor Festivalbeginn angegeben.
- **Beschriftung:** „Muster, keine reale Person“.

Darstellung (Aufbau; die Zahlen sind Platzhalter, keine Messwerte):

| Muster (OB22 · OB23 · OB24 · OB25 · OB26 · OB27) | Anzahl Kunden           | Median Ticketwert je Edition | Median Cashless je Festivaltag | Kaufzeitpunkt (Median) |
| ------------------------------------------------ | ----------------------- | ---------------------------- | ------------------------------ | ---------------------- |
| `– · K B · K ? · K B C · K B C · K`              | ≥ 10, sonst unterdrückt | gerundet auf 10 Euro         | gerundet auf 10 Euro           | Wochen vor Beginn      |
| `– · – · – · G B C · K B C · –`                  | ≥ 10, sonst unterdrückt | …                            | …                              | …                      |

Zeitleiste einer synthetischen Musterperson:

```
OB23  Kauf (Woche -30) · Berechtigung · Besuch (Tageskennzeichen)
OB24  Kauf (Woche -20) · Berechtigung · Besuch nicht bestimmbar
OB25  Kauf (Woche -26) · Chip aktiviert · Aufladung online · Chip-Käufe an 3 Geschäftstagen · Auszahlung
OB26  Kauf (Woche -48) · Chip aktiviert · Chip-Käufe an 3 Geschäftstagen
OB27  Kauf (Woche -52) · Zustand ACTIVE_RUNNING
      Muster, keine reale Person. Werte sind Mediane einer Gruppe von mindestens 10 Kunden.
```

### 5.8 Datenschutz im Lebenslauf

1. **Zwecke (50005, Startbelegung zur Freigabe):**

   | Zweck            | Rechtsgrundlage                                                                    | Profiling | Verwendung                                                          |
   | ---------------- | ---------------------------------------------------------------------------------- | --------- | ------------------------------------------------------------------- |
   | `FIN_RECON`      | rechtliche Pflicht                                                                 | nein      | Beträge, Abgleich                                                   |
   | `ANALYTICS_AGG`  | berechtigtes Interesse (Freigabe durch den Datenschutz, Voraussetzung nach E-10 a) | nein      | Posten, 50092, 50016, 50017, 50094, 50095; Ausgabe nur als Aggregat |
   | `MKT_SEGMENT`    | offen (F-P1)                                                                       | ja        | 50015, 50050 bis 50052                                              |
   | `SUPPORT`        | Vertrag                                                                            | nein      | Einzelsicht über die Funktion `customer_lifecycle`                  |
   | `PRIVACY_ACCESS` | rechtliche Pflicht                                                                 | nein      | Auskunft nach Artikel 15 der Datenschutz-Grundverordnung            |

2. **Pseudonymität:** Posten und Fakten tragen nur Herkunftsdatensätze und Codes, keinen Klartext und keinen Hashwert. Sie gelten trotzdem als personenbezogen. Deshalb gelten für sie Zeilensicherheit, eine eigene Schreibrolle, kein Leserecht auf Tabellen und Aufbewahrungsfristen.
3. **Löschung (Artikel 17), Funktion `execute_privacy_request`:**
   1. Sie ruft `openbeatz_identity.erase_customer` auf. Beobachtungen werden `erased`, Clustermitgliedschaften und Verknüpfungen `superseded`.
   2. Sie löscht die Zeilen des Kunden in 50092, 50015 bis 50017 und 50094 für alle Läufe und setzt seine Segmentposten auf `erased`. Das geschieht über einen `SECURITY DEFINER`-Pfad, den die Anfüge- und Fence-Trigger nur für diese Funktion zulassen.
   3. Sie setzt `ob_customer.privacy_blocked`.
   4. Posten und Fakten bleiben unverändert. Sie verweisen nur auf Herkunftsdatensätze, die über den Beleg ohnehin 10 Jahre aufbewahrt werden. Keine Zuordnung erreicht sie mehr, denn 50092 lässt `erased` weg, auch bei manuellen Verknüpfungen.
   5. Die Summentore bleiben gültig. Die Beträge gehen in „nicht zugeordnet“ über. Die Kohortenwerte 50095 werden im nächsten Lauf ohne den Kunden neu gebaut.
   6. 50097 erhält nur Zählwerte.
4. **Widerspruch gegen Profiling:** Der Kunde fällt aus 50015, aus allen Segmenten mit `profiling = true`, aus Musterlebensläufen, aus `v_customer_kpi_latest` und aus Einzelsichten. In anonymen Aggregaten bleibt er nur als Zählung, sofern der Datenschutz zustimmt (Frage F-10).
5. **Minderjährige:** Mit Altersband unter 16 kommt niemand in ein Marketingsegment oder einen Musterlebenslauf, bei alkoholbezogener Kommunikation gilt unter 18 (F-P4). Fehlt das Altersband bei einem Zweck mit Mindestalter oder bei Musterlebensläufen, wird die Person ausgeschlossen, nicht eingeschlossen.
6. **Aufbewahrung:**

   | Daten                              | Frist                                                |
   | ---------------------------------- | ---------------------------------------------------- |
   | 50092, 50016, 50017, 50094         | letzter Lauf plus Monatsendstände über 24 Monate     |
   | Snapshots 50015                    | letzter Snapshot plus Monatsendstände über 24 Monate |
   | Segmentposten                      | 24 Monate nach Austritt                              |
   | Fakten und Posten abgelöster Läufe | 35 Tage                                              |
   | Stufentabellen                     | bis zur Veröffentlichung                             |

---

## 6. Kennzahlen- und Segmentkatalog

### 6.1 Kennzahlen (Startbelegung 50071)

Legende der Editionsspalten:

- **ja**: bestimmbar
- **teilweise**: bestimmbar mit Einschränkung
- **nein**: nicht bestimmbar
- **–**: nicht anwendbar
- **laufend**: OB27 im Vorverkauf
- **S1**: erst nach dem Neuladen der Stufe 1
- **T-34**: erst nach der Identitätsauflösung und der Freigabe des Zwecks `ANALYTICS_AGG` (E-10 a)
- **Freigabe**: zusätzlich Version `approved` nach F-P1 (E-10 b)

| Code                                                                         | Kennzahl und Definition                                                                                            | Quelle                         | Additiv     | OB22                                                                                                       | OB23           | OB24                          | OB25                          | OB26                      | OB27      |
| ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ | ------------------------------ | ----------- | ---------------------------------------------------------------------------------------------------------- | -------------- | ----------------------------- | ----------------------------- | ------------------------- | --------- |
| `T-SOLD`, `T-REV`                                                            | verkaufte Tickets und Ticketumsatz (Audit 4.2)                                                                     | 50077, 50085                   | voll        | ja                                                                                                         | ja             | ja                            | ja                            | ja                        | laufend   |
| `T-SOLD-ADM`, `T-REV-ADM`, `T-AVG-ADM`                                       | davon Eintritt, Durchschnittspreis Eintritt                                                                        | 50077 + Kategorie              | voll / nein | ja                                                                                                         | ja             | teilweise (Camping gebündelt) | teilweise (Camping gebündelt) | ja                        | laufend   |
| `T-VALID`, `T-VALID-ADM`                                                     | gültige Tickets, gültige Eintrittsberechtigungen (Bestand)                                                         | 50083, 50090                   | nein        | ja                                                                                                         | ja             | ja                            | ja                            | ja                        | ja        |
| `T-INV`, `T-FREE`, `T-GUEST-RATE`                                            | Einladung, Freiticket, Gästequote                                                                                  | 50077                          | voll / nein | teilweise (Übertrag 2020)                                                                                  | ja             | ja                            | ja                            | ja                        | ja        |
| `T-WITHDRAWN`, `T-PENDING`, `T-VOUCHER`                                      | zurückgezogen, gebucht und unbezahlt, Gutscheinaufträge                                                            | 50077                          | voll        | ja                                                                                                         | ja             | ja                            | ja                            | ja                        | ja        |
| `T-CANC-TKT`, `T-CANC-ORD`                                                   | Ticket- und Auftragsstorno (Audit 4.4)                                                                             | 50077, 50076                   | voll        | ja                                                                                                         | ja             | ja                            | ja                            | ja                        | ja        |
| `T-RESALE-CNT`, `T-RESALE-VOL`                                               | Weiterverkauf, Volumen getrennt                                                                                    | 50076, 50077                   | voll        | –                                                                                                          | ja             | ja                            | ja                            | ja                        | ja        |
| `T-REPERS-CNT`, `F-REPERS-FEE`                                               | Umpersonalisierung                                                                                                 | 50076, 50077                   | voll        | –                                                                                                          | ja             | ja                            | ja                            | ja                        | ja        |
| `T-ADDON-ORD`, `T-ADDON-TKT`                                                 | Nachkauf                                                                                                           | 50076                          | voll        | –                                                                                                          | ja             | ja                            | ja                            | ja                        | ja        |
| `O-MAIN-ORD`, `O-TPO`, `O-GROUP-SHARE`                                       | Hauptaufträge, Eintrittstickets je Auftrag, Anteil ab `group_min_tickets`                                          | 50076                          | nein        | ja                                                                                                         | ja             | ja                            | ja                            | ja                        | laufend   |
| `F-CUST-FEE`, `F-DISCOUNT`                                                   | Kundengebühr, Rabatt                                                                                               | 50077                          | voll        | S1                                                                                                         | S1             | S1                            | S1                            | S1                        | S1        |
| `F-PROV-FEE`                                                                 | Anbietergebühr                                                                                                     | 50078                          | voll        | vorläufig bis H13 und F-D7                                                                                 | ←              | ←                             | ←                             | ←                         | ←         |
| `F-ORDER-VOL`                                                                | Auftragsvolumen (Merkposten)                                                                                       | 50076                          | voll        | ja                                                                                                         | ja             | ja                            | ja                            | ja                        | ja        |
| `P-PAY`, `P-REFUND`, `P-COVERAGE`                                            | Zahlungen, Erstattungen, Deckung                                                                                   | 50079                          | voll / nein | nein (nur abgeleitet)                                                                                      | nein           | nein                          | nein                          | teilweise (ab 04.12.2025) | ja        |
| `P-METHOD-SHARE`, `Q-PAY-UNKNOWN`                                            | Zahlartmix, Anteil unbekannt                                                                                       | 50076                          | nein        | S1                                                                                                         | S1             | S1                            | S1                            | teilweise, S1             | ja        |
| `A-CHECKIN-RATE` (gesamt, Verkauf, Einladung)                                | eingecheckte gültige Eintrittsberechtigungen                                                                       | 50083                          | nein        | ja (TicketPAY)                                                                                             | ja (TicketPAY) | nein                          | ja (GET)                      | ja (beide)                | –         |
| `A-DAILY-CHIPS`                                                              | verschiedene Chips an der Zutrittskontrolle je Festivaltag (nur Validierung und `AcCheck`)                         | 50082                          | nein        | nein                                                                                                       | nein           | nein                          | ja                            | ja                        | –         |
| `PS-CURVE`, `PS-SHARE-D`, `PS-SAME-DAY`                                      | Vorverkaufskurve, Anteil bis Tag X, gleicher Stichtag                                                              | 50085                          | nein        | teilweise (Start 2020)                                                                                     | ja             | ja                            | ja                            | ja                        | laufend   |
| `G-POS-REV`, `G-POS-REV-CAT`, `G-POS-HOUR`                                   | Kassenumsatz, nach Kategorie und Stunde                                                                            | 50080, 50089                   | voll        | –                                                                                                          | –              | –                             | ja                            | ja                        | –         |
| `G-DEPOSIT`, `G-DEPOSIT-RATE`, `G-TIP`, `G-DIRECT`, `G-RETURN`, `G-DISCOUNT` | getrennte Beträge; Pfandquote nur aus Systemschlüsseln                                                             | 50080                          | voll / nein | –                                                                                                          | –              | –                             | ja                            | ja                        | –         |
| `G-TOPUP` (Kasse, online, Ticket), `G-GIFT-ENTRY`, `G-PAYOUT`                | Guthabenflüsse                                                                                                     | 50081                          | voll        | –                                                                                                          | –              | –                             | ja                            | ja (Auszahlungen laufen)  | –         |
| `G-OPEN-REAL`, `G-OPEN-GIFT`                                                 | offenes Guthaben zum Stichtag                                                                                      | 50090                          | nein        | –                                                                                                          | –              | –                             | ja (geschlossen)              | ja (Auszahlungen laufen)  | –         |
| `G-CHIPS`, `G-SPEND-AVG`, `G-SPEND-MEDIAN`, `G-SPEND-P90`                    | je Chip                                                                                                            | 50084                          | nein        | –                                                                                                          | –              | –                             | ja                            | ja                        | –         |
| `G-OP-SHARE-1`, `-5`, `-10`                                                  | Betreiberkonzentration                                                                                             | 50089                          | nein        | –                                                                                                          | –              | –                             | ja                            | ja                        | –         |
| `Q-*`                                                                        | Datenqualität: unbekannte Zahlart, nicht aufgelöste Kategorie, Statuskonflikte, Brückenabdeckung, Zuordnungsanteil | 50073                          | –           | ja                                                                                                         | ja             | ja                            | ja                            | ja                        | ja        |
| `C-CUST-ROLE`                                                                | Kunden je Rolle und Edition                                                                                        | 50016                          | nein        | T-34                                                                                                       | T-34           | T-34                          | T-34                          | T-34                      | T-34      |
| `C-NEW`, `C-RETAINED`, `C-REACT`, `C-LAPSED`, `C-RETENTION`                  | Lebenslauf je Edition                                                                                              | 50094                          | nein        | T-34, zensiert                                                                                             | T-34           | T-34                          | T-34                          | T-34                      | vorläufig |
| `C-REPEAT-BUYER`                                                             | Wiederkäufer (Audit 4.9)                                                                                           | 50016                          | nein        | –                                                                                                          | T-34           | T-34                          | T-34                          | T-34                      | vorläufig |
| `C-RETURN-VISITOR`                                                           | Wiederkehrer (Besucher, Audit 4.9)                                                                                 | 50016                          | nein        | –                                                                                                          | T-34           | **nein**, nur Teilnahme       | T-34 (GET)                    | T-34                      | –         |
| `C-REBUY-SAME-DAY`                                                           | Wiederkaufquote zum gleichen Stichtag                                                                              | 50016, 50093                   | nein        | –                                                                                                          | T-34           | T-34                          | T-34                          | T-34                      | T-34      |
| `C-GUEST-CONV`, `C-GUEST-ONLY`, `C-CASHLESS-ONLY`                            | Kundentypen und Übergänge                                                                                          | 50094                          | nein        | –                                                                                                          | T-34           | T-34                          | T-34                          | T-34                      | vorläufig |
| `C-COHORT`                                                                   | Kohortendreieck                                                                                                    | 50095                          | nein        | T-34                                                                                                       | T-34           | T-34                          | T-34                          | T-34                      | vorläufig |
| `C-RFM-DIST`, `C-CLV-REAL`, `C-CLV-FCST`                                     | Verteilungen, Kundenwert                                                                                           | 50015                          | nein        | T-34 und Freigabe                                                                                          | ←              | ←                             | ←                             | ←                         | ←         |
| `C-EARLY-BIRD`, `C-GROUP-BUYER`                                              | Frühbucher, Gruppenbesteller                                                                                       | 50016                          | nein        | T-34 (nur Preisstufe)                                                                                      | T-34           | T-34                          | T-34                          | T-34                      | T-34      |
| `C-PREF-CAT-TICKET`, `C-PREF-CAT-CASHLESS`                                   | bevorzugte Kategorie                                                                                               | 50017                          | nein        | T-34, Kategoriezuordnung                                                                                   | ←              | ←                             | T-34                          | T-34                      | ←         |
| `C-TOPUP-ONLINE`, `C-PAYOUT-SHARE`, `C-DAYS-PRESENT`                         | Cashless-Verhalten                                                                                                 | 50016                          | nein        | –                                                                                                          | –              | –                             | T-34                          | T-34                      | –         |
| `C-AGE`, `C-REGION`, `C-COUNTRY`, `C-GENDER`                                 | Merkmale                                                                                                           | 50012                          | nein        | nach den Merkmalposten der Identitätsauflösung. Geschlecht nie bei Käufern (0 %) und nie aus dem Vornamen. |                |                               |                               |                           |           |
| `I-QUALITY`                                                                  | Identitätsqualität                                                                                                 | `v_openbeatz_identity_quality` | –           | nach 0006 lokal                                                                                            |                |                               |                               |                           |           |

Heute schon als Auftragsgruppe berechenbar sind zum Beispiel:

- Anteil der Hauptaufträge in den ersten 30 Tagen: OB26 25,6 %.
- Anteil der Hauptaufträge mit 4 oder mehr Tickets: OB26 10,7 %.

Diese Werte heißen „Auftragsgruppe“, nicht „Kunde“.

### 6.2 Segmente (Startbelegung, Freigabe durch Marketing)

| Code                    | Regel                                                                                 | Zweck           | Berechenbar                                                      |
| ----------------------- | ------------------------------------------------------------------------------------- | --------------- | ---------------------------------------------------------------- |
| `STAMMGAST`             | Besuch in mindestens 3 Editionen; für OB24 zählt die Teilnahme, gekennzeichnet        | `MKT_SEGMENT`   | nach T-34 und F-P1                                               |
| `RUECKGEW27`            | aktiv in OB26 und kein `ORDER_PURCHASE` für OB27                                      | `MKT_SEGMENT`   | nach T-34 und F-P1; wichtigstes laufendes Segment                |
| `RUECKGEW27_RISIKO`     | wie oben und Zustand `AT_RISK`                                                        | `MKT_SEGMENT`   | wie oben                                                         |
| `NEU26`                 | Kaufzustand `NEW` in OB26                                                             | `MKT_SEGMENT`   | nach T-34 und F-P1                                               |
| `REAKTIV`               | Zustand `REACTIVATED` in der letzten Edition                                          | `MKT_SEGMENT`   | nach T-34 und F-P1                                               |
| `FRUEHBUCH`             | `early_bird` in den letzten 2 Editionen                                               | `MKT_SEGMENT`   | nach T-34; Regel F-K1                                            |
| `GRUPPE`                | `max_admission_per_order ≥ group_min_tickets`                                         | `MKT_SEGMENT`   | nach T-34 und Kategoriebaum                                      |
| `VIP`                   | Kategorie VIP in den letzten 2 Editionen                                              | `MKT_SEGMENT`   | nach Kategoriebaum                                               |
| `CAMPER`                | Camping-Kategorie in der aktuellen Edition; OB24 und OB25 über Paketbestandteil 50042 | `MKT_SEGMENT`   | nach Kategoriebaum                                               |
| `TAGESGAST`             | nur Tagestickets                                                                      | `MKT_SEGMENT`   | nach Kategoriebaum                                               |
| `NOSHOW`                | gültige Berechtigung und nicht eingecheckt in einer bestimmbaren Edition              | `MKT_SEGMENT`   | nicht für OB24; OB25 nur über GET                                |
| `GAST_ZU_KAEUFER`       | Gast in N−1 und Kauf in N                                                             | `ANALYTICS_AGG` | nach T-34 und F-07; nur als Aggregat, kein Export                |
| `CASHLESS_HI`           | `m_score ≥ 4` und `has_cashless_normalized`                                           | `MKT_SEGMENT`   | nach R-GET-02 und Freigabe                                       |
| `ONLINE_AUFLADER`       | `topup_online_share_pct ≥ 50`                                                         | `MKT_SEGMENT`   | nach T-34                                                        |
| `RESTGUTHABEN`          | offenes Real-Guthaben über 0 nach Festivalende                                        | `SUPPORT`       | nach T-34; kein Profiling                                        |
| `RFM_CHAMP`, `RFM_LOST` | `rfm_segment_code`                                                                    | `MKT_SEGMENT`   | nach Freigabe 50007                                              |
| `REGION_BY`             | Bundesland Bayern                                                                     | `MKT_SEGMENT`   | erst mit Merkmalposten POSTAL_AREA2 und 50009                    |
| `GEWINNSPIEL26`         | statisch mit Nachweis                                                                 | `MKT_SEGMENT`   | sofort nach 0016; die Mitglieder sind Kunden (setzt T-34 voraus) |

Solange F-P1 offen ist, kann kein Segment mit Zweck `MKT_SEGMENT` den Status `active` bekommen.

### 6.3 JUNE-Merkmale und -Mechanismen

Ein JUNE-Export fehlt. Die Gleichwertigkeit wird deshalb über die Mechanismen hergestellt. Die konkreten JUNE-Segmente folgen mit dem Inventory-Gate (F-K6).

Einstufung:

- **A**: mit Stufe 4 sofort als Auswahl von Aufträgen, Tickets oder Sessions, zur Auswertung, ohne Export.
- **B**: nach T-34 und freigegebener Version.
- **C**: zusätzlich nach den Merkmalposten 50012.
- **D**: nur über die Odoo-Projektion 50013 und 50014.
- **E**: nicht berechenbar oder kein Thema des Stores.

| Code          | Merkmal                                                                        | Stufe                               | Umsetzung und Einschränkung                                                                               |
| ------------- | ------------------------------------------------------------------------------ | ----------------------------------- | --------------------------------------------------------------------------------------------------------- |
| A01           | statische Liste                                                                | E, dann statisches Segment          | kein Export vorhanden; 50050 Typ `static` mit Nachweis                                                    |
| A02           | frei definierbare Felder                                                       | E                                   | nur als freigegebene Merkmaldefinition 50006 je Feld                                                      |
| A03           | Kontaktidentität                                                               | B                                   | Identitätsauflösung (0006, T-34)                                                                          |
| A04           | Abonnementstatus                                                               | D                                   | nach T-42, nur Vorschau                                                                                   |
| A05           | dynamische Segmente                                                            | B                                   | 50050, 50051, 50054                                                                                       |
| A06, A07, A08 | Pre-Actions, A/B-Tests, Journeys                                               | E                                   | Odoo                                                                                                      |
| A09           | Zustellstatus                                                                  | D                                   | Odoo                                                                                                      |
| A10, A11      | Antworten, Formulare                                                           | E                                   | Odoo                                                                                                      |
| A12           | WhatsApp                                                                       | D                                   | Odoo                                                                                                      |
| A13           | Ticketauslöser (Kauf, Storno, Check-in, Eventstart und -ende, Produkt, Umsatz) | A als Ereignis, B mit Kundenbezug   | `v_lifecycle_trigger` mit `within_days`; Check-in-Zeitpunkt nur aus GET-Validierung und Zutrittskontrolle |
| A14           | RFM                                                                            | B                                   | 50015 nach Freigabe der Grenzwerte                                                                        |
| A15           | Kampagnenzuordnung                                                             | A als Auftragsdimension, sonst E    | `campaign_code` ist in OB26 nur zu 2,4 % gefüllt; historisch unbekannt; H16                               |
| A16           | Datenschutzsperre                                                              | D                                   | 50014, hartes Filter im Auswerter                                                                         |
| A17           | Erreichbarkeit je Kanal                                                        | D                                   | 50013                                                                                                     |
| B01 bis B05   | Kauf, Storno, Check-in, Eventstart und -ende, Produkt                          | A als Ereignis, B mit Kunde         | 50093                                                                                                     |
| B06, B07      | Event, Produkt                                                                 | A                                   | Edition und Artikel an jedem Posten                                                                       |
| B08           | Mindestumsatz, Zeitraum                                                        | B                                   | 50016 und `v_lifecycle_trigger`                                                                           |
| B09           | Kanal- und Zweckprüfung                                                        | D                                   | 50005 und 50013                                                                                           |
| B10           | Profilzähler                                                                   | B                                   | 50015                                                                                                     |
| C01           | Erstkauf, Letztkauf                                                            | B                                   | 50015                                                                                                     |
| C02           | Festivals gekauft und besucht                                                  | B                                   | besucht ohne OB24                                                                                         |
| C03           | Aktualität, Häufigkeit, Wert                                                   | B                                   | 50015                                                                                                     |
| C04           | Ticketumsatz brutto, netto, Gebühren getrennt                                  | B                                   | Kundengebühr nach S1                                                                                      |
| C05           | Cashless (Credits, Aufladung, Auszahlung, Pfand)                               | B                                   | nur OB25 und OB26                                                                                         |
| C06           | Check-in-Quote                                                                 | B                                   | nicht OB24                                                                                                |
| C07, C08, C09 | Frühbucher, Gruppenbesteller, Kategorien                                       | A je Auftrag, B je Kunde            | Kategoriebaum 0008                                                                                        |
| C10, C11, C12 | VIP, Camper, Tagesgast                                                         | A je Ticket, B je Kunde             | Camping-Bruch OB24 und OB25                                                                               |
| C13           | Kanal                                                                          | A, B                                | –                                                                                                         |
| C14           | Zahlart                                                                        | A (OB26, OB27), S1 für alle         | –                                                                                                         |
| C15           | Kampagne je Kunde                                                              | E                                   | Füllrate zu gering                                                                                        |
| C16           | Gutschein gekauft / eingelöst                                                  | A gekauft; eingelöst erst nach T-Q2 | `tp_voucher.code_hmac` fehlt                                                                              |
| C17           | Freikarte, Gästeliste, Gewinnspiel, Akkreditierung                             | A, B                                | Übertrag 2020                                                                                             |
| C18           | Premium, Geschenk, Postversand                                                 | A                                   | über Gebührenarten 50105                                                                                  |
| C19           | Umpersonalisierung, Weiterverkauf                                              | A aggregiert, B je Person nach S1   | –                                                                                                         |
| C20           | Land                                                                           | C                                   | bis dahin nur Zahlungsland je Auftrag (OB26, OB27)                                                        |
| C21           | Region, Postleitzahlgebiet                                                     | C                                   | 50009                                                                                                     |
| C22           | Altersgruppe                                                                   | C                                   | Wächter gegen Platzhalter-Geburtsdaten                                                                    |
| C23           | Geschlecht                                                                     | C                                   | nur Inhaber und Chip, nie aus dem Vornamen                                                                |
| C24           | Cashless-Verhalten                                                             | A je Chip, B je Kunde               | OB25, OB26                                                                                                |
| C25           | Parken                                                                         | A                                   | bis OB25 über TicketPAY, ab OB26 GET direkt ohne Chip, also keinem Kunden zuordenbar                      |
| C26           | Newsletter und Erreichbarkeit                                                  | D                                   | TicketPAY-Opt-in nur als Nachweis ins Odoo-Einwilligungsbuch; nie direkt als Segmentfeld                  |
| C27           | SSO-Konto                                                                      | E                                   | 0 SSO-Kennungen                                                                                           |
| C28           | Datenschutzsperre, Widerspruch                                                 | D                                   | 50014                                                                                                     |

---

## 7. Jobs und Betrieb

Alle Jobs liegen im Paket `packages/openbeatz-projector` (Stufe 3). Aufruf: `openbeatz-projector run analytics:<job> [--edition] [--as-of] [--calc-version] [--rebuild]`.

### 7.1 Reihenfolge

| Nummer | Job                                                                                                       | Liest                                                                           | Schreibt                                                                         | Blockiert bei                                   |
| ------ | --------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- | ----------------------------------------------- |
| 0      | Stufe 3: `source_projection`, `bridge`, `event_mapping`, `item_mapping`                                   | Quell-Stores                                                                    | 50001 bis 50004, Brücke, Relationen, 50074                                       | Stufe 3                                         |
| 1      | `analytics_prepare`                                                                                       | veröffentlichte Synchronisationsläufe, Projektorläufe, Zuordnungsläufe, Version | 50008 (Fence), 50048 (Partitionen mit `outcome`), 50069                          | Eingang nicht veröffentlicht; Version fehlt     |
| 2      | `stage_extract`                                                                                           | tpstore, getstore (Leserolle, `COPY`-Streaming)                                 | `openbeatz_stage.*`                                                              | Zeilenzahl der Stufe ungleich der Quelle (Q-01) |
| 3      | `dim_refresh`                                                                                             | Quellwerte der Stufe                                                            | 50025 bis 50029, 50040, 50047 (neue Codes nur als `review`), Prüfung gegen 50106 | unbekannte Werte (Q-09)                         |
| 4      | `fact_ticketpay`                                                                                          | Stufe, 0007, 0008, 50103 bis 50105                                              | 50076 bis 50079 (TicketPAY)                                                      | Q-01 bis Q-04, Q-09                             |
| 5      | `fact_get`                                                                                                | Stufe, 50038, 50040, 50106                                                      | 50080, 50081, 50079 (GET), 50082                                                 | Q-05, Q-06                                      |
| 6      | `fact_admission`                                                                                          | 50077, Stufe GET, Brücke, Relationen 0009                                       | 50083, 50084                                                                     | Q-07, Q-08                                      |
| 7      | `agg_build`                                                                                               | Fakten des Laufs                                                                | 50085 bis 50087, 50089, 50090                                                    | Q-10                                            |
| 8      | `lifecycle_project`                                                                                       | Fakten des Laufs, 50091, 50007                                                  | 50093                                                                            | Q-16 bis Q-18                                   |
| 9      | `reconciliation`                                                                                          | 50087, 50090, 50074                                                             | 50073 (Klasse `reconciliation`)                                                  | –                                               |
| 10     | `quality_gate`                                                                                            | alle Objekte des Laufs                                                          | 50073                                                                            | ein sperrendes Tor mit `fail`                   |
| 11     | `publish`                                                                                                 | 50048, 50073                                                                    | 50075, 50008 `published`, Vorläufer `superseded`                                 | Fence veraltet                                  |
| 12     | `customer_map`                                                                                            | Identitätsschema (0006), manuelle Verknüpfungen                                 | 50092                                                                            | Q-20; Zweck `ANALYTICS_AGG` nicht freigegeben   |
| 13     | `customer_event_stats`                                                                                    | veröffentlichte Posten, 50092, 50069                                            | 50016, 50017                                                                     | Q-21                                            |
| 14     | `customer_lifecycle`                                                                                      | 50016                                                                           | 50094                                                                            | –                                               |
| 15     | `cohort_stats`                                                                                            | 50016                                                                           | 50095                                                                            | Q-25                                            |
| 16     | `customer_kpi`                                                                                            | 50016, 50017, 50094, 50012, 50007 `approved`                                    | 50015                                                                            | Version nicht `approved` (F-P1)                 |
| 17     | `publish_customer`                                                                                        | Tore Q-20 bis Q-23, Q-25                                                        | 50008                                                                            | –                                               |
| 18     | `segment_eval`                                                                                            | Feldkatalog-Sichten, 50050, 50051, 50013, 50014                                 | 50052 (nur Beitritt und Austritt)                                                | offener Datenschutzvorgang, F-P1                |
| 19     | `segment_export`                                                                                          | 50052                                                                           | 50053, Odoo                                                                      | –                                               |
| 20     | `report_publish`                                                                                          | Sichten                                                                         | 50096                                                                            | –                                               |
| –      | `privacy_execute` (stündlich und auf Anstoß), `retention_purge` (wöchentlich), `purge_calc_run` (täglich) |                                                                                 |                                                                                  |                                                 |

### 7.2 Fence und Veröffentlichung

1. Jede Transaktion nimmt `pg_advisory_xact_lock(hashtext(tenant_key || ':' || fence_scope))`. Dazu kommt eine monoton steigende Fence aus einer Sequenz je Bereich.
2. Der Anweisungstrigger auf allen Fakt-, Aggregat-, Lebenslauf- und Kundentabellen weist Einfügungen ab, wenn der Lauf nicht `running` ist oder seine Fence kleiner als die höchste im Bereich ist. Ausgenommen ist nur der Löschpfad der Datenschutzfunktionen (E-13).
3. `publish_calc_run(run, fence)` prüft in einer Transaktion:
   - Die Fence ist aktuell.
   - Alle Partitionen haben `gate_status = 'passed'`.

   Danach ersetzt die Funktion die Zeiger in 50075, setzt den Lauf auf `published` und die Vorläufer auf `superseded`.

4. Leser sehen immer einen konsistenten Stand je Edition.

### 7.3 Idempotenz, Neubau, Schattenbetrieb

- `input_fingerprint` ist SHA-256 über die sortierten Eingangsläufe, `calc_version_code`, `mapping_version`, `job_version`, den Umfang und `as_of`.
- Gibt es bereits einen veröffentlichten Lauf mit gleichem Fingerabdruck, endet der Job ohne Schreibzugriff mit Status `unchanged`.
- Stimmt die `content_hash` einer neu gebauten Partition mit der veröffentlichten überein, wird die Partition `unchanged`. Die neuen Zeilen werden in derselben Transaktion verworfen, und der Zeiger bleibt.
- **Takte und Modi:**

  | Objekt                                  | Takt                                                                      | Modus                                                                                                                                                                  |
  | --------------------------------------- | ------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
  | Dimensionen                             | jeder Lauf                                                                | voll (klein)                                                                                                                                                           |
  | TicketPAY-Fakten und -Posten je Edition | nach jedem veröffentlichten TicketPAY-Lauf                                | Neubau der Partition, wenn sich Wasserstand, Zeilenzahl, Eingangsversion oder Berechnungsversion geändert hat; OB27 täglich, abgeschlossene Editionen nur bei Änderung |
  | GET-Fakten und -Posten je Projekt       | nach jedem GET-Lauf; während des Festivals stündlich                      | wie oben; OB25 ist statisch, OB26 ändert sich durch laufende Auszahlungen                                                                                              |
  | Aggregate                               | mit ihrer Faktpartition                                                   | voll je Edition                                                                                                                                                        |
  | 50092, 50016, 50017, 50094, 50095       | nach Identitätslauf oder Faktveröffentlichung; täglich 05:30 Uhr Ortszeit | voll; veröffentlicht nur bei geänderter Prüfsumme                                                                                                                      |
  | 50015                                   | täglich und zum Monatsende                                                | anfügen je Stichtag und Version; der eindeutige Schlüssel macht Wiederholungen wirkungslos                                                                             |
  | 50052                                   | nach 50015                                                                | nur Beitritt und Austritt                                                                                                                                              |

- **Schattenbetrieb:** Eine neue Version wird parallel gebaut. `v_fact_*_by_version` vergleicht die Versionen, danach wird `is_default` umgestellt. Beispiel: `KPI-2026.1` mit Preisregel gegen `KPI-2026.2` mit Vorgängerregel. Die Differenz wird als Übergangsbericht ausgewiesen.

### 7.4 Umfang und Laufzeit

- Je Version und vollständigem Lauf entstehen ungefähr 2,8 Millionen Faktzeilen und 1,7 Millionen Lebenslaufposten.
- Indizes liegen auf Lauf, Edition, Geschäftstag und Ankern.
- Abgelöste Läufe werden nach 35 Tagen gelöscht. Erhalten bleiben Monatsendläufe, die in 50096 verwendeten Läufe und die letzten zwei veröffentlichten Läufe je Partition.
- Die Zurechnung in `customer_event_stats` läuft über eine temporäre Tabelle, nicht über rekursive Sichten zur Lesezeit.

### 7.5 Überwachung

- **`v_quality_latest` und `v_openbeatz_sync_health`** zeigen die Tore und die Frische der Eingänge.
- **Eine Warnung** gibt es, wenn eine Partition älter ist als ihr Takt plus 2 Stunden oder wenn sich Kennzahlen gegenüber dem letzten veröffentlichten Lauf ändern, ohne dass es neue Eingänge gibt.

---

## 8. Datenqualitäts-Tore und Tests

### 8.1 Tore (Startbelegung 50072)

„Sperrend“ heißt: Das Tor verhindert die Veröffentlichung. Die Sollwerte gelten zum Stichtag 28.09.2026. Im Betrieb vergleichen die Tore Q-01, Q-05 und Q-06 gegen die Kontrollsummen 50074 desselben Laufs. Die festen Werte dienen als Abnahme auf dem Stand vom Stichtag.

| Code | Prüfung                                                                                                                                                                                                                                       | Soll (Referenz 28.09.2026)                                                                                                                                                                                                                                                                                                                                        | Schwere                                                         |
| ---- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| Q-01 | Vollständigkeit: Faktzeilen gleich Quellzeilen je Edition und Ressource, gegen 50074                                                                                                                                                          | Aufträge 133.542, Tickets 245.349, Gebühren 551.099. GET OB25: 683.532 Transaktionen und 877.557 Positionen, OB26: 723.174 und 1.107.426. Verteilt auf 50080, 50081, 50082 und „nicht gebucht“ (`Canceled`, `Info`, `DeviceReturned`, `Document`).                                                                                                                | sperrend                                                        |
| Q-02 | jede Faktzeile hat eine Edition, keine unbekannte Referenz                                                                                                                                                                                    | 0                                                                                                                                                                                                                                                                                                                                                                 | sperrend                                                        |
| Q-03 | verkaufte Tickets und Ticketumsatz je Edition (Version `KPI-2026.1`)                                                                                                                                                                          | Tabelle 2.3, exakt; OB27 gegen eine Live-Abfrage                                                                                                                                                                                                                                                                                                                  | sperrend                                                        |
| Q-04 | gültige Tickets; TicketPAY gegen GET                                                                                                                                                                                                          | OB26 50.823; die Differenz ist gleich der Zahl der Statuskonflikte (OB25 95, OB26 5); nur gebrückte Tickets                                                                                                                                                                                                                                                       | sperrend / Prüfliste                                            |
| Q-05 | Kasse je Projekt                                                                                                                                                                                                                              | Tabelle 4.14 exakt in Credits und Stück; `Pos Refunded` plus `PosRefund Ok` gleich 0; `DEPOSIT_MEMO` in keiner Stückzahl                                                                                                                                                                                                                                          | sperrend                                                        |
| Q-06 | Guthabenbrücke (R-GET-01) und Aufladungen                                                                                                                                                                                                     | Summe der Flüsse gleich Kontrollsumme des Laufs. Zum Stichtag: offen OB25 85.680,99 / 23.423,40, OB26 73.084,77 / 25.886,30; Aufladung Kasse 1.473.095,00 / 1.352.833,00; online 835.895,00 / 1.387.200,00; mit Ticket 989.200,10 / 1.260.855,00; Auszahlung 575.153,00 / 700.833,54; Einlassguthaben (Geschenk) 29.750 / 43.430                                  | sperrend                                                        |
| Q-07 | Brücke (R-X-01)                                                                                                                                                                                                                               | 43.978 von 43.978, 53.888 von 53.888, keine Dubletten                                                                                                                                                                                                                                                                                                             | sperrend                                                        |
| Q-08 | Check-in OB26: TicketPAY gegen GET                                                                                                                                                                                                            | mindestens 99,5 % Übereinstimmung (gemessen 99,9 %)                                                                                                                                                                                                                                                                                                               | Warnung                                                         |
| Q-09 | keine unklassifizierte Verkaufsart, kein unbekannter Auftrags- oder Ticketstatus, Kanal, Zahlartwert oder GET-Klasse (Befund H3)                                                                                                              | 0                                                                                                                                                                                                                                                                                                                                                                 | sperrend                                                        |
| Q-10 | Summe jedes Aggregats gleich Summe der Fakten je Edition und Kennzahl                                                                                                                                                                         | exakt                                                                                                                                                                                                                                                                                                                                                             | sperrend                                                        |
| Q-11 | Tagesgrenze: Anteil der Kassenvorgänge zwischen 04:00 und 05:59 Uhr                                                                                                                                                                           | unter 0,1 % (OB26 0,0008 %, OB25 0,02 %)                                                                                                                                                                                                                                                                                                                          | Warnung                                                         |
| Q-12 | Klartextwächter: keine Textspalte der Analyse- und Stufenschicht mit `@`, Telefonmuster, Datumsmuster, Ziffernfolge ab 6 Stellen oder 64-stelligem Hashwert; keine Spalte `%_hmac` in einer Leser-Sicht                                       | 0 Treffer                                                                                                                                                                                                                                                                                                                                                         | sperrend                                                        |
| Q-13 | Idempotenz: zweiter Lauf mit gleichem Eingang                                                                                                                                                                                                 | alle Partitionen `unchanged`                                                                                                                                                                                                                                                                                                                                      | sperrend im Test                                                |
| Q-14 | Kategorie aufgelöst                                                                                                                                                                                                                           | `category_resolution = 'unresolved'` nur bei `TECHNICAL`. Bis T-33 nur Warnung mit Summe (OB26: 361.486 Verkaufspositionen `Pos Ok` ohne Produktstammsatz, OB25: 279.034)                                                                                                                                                                                         | Warnung, später sperrend                                        |
| Q-15 | Nachkauf-Eltern: Nachkäufe unter Einladungs-, Weiterverkaufs- und anderen Nicht-Kaufaufträgen je Edition                                                                                                                                      | Tabelle in 2.4 (zum Beispiel OB26 352 und 52 Tickets, OB23 1.212 und 102 Tickets)                                                                                                                                                                                                                                                                                 | Warnung                                                         |
| Q-16 | Lebenslaufbilanz: Σ `sold_ticket_delta` und Σ `ticket_revenue_cents` je Edition gleich Q-03                                                                                                                                                   | exakt                                                                                                                                                                                                                                                                                                                                                             | sperrend                                                        |
| Q-17 | Σ Cashless-Posten je Ereignisart gleich Q-05 und Q-06 je Projekt (zugeordnet plus nicht zugeordnet), nie über Ereignisarten mit verschiedener Vorzeichenregel                                                                                 | exakt                                                                                                                                                                                                                                                                                                                                                             | sperrend                                                        |
| Q-18 | jeder Gegenposten verweist auf einen Posten gleicher Ressource und Edition; keine Messspalte außerhalb von `owned_measures`                                                                                                                   | 100 %                                                                                                                                                                                                                                                                                                                                                             | sperrend                                                        |
| Q-19 | Referenzwerte je Vorgang: gültige Einladungstickets 12.165 / 7.718 / 6.041 / 5.551 / 5.420 / 11; Weiterverkauf OB26 737 / 12.770.667 Cent / 1.000 / 1.020; Umpersonalisierung OB26 1.521 / 1.644.950 Cent / 1.495; Ticketstorno OB26 426 / 34 | exakt                                                                                                                                                                                                                                                                                                                                                             | sperrend                                                        |
| Q-20 | Identitätslauf über alle Editionen veröffentlicht (T-34); `v_openbeatz_identity_quality` ohne Bruch einer Schutzregel                                                                                                                         | erfüllt                                                                                                                                                                                                                                                                                                                                                           | sperrend für die Jobs 12 bis 19                                 |
| Q-21 | Kundenerhaltung: Σ über Kunden plus nicht zugeordnet gleich Σ Posten, je Spalte aus `conserved_measures` und Edition. `entitlement_delta` (Zurechnung `all_distinct`) ist ausgenommen. Zusammenführen und Trennen ändern die Summe nicht.     | exakt                                                                                                                                                                                                                                                                                                                                                             | sperrend                                                        |
| Q-22 | kein Snapshot und keine Segmentzugehörigkeit für Kunden mit `merged`, `privacy_blocked` oder ausschließlich gelöschten Beobachtungen                                                                                                          | 0                                                                                                                                                                                                                                                                                                                                                                 | sperrend                                                        |
| Q-23 | Plausibilität: Wiederkäufer ≤ Käufer, Wiederkehrer ≤ Besucher, keine Besuchskennzahl für OB24, Wiederkaufquote zwischen 5 % und 80 %, Kunden je Käuferbeobachtung ≤ 1                                                                         | Bereich                                                                                                                                                                                                                                                                                                                                                           | Warnung (Hinweis auf zu viele oder zu wenige Zusammenführungen) |
| Q-24 | Report-Generator gegen Sichten                                                                                                                                                                                                                | OB26: 45.095 Tickets und 579.884.410 Cent statt 47.899 und 581.058.210 (Zählung aller Tickets mit Status `approved`, `claimed`, `sold`, `repersonalized` oder `free`, einschließlich Nachfolgern mit Preis 0, ohne Prüfung von Auftragsstatus und `paid`) beziehungsweise statt 45.183 und 581.009.310 (Wochenverkauf ohne Prüfung von `paid` und Auftragsstatus) | Abnahme                                                         |
| Q-25 | Mindestzellgröße in allen Kundensichten und Kohortenzellen; Sekundärunterdrückung nach E-12, auch über Rand- und Gesamtsummen                                                                                                                 | keine Zelle unter `min_cell_size`, keine Rückrechnung möglich                                                                                                                                                                                                                                                                                                     | sperrend                                                        |
| Q-26 | Kategoriedrift GET                                                                                                                                                                                                                            | Vergleich nur über die kanonische Kategorie; Warnung bei neuer Drift (Stand: 54 von 556)                                                                                                                                                                                                                                                                          | Warnung                                                         |
| Q-27 | Test- und Referenzevent in keiner Kennzahl                                                                                                                                                                                                    | 0; gezählt in `excluded_test_event_rows`                                                                                                                                                                                                                                                                                                                          | sperrend                                                        |
| Q-28 | Zuordnungsanteil je Rolle und Edition; Widersprüche zwischen manueller Verknüpfung und Cluster                                                                                                                                                | Schwelle aus Identitätsspezifikation 7.3; Widersprüche als Liste                                                                                                                                                                                                                                                                                                  | Warnung                                                         |
| Q-29 | Anteil des Cashless-Umsatzes, der Personen zugeordnet werden kann (ohne Crew und ohne Zuordnung)                                                                                                                                              | mindestens 94 % (gemessen: Kaufauftrag 84,1 %, Einladung 7,2 bis 7,7 %, Weiterverkauf 1,8 bis 2,1 %, GET-eigen 1,7 bis 2,3 %)                                                                                                                                                                                                                                     | Warnung                                                         |
| Q-30 | Fakt gleich Beleg (ab 0018)                                                                                                                                                                                                                   | exakt je Herkunftsdatensatz                                                                                                                                                                                                                                                                                                                                       | sperrend ab 0018                                                |

**Abgleichsregeln (Klasse `reconciliation`).** Sie schreiben 50073 und sperren nur die Finanzfreigabe.

| Code     | Regel                                                                                                                                                                                    | Soll                                                              | Heute                                                                                                                                   |
| -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| R-TP-01  | Auftragsidentität: Auftragsbetrag = Σ Ticketpreis + Σ `ticket_fee_cents` (Cent, ohne Kinder) + 100 je Premium-Ticket + Versand 295/695/995 + Geschenk 250 − Codeabzug (Regel: Audit 6.1) | mindestens 99 % exakt (Befund B6)                                 | vor S1 nicht messbar; nur mit Preis: OB26 28 von 21.294                                                                                 |
| R-TP-02  | Zahlungsdeckung je Kanal und Monat ab `payments_observed_from`                                                                                                                           | mindestens 99,5 %                                                 | OB26 Shop 99,9 %; ab 04.12.2025 hat jeder bezahlte Shop-Auftrag eine Zahlung                                                            |
| R-TP-03  | Zahlung minus Erstattung gleich erwarteter Zahlbetrag                                                                                                                                    | Warnung bis F-D7                                                  | Zahlung gleich Σ Ticketpreis: OB26 97,6 %, OB27 91,0 %                                                                                  |
| R-TP-04  | Gebührenpaare vollständig, jede Gebührenart in 50105 freigegeben                                                                                                                         | sperrend für die Finanzfreigabe                                   | alle Arten `provisional`; 9 Gebühren ohne Auftrag                                                                                       |
| R-TP-05  | bezahlt, aber nicht zustande gekommen                                                                                                                                                    | Liste                                                             | OB26 30 Fälle mit 852.889 Cent, OB27 6 Fälle mit 165.728 Cent; darunter `timedout` mit vollständig erstatteter Zahlung: OB26 22, OB27 6 |
| R-TP-06  | Erstattungen gegen Storno                                                                                                                                                                | Warnung                                                           | OB26 −981.654 Cent, OB27 −263.152 Cent                                                                                                  |
| R-GET-01 | Guthabenbrücke                                                                                                                                                                           | exakt 0,00                                                        | erfüllt                                                                                                                                 |
| R-GET-02 | Geld gleich Credits bei Kassenaufladung und Auszahlung                                                                                                                                   | mindestens 99,5 % der Positionen; entscheidet über die Umrechnung | Aufladung 100 %, Auszahlung 99,6 %                                                                                                      |
| R-GET-03 | Kopf gleich Positionen bei `Ok` und `Refunded`                                                                                                                                           | 100 %                                                             | erfüllt; alle Abweichungen (13.873 über alle Wertspalten) haben den Status `Canceled`                                                   |
| R-GET-04 | negative Session-Salden                                                                                                                                                                  | Liste                                                             | OB25 5, OB26 9 (nur real)                                                                                                               |
| R-GET-05 | Pfand: Rücknahme ≤ Ausgabe in Stück (nur Systemschlüssel)                                                                                                                                | sperrend                                                          | erfüllt                                                                                                                                 |
| R-X-04   | Ticket-Wertaktivierung gegen `get_ticket.real_credits`                                                                                                                                   | Warnung                                                           | nach S1                                                                                                                                 |

**Freigabe:** Die Buchhaltung gibt je Edition und Zeitraum in 50088 frei, als neue Revision mit Nachweis. `finance_close_status` folgt Abschnitt 4.15.

### 8.2 Tests

| Ebene                                                                 | Tests                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Migrationen (Text, `migrations.test.ts`)                              | neue Tabellen im richtigen Schema; Zeilensicherheit überall, auch in `openbeatz_stage`; Anfügetrigger; keine Fremdschlüssel in Quell-Schemas; Prüfregel Zurechnungsart gegen Wertart und `conserved_measures`; Nummern aus 3.2; Grenzwertfelder mit genau 4 Einträgen; Journal ohne Lücke und ohne doppelte Nummer gegen Segmentplan und Artikelplan                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| PostgreSQL 16 (`*.pg.test.ts`, nur mit `OPENBEATZ_TEST_DATABASE_URL`) | eindeutige Schlüssel mit leeren Werten; Fence (veralteter Schreiber wird abgewiesen); Veröffentlichung atomar; Zeilensicherheit je Mandant; Leserolle ohne Tabellenzugriff; freigegebene Version unveränderlich; Geschäftstag an 04:59 und 05:00 Uhr und an den Zeitumstellungen Ende März und Ende Oktober; Maskierung mit Sekundärunterdrückung über Zeilen, Spalten und Summen; `customer_lifecycle` ohne Zweck abgelehnt, mit Zweck protokolliert; Löschung (Kundentabellen leer, Summen unverändert, keine neue Zuordnung im Folgelauf, auch nicht über manuelle Verknüpfung; Löschpfad umgeht die Trigger nur aus der Datenschutzfunktion); `v_customer_kpi_latest` ohne Minderjährige, ohne Widerspruch, ohne fehlendes Altersband                                                                                                                                                                    |
| Tabellengetriebene Einheitstests (Vitest) aus Audit 4.1 bis 4.9       | jede Kombination aus Auftragsstatus × Kanal × `paid` × Ticketstatus × Produktpreis → Verkaufsart, `is_sold`, `was_sold_origin`, `is_valid_ticket`; `status_conflict_get` ohne Brücke immer falsch; jede Zeile aus 50106 → Ziel und Vorzeichen, einschließlich `Info`, `DeviceReturned`, `Document`, Pfand mit positiver Menge und negativem Wert und Pfand-Merkzeile ohne Wert; Zurechnungsarten mit allen vier Kombinationen aus aufgelöstem und nicht aufgelöstem Anker; `identity_verification` wählt die schwächste Stufe; `ob_score_asc` und `ob_score_desc` an allen Schwellen                                                                                                                                                                                                                                                                                                                         |
| Goldene Fälle (synthetisch, drei Editionen)                           | Nachkauf eines Gastes; Nachkauf unter Weiterverkauf; Weiterverkauf (Verkäufer, Zweitkäufer und neuer Inhaber getrennt; Volumen nie Umsatz); Umpersonalisierung; Storno nach Verkauf (ein Gegenposten mit dem Ursprungspreis, Summe 0); `approved` unbezahlt; `vouchered`; `uninvited`; Produktpreis 0 mit Ticketpreis über 0; bezahlter Shop-Auftrag nur mit Freitickets (kein Hauptauftrag); nicht personalisiertes Ticket mit Chip (Check-in beim Chip-Nutzer); Ticket ohne Chip (nicht zugeordnet); Crew-Chip; Geschenkguthaben beim Einlass; Kassenrückgabe; Pfandrücknahme über `PosRefund`; `Canceled` wird nie gebucht; Chiptausch; Umtausch 2020; Test- und Referenzevent; Campingpass gescannt (kein `CHECK_IN`); Kohorte mit Kunden ohne Aktivität in späteren Editionen (Kohortengröße bleibt); Käufer ohne Teilnahme (`visited` falsch, nicht leer); Kunde nur mit Cashless (Wert ungleich leer) |
| Identität                                                             | Zusammenführung zweier Kunden: 50016 zeigt die Vereinigung, 50093 bleibt unverändert. Trennung: Rückkehr zum alten Stand. `chip_transfer_suspect`: zwei Kunden, Cashless beim Chip-Nutzer. Nicht primäre Chip-Beobachtung: kein Anker. Widerspruch zwischen manueller Verknüpfung und Cluster: Prüfposten.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Idempotenz                                                            | zweiter Lauf ergibt `unchanged`; Neubau unter neuer Version ergibt dieselben Summen, wo die Version sie nicht ändert                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Integration gegen die lokalen echten Daten                            | für die Quellen nur lesend; Tore Q-01 bis Q-29 als Abnahme                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Schattenvergleich                                                     | `KPI-2026.1` gegen `KPI-2026.2` als Bericht, nicht als Fehler                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |

---

## 9. Bericht und Artefakt

**Allgemeine Regeln:**

- Jede Seite zeigt im Kopf Berechnungsversion, Lauf, Stichtag, Torstatus und die Datenlage je Edition.
- Nicht bestimmbare Werte erscheinen als eigener Zustand, nie als 0.
- Kundenbezogene Zellen unter `min_cell_size` erscheinen als „< 5“, mit Sekundärunterdrückung.
- Betreiber erscheinen nur mit Rechtsform namentlich, Kassen nur mit Code.

| Abschnitt                    | Inhalt                                                                                                                                 | Darstellung                                                                               | Verfügbar ab                         |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- | ------------------------------------ |
| 1 Datenlage                  | 50069: Zahlungen ab, Check-in-Quelle, Cashless, Linie, Übertrag 2020, Camping, Parken, laufende Auszahlungen                           | Matrix Edition × Signal mit Text und Farbe                                                | Stufe 4                              |
| 2 Überblick je Edition       | verkaufte Tickets, Ticketumsatz, Eintritt, Durchschnittspreis, Gästequote, Check-in-Quote, Kassenumsatz                                | Kennzahlkacheln, kleine Vielfache OB22 bis OB27                                           | Stufe 4                              |
| 3 Vorverkauf                 | kumulierte Kurve nach Tagen vor Beginn, gleicher Stichtag OB27 gegen OB26, Anteile bis 6, 3 und 1 Monat                                | Linien je Edition, Referenzlinie heute                                                    | Stufe 4                              |
| 4 Ticketmix                  | Verkaufsart, Kategorie (Camping-Bruch markiert), relative Preisstufe                                                                   | gestapelte Balken mit Hinweis                                                             | Stufe 4                              |
| 5 Kanäle und Zahlarten       | Kanalmix, Zahlartmix mit Abdeckungsgrad                                                                                                | Balken mit Abdeckungsband                                                                 | Stufe 4, Zahlart vollständig nach S1 |
| 6 Finanzwahrheit             | Auftragsvolumen → Ticketumsatz, Kundengebühr, Rabatt, Storno; daneben Resale-Volumen und Umpersonalisierung                            | Wasserfall je Edition                                                                     | Stufe 4                              |
| 7 Abgleich                   | `v_finance_reconciliation_status`, Zahlungsdeckung ab 04.12.2025                                                                       | Tabelle mit Statusmarke, Zeitleiste                                                       | Stufe 4                              |
| 8 Guthabenbrücke und Pfand   | Zufluss (Kasse, online, Ticket, Einlass) → Verbrauch, Pfand, Trinkgeld, Auszahlung → offen; Pfand-Rücklauf                             | Wasserfall je Projekt, real und Geschenk getrennt; Linie „offenes Guthaben über die Zeit“ | Stufe 4                              |
| 9 Gastronomie                | Kategorien, Stunde × Geschäftstag, Betreiberkonzentration (maskiert)                                                                   | Heatmap, Pareto                                                                           | Stufe 4                              |
| 10 Cashless                  | Aufladung nach Kanal, Auszahlung, Verteilung je Chip                                                                                   | Balken, Histogramm mit Median und 90-Prozent-Wert                                         | Stufe 4                              |
| 11 Zutritt                   | Check-in-Quote nach Quelle, Chips je Festivaltag                                                                                       | Balken mit Quellenkennzeichnung                                                           | Stufe 4                              |
| 12 Kundenbasis               | Kunden je Rolle und Edition, Zustände                                                                                                  | gestapelte Säulen                                                                         | T-34                                 |
| 13 Übergänge und Kohorten    | Zustand N−1 → N, Kohortendreieck, Gast wird Käufer                                                                                     | Sankey, Heatmap (Zellen unter Mindestgröße grau)                                          | T-34                                 |
| 14 Wiederkauf und Wiederkehr | Quoten je Edition mit Datenquelle; OB24 „nur Teilnahme“; laufender Vorverkauf OB27 (Wiederkäufer gegen Neukunden am gleichen Stichtag) | Linien mit Quellenmarke                                                                   | T-34                                 |
| 15 Kundenwert und RFM        | Verteilung des realisierten Kundenwerts, Konzentration, Raster Aktualität × Häufigkeit                                                 | Histogramm, Konzentrationskurve, 5×5-Heatmap                                              | T-34 und Freigabe                    |
| 16 Musterlebensläufe         | die häufigsten Muster ab `min_pattern_size` mit Medianwerten                                                                           | Zeitstrahl je Muster, Beschriftung „Muster, keine reale Person“                           | T-34 und Freigabe                    |
| 17 Segmente                  | Größe, Beitritt und Austritt, Zweck, Exportstatus                                                                                      | Tabelle, Verlaufslinien                                                                   | T-34 und F-P1                        |
| 18 Datenqualität             | Tore mit Soll und Ist, nicht zugeordnete Anteile                                                                                       | Ampeltabelle                                                                              | Stufe 4                              |

- **Umstellung des Report-Generators:** `build_data.py` liest nur noch diese Sichten: `v_edition_overview`, `v_sales_day`, `v_presale_curve`, `v_pos_hour`, `v_cashless_edition`, `v_cashless_balance_bridge`, `v_deposit_edition`, `v_admission_edition`, `v_finance_reconciliation_status`, `v_data_coverage`, `v_quality_latest`. Dazu kommen die Kundensichten mit Mindestgröße. GET-Stunden rechnet er nicht mehr selbst aus, sondern liest den Geschäftstag. Die Hilfstabellen im Scratch-Schema `analysis` (`tp_bc`, `get_bc`) entfallen.
- **Artefakt:** Ein Artefakt mit diesen Inhalten zeigt nur Aggregate. Jeder Berichtsstand wird in 50096 mit den verwendeten Läufen festgehalten.

---

## 10. Migrationen und Umsetzungsschritte

### 10.1 Migrationen openbeatz-store

| Nummer                | Name                        | Inhalt                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Voraussetzung                                                 |
| --------------------- | --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| 0010                  | `analytics_foundation`      | Rollen `openbeatz_analytics_job`, `openbeatz_analytics_reader`, `openbeatz_report_reader`; 50007, 50049, 50008, 50048, 50075; 50067 und 50068 mit Befüllung; 50069, 50070, 50071; 50072 mit Startkatalog; 50073, 50074; Erweiterung `ob_event` (`business_day_cutoff`, `finance_close_status`, `finance_closed_at`, falls nicht in 0007); Funktionen `ob_calendar_date`, `ob_business_date`, `ob_mask_count`, `ob_score_asc`, `ob_score_desc`, Fence-Prüfung, `publish_calc_run`, `purge_calc_run` | 0007, 0008, 0009 und die Migrationen A bis D des Artikelplans |
| 0011                  | `analytics_dimensions`      | 50025 bis 50029, 50040, 50047, 50103 bis 50106 mit Startwerten (Kanal- und Zahlartteil von Audit `dimensions_payment`); Seeds für 50069 (Stammsignale mit Nachweis)                                                                                                                                                                                                                                                                                                                                | 0010                                                          |
| 0012                  | `analytics_stage_facts`     | Schema `openbeatz_stage` mit Tabellen; Fakten 50076 bis 50084; Fence- und Anfügetrigger; Sichten `v_fact_*`, `v_fact_*_by_version`, `v_dim_edition`, `v_dim_edition_day`, `v_dim_item`, `v_dim_item_category`, `v_dim_channel`, `v_dim_payment_method`, `v_dim_sale_kind`, `v_dim_location`, `v_source_record_edition`                                                                                                                                                                             | 0011                                                          |
| 0013                  | `analytics_aggregates`      | Umbau 50085 bis 50087; Härtung 50088; 50089, 50090, 50096; aggregierende Sichten (3.7) einschließlich `v_item_daily_current`; `v_openbeatz_finance_report` ersetzt; `v_openbeatz_event_overview` und `v_openbeatz_item_activity` neu gefasst; `ob_customer_daily_metric`, `v_openbeatz_customer_overview` und `v_openbeatz_movement_day` per `COMMENT` als veraltet gekennzeichnet, Schreibrecht entzogen                                                                                          | 0012                                                          |
| 0014                  | `customer_attributes`       | 50005, 50006, 50009, 50012 (mit `observation_row_id`); Erweiterung 50010 (`privacy_blocked`, `profiling_objection_at`, `first_seen_at`, `last_seen_at`); `v_customer_attribute_current`, `v_customer_attribute_conflict`                                                                                                                                                                                                                                                                           | 0006, 0013                                                    |
| 0015                  | `customer_lifecycle_kpi`    | 50091 mit Startbelegung (einschließlich `sign_convention`, `conserved_measures`), 50092, 50093, 50094, 50095, 50015, 50016, 50017; Funktion `ob_customer_event_stat_run`; Sichten aus 3.8; Funktion `customer_lifecycle`; Rolle `openbeatz_profile_writer`; `v_dim_customer`                                                                                                                                                                                                                       | 0014                                                          |
| 0016                  | `segments`                  | 50050 bis 50054 (mit `requires_identity_verification`, `availability_by_edition`); `validate_segment_version()` mit Zweckprüfung und Sperre bis F-P1; `v_segment_membership_interval`, `v_segment_member_current`, `v_segment_size`; Rollen `openbeatz_segment_admin`, `openbeatz_marketing_reader`                                                                                                                                                                                                | 0015                                                          |
| 0017                  | `consent_privacy`           | 50013 (`ob_customer_consent_projection`), 50014, 50097; `execute_privacy_request`, `retention_purge` mit Löschpfad an den Anfüge- und Fence-Triggern; Rolle `openbeatz_privacy_officer`                                                                                                                                                                                                                                                                                                            | 0016                                                          |
| 0018 (nach Stufe 4)   | `sales_documents`           | Audit 0009 verschoben: 50100 bis 50102, 50110, 50120, 50121; nutzt 50103 bis 50106; Buchungsarten; Trennung von Real und Geschenk an `ob_posting_line`; `customer_row_id` nach E-03; Tor Q-30                                                                                                                                                                                                                                                                                                      | Entscheid F-02                                                |
| 0019 (nach Stufe 4)   | `chip_session_links` (Rest) | was 0009 nicht liefert: 50111 und die Beziehungsart `tag_session`. Entfällt, wenn 0009 beides enthält.                                                                                                                                                                                                                                                                                                                                                                                             | Abgleich mit Stufe 3                                          |
| 0020 (nach Stufe 4)   | `dimensions`                | Rest von Audit `dimensions_payment`: `ob_dimension*`, `dimension_set_id`, 50107 Aktionscodeklasse                                                                                                                                                                                                                                                                                                                                                                                                  | 0018, T-Q2                                                    |
| 0021 (nach Stufe 4)   | `posting_guards`            | Audit 0012 verschoben; Postensichten 50200 bis 50203                                                                                                                                                                                                                                                                                                                                                                                                                                               | 0018                                                          |
| 0022 (nach Entscheid) | `retire_legacy_analytics`   | `ob_customer_daily_metric`, `v_openbeatz_customer_overview` und `v_openbeatz_movement_day` entfernen; in den Quell-Stores eigene Migrationen zur Kennzeichnung von `ticketpay_analytics` und `get_analytics`                                                                                                                                                                                                                                                                                       | Entscheid F-11                                                |

- Für Drizzle werden `schema.ts` und `migrations/meta` bei jeder Migration so gepflegt wie im bestehenden Paket.
- Lokal muss vorher 0006 in `obstore` eingespielt werden, sonst scheitern 0014 bis 0017 und die Tests.
- Die Migrationsliste 5.1 des Segmentplans (0006 bis 0013 mit anderen Inhalten) ist überholt und wird in T-05 an diese Tabelle angepasst.

### 10.2 Umsetzungsschritte

| Schritt | Inhalt                                                                                                                                                                                 | Liefert                                         | Abhängig von            |
| ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------- | ----------------------- |
| T-S4-00 | Entscheidungen aus Abschnitt 11 mit ihren Vorgaben bestätigen; Audit 5.1, Segmentplan 2.1 und 5.1 sowie die Migrationsnummern des Artikelplans fortschreiben (T-05)                    | verbindliche Nummern und Parameter              | –                       |
| T-S4-01 | 0006 lokal einspielen, Stufe 1 neu laden (T-Q5), Stufe 2 und 3 abnehmen                                                                                                                | Voraussetzungen                                 | Stufen 1 bis 3          |
| T-S4-02 | Identitätsauflösung: `chip_user` nur für primäre Zuordnung; Merkmalposten 50012 im selben Lauf                                                                                         | Filter und Merkmale                             | 0014                    |
| T-S4-03 | Stufe 3 liefert 50001 für `get:transaction_items`, `get:tag_assignments`, `get:tag_sessions` (T-30) und die Kontrollsummen 50074                                                       | Herkunftsdatensätze                             | Stufe 3                 |
| T-S4-04 | 0010 und 0011 mit Seeds; Einheitstests für die Matrix und für 50106                                                                                                                    | Einrichtung                                     | T-S4-00                 |
| T-S4-05 | 0012 und Jobs 1 bis 6; Tore Q-01 bis Q-09 gegen die lokalen Daten grün                                                                                                                 | Fakten                                          | T-S4-03, T-S4-04        |
| T-S4-06 | 0013 und Jobs 7, 9 bis 11; Tore Q-10 bis Q-14; Abgleichsregeln                                                                                                                         | Aggregate, Veröffentlichung                     | T-S4-05                 |
| T-S4-07 | Report-Generator auf Sichten umstellen; Tor Q-24; `analytics-core` umstellen                                                                                                           | Bericht aus einer Rechenstelle                  | T-S4-06                 |
| T-S4-08 | 0015 und Job 8 (`lifecycle_project`); Tore Q-16 bis Q-18                                                                                                                               | Lebenslaufposten ohne Kundenbezug               | T-S4-06                 |
| T-S4-09 | 0014, Rest von 0015; Jobs 12 bis 17 auf synthetischen Daten; Tore Q-20 bis Q-23 und Q-25                                                                                               | Kundenschicht bereit                            | T-S4-02, T-S4-08        |
| T-S4-10 | T-34 (Identitätslauf über alle Editionen) veröffentlichen; Freigabe des Zwecks `ANALYTICS_AGG`; Jobs 12 bis 15 erstmals auf echten Daten; Job 16 erst nach Freigabe der Version (F-P1) | Kundenkennzahlen als Aggregat, danach Snapshots | T-34, Datenschutz, F-P1 |
| T-S4-11 | 0016 und 0017; Segmentauswerter und Export; Datenschutztests                                                                                                                           | Segmente, Datenschutz                           | T-S4-10                 |
| T-S4-12 | Schattenbetrieb `KPI-2026.2` (Vorgängerregel) und Umschaltung                                                                                                                          | Übergangsbericht                                | S1-Linie                |
| T-S4-13 | 0018 und folgende (Belege, Buchung), Tor Q-30, Umstellung des Lesepfads                                                                                                                | eine Buchungswahrheit                           | Entscheid F-02          |

**Abnahme der Stufe 4:**

- Q-01 bis Q-19 und Q-24 sind auf den lokalen echten Daten grün.
- Ein zweiter Lauf ergibt `unchanged`.
- Die Kundenschicht ist auf synthetischen Daten abgenommen. Auf echten Daten bleibt sie gesperrt: die Jobs 12 bis 15 bis T-34 und zur Freigabe von `ANALYTICS_AGG`, Job 16 und die Segmente zusätzlich bis F-P1.

---

## 11. Offene Fragen

Jede Frage hat eine Vorgabe, die bis zur Entscheidung gilt.

| Nummer           | Frage                                                                                                                                                                                                                             | Vorgabe bis zur Entscheidung                                                                                                   | Wer entscheidet           |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ | ------------------------- |
| F-01             | Gilt die Migrationsfolge 0010 bis 0017 für Stufe 4 und 0018 und folgende für Belege und Buchung? Das korrigiert Audit 5.1, Segmentplan 5.1 und die offenen Nummern des Artikelplans.                                              | ja, wie Abschnitt 10; die Migrationen A bis D des Artikelplans liegen vor 0010                                                 | Architektur               |
| F-02             | Wer baut die Belege 50100 bis 50121 und die Buchung, und wann?                                                                                                                                                                    | nach Stufe 4 als eigene Stufe; bis dahin bleiben die Fakten die Rechenbasis                                                    | Architektur               |
| F-03             | Liegt die Tagesgrenze für alle Editionen bei 05:00 Uhr, oder gelten Zeitfenster aus `ob_event_day`?                                                                                                                               | 05:00 Uhr Ortszeit                                                                                                             | Fachbereich Festival      |
| F-04             | Zählt `claimed` im Erstverkauf (F-D5)?                                                                                                                                                                                            | zählt als verkauft (15 in OB26, 6 in OB27)                                                                                     | Fachbereich mit TicketPAY |
| F-05             | Ist das Resale-Volumen ein durchlaufender Posten (F-D6)?                                                                                                                                                                          | getrennt ausweisen, nie Ticketumsatz                                                                                           | Buchhaltung               |
| F-06             | Richtung je Gebührenart und erwarteter Zahlbetrag (F-D7, H13): Warum entspricht die Zahlung der Summe der Ticketpreise und nicht dem Auftragsbetrag, und warum kippt die Richtung zwischen OB26 und OB27?                         | Gebühren nur als Merkposten; Kundengebühr nur `ticket_fee` nach S1                                                             | Buchhaltung mit TicketPAY |
| F-07             | Wem werden Nachkäufe unter Einladungs- und Weiterverkaufsaufträgen zugerechnet: dem Käufer des Elternauftrags (Gast, Zweitkäufer) oder dem Nachkaufauftrag selbst?                                                                | dem Elternauftrag (Audit 4.3), Zählung in Q-15                                                                                 | Fachbereich Marketing     |
| F-08             | Übertrag 2020 in OB22: Einladung, früherer Kauf oder eigene Kohorte?                                                                                                                                                              | `invitation` (Audit 4.7), Kennzeichen `carryover_2020`                                                                         | Fachbereich               |
| F-09             | Widerspruch zwischen Audit 4.2 und 4.7 bei Produktpreis 0 und Ticketpreis über 0                                                                                                                                                  | zählt als verkauft, nicht als Freiticket (62 Tickets)                                                                          | Fachbereich               |
| F-10             | Bleiben Personen mit Widerspruch gegen Profiling in anonymen Aggregaten?                                                                                                                                                          | ja, nur als Zählung                                                                                                            | Datenschutz               |
| F-11             | Stilllegung des analytics-store, Umstellung der `analytics-admin-api`, Entfernen von `ticketpay_analytics` und `get_analytics`                                                                                                    | nicht befüllen, nicht erweitern, nicht entfernen                                                                               | Architektur               |
| F-12             | Ausweichlösung, falls Stufe 3 keine Herkunftsdatensätze für GET-Positionen liefert                                                                                                                                                | keine; Q-01 sperrt                                                                                                             | Architektur               |
| F-P1             | Rechtsgrundlage des Profilings                                                                                                                                                                                                    | Version bleibt `draft`; keine Snapshots, keine Segmente mit `MKT_SEGMENT`                                                      | Datenschutz               |
| F-P2             | Freigabe des Zwecks `ANALYTICS_AGG` (berechtigtes Interesse) für die Kundentabellen 50092, 50016, 50017, 50094 und 50095                                                                                                          | nicht freigegeben; Jobs 12 bis 15 laufen nur auf synthetischen Daten                                                           | Datenschutz               |
| F-P4             | Mindestalter für alkoholbezogene Kommunikation                                                                                                                                                                                    | 18                                                                                                                             | Datenschutz               |
| F-K1, F-K2, F-K3 | Frühbucherregel, Gruppengrenze, Grenzwerte für Aktualität, Häufigkeit und Wert; Segmentabbildung; Horizont der Prognose                                                                                                           | Startwerte aus 4.25; `early_bird_days_after_presale_start` 60, `early_bird_max_price_tier_relative` 0,5, `group_min_tickets` 4 | Marketing                 |
| F-K5             | Zählen Gäste für Aktivität, Aktualität und Häufigkeit?                                                                                                                                                                            | ja, über Teilnahme (`buyer_or_participant`)                                                                                    | Marketing                 |
| F-K6             | JUNE-Inventar                                                                                                                                                                                                                     | Gleichwertigkeit der Mechanismen aus 6.3                                                                                       | Marketing                 |
| F-13             | Freigabe „1 Real-Credit gleich 1 Euro“ und Behandlung der Geschenk-Credits in Kundenwert und Präferenzen                                                                                                                          | nur bei R-GET-02; Geschenk-Credits getrennt, nie Umsatz                                                                        | Buchhaltung               |
| F-14             | Buchhalterische Behandlung von nicht zurückgegebenem Pfand und verfallenem Guthaben                                                                                                                                               | Bestand, kein Umsatz                                                                                                           | Buchhaltung               |
| F-15             | Mindestzellgröße: 5 für Aggregate, 10 für Muster?                                                                                                                                                                                 | ja                                                                                                                             | Datenschutz               |
| F-16             | Teilnahme bei `chip_transfer_suspect`: Zählen beide Personen (`all_distinct`)?                                                                                                                                                    | ja, ohne Wert                                                                                                                  | Fachbereich               |
| F-17             | Bedeutung des Auftragsstatus `created` (6 Aufträge in 109459)                                                                                                                                                                     | Prüfliste, `not_concluded`                                                                                                     | Fachbereich mit TicketPAY |
| F-18             | Menge `PERSONALIZED_STATUSES` (Q1) und historische Verteilung von `personalize_status`. Audit 4.8 nennt nur `closed`, die Identitätsauflösung verwendet `closed` und `auto_closed`.                                               | wie Identitätsauflösung (`closed`, `auto_closed`); Anteil in 50069 ausgewiesen; Audit 4.8 wird angeglichen                     | Fachbereich               |
| F-19             | Bedeutung der Pfand-Merkzeilen ohne Wert (Kategorie Pfand, ohne Systemschlüssel, 0 Credits, 0 Geld; OB25 107.009 Positionen mit Menge 179.412, OB26 139.654 mit Menge 232.188): Doppelzeilen der Kasse oder eigene Becherausgabe? | `deposit_memo_policy = 'exclude'`: kein Betrag, keine Stückzahl, nur Merkposten                                                | Fachbereich mit GET       |

---

## Anhang A: Korrekturen gegenüber den Entwürfen und Profilen

| Nummer | Fundstelle                                      | Fehler                                                                                                                   | Korrektur in dieser Spezifikation                                                                                                                      |
| ------ | ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| A-01   | warehouse 7.2                                   | Erstverkauf, Nachkauf und Backoffice ohne Prüfung auf `paid`; `vouchered` wurde Erstverkauf                              | 4.4: Verkaufszweige verlangen `paid` und `approved`; `PENDING_PAYMENT` und `VOUCHER_SALE` sind eigene Arten                                            |
| A-02   | warehouse 7.2, lifecycle `FREE_TICKET_RECEIVED` | Produktpreis 0 stand vor den Verkaufszweigen und machte 62 verkaufte Tickets zugleich zu Freitickets                     | 4.4: Freiticket über das Produkt nur bei Ticketpreis 0                                                                                                 |
| A-03   | finance 4.3                                     | `uninvited` als Einladung gezählt (67 Aufträge, 360 Tickets)                                                             | eigene Art `WITHDRAWN`, ungültig (365 Tickets einschließlich 5 mit Ticketstatus `uninvited`)                                                           |
| A-04   | finance 4.5                                     | `PosRefund` stand vor Pfand im CASE; Pfandrücknahmen landeten im Kassenumsatz                                            | 50106: Systemschlüssel und Kategorie vor der Transaktionsart                                                                                           |
| A-05   | finance 1.2 und 4.6                             | Pfand OB25 54.995 (nur Systemschlüssel); Brückenzeilen ohne `PosRefund`                                                  | Pfand gleich Systemschlüssel oder Kategorie, Richtung nach dem Vorzeichen des Werts: OB25 54.695,00, OB26 63.933,00                                    |
| A-06   | finance 1.2                                     | „Kopf bei `Canceled` genullt“, 13.970 Abweichungen                                                                       | Köpfe tragen Werte; 13.811 Abweichungen bei Real-Credits, 13.873 über alle Wertspalten; Regel „nie summieren“ bleibt                                   |
| A-07   | warehouse G06 und 7.12, Datenprofil             | offenes Guthaben 94.965 / 84.870, Geschenk 23.307 / 25.917                                                               | 85.680,99 / 73.084,77 und 23.423,40 / 25.886,30                                                                                                        |
| A-08   | lifecycle LC-06, Datenprofil                    | Kassenaufladung 1.472.345 / 1.352.568; Aufladung mit Ticket unklar abgegrenzt                                            | netto 1.473.095,00 / 1.352.833,00; mit Ticket einschließlich `TicketOnlineValueActivation` 989.200,10 / 1.260.855,00; online 835.895,00 / 1.387.200,00 |
| A-09   | warehouse 5.6, lifecycle `CHIP_TOPUP`           | Einlassguthaben, Korrektur und Umbuchung fehlten                                                                         | eigene Bewegungsarten und Ereignisarten `CHIP_GIFT_AT_ENTRY`, `CHIP_ADJUSTMENT`                                                                        |
| A-10   | lifecycle 4.5                                   | `all_distinct` erzeugte bei nicht auflösbarem Zweitanker eine zusätzliche Zeile ohne Kunden                              | 4.22: zweiter Zweig nur bei `c2 IS NOT NULL`                                                                                                           |
| A-11   | lifecycle 4.6                                   | Summen ohne Filter auf die Ereignisart, Doppelzählung über Auftrags- und Ticketposten                                    | `owned_measures` je Ereignisart, Summen je Ereignisart, Prüfregel Q-18                                                                                 |
| A-12   | lifecycle 2.3                                   | Abgrenzung von Chip-Kauf und Rückgabe unklar                                                                             | 5.3: `Pos` mit `Ok` oder `Refunded` ist Kauf, `PosRefund Ok` ist Gegenposten                                                                           |
| A-13   | finance 4.9                                     | Filter `primary_identity` in `quality_flags` existiert nicht und ist logisch falsch                                      | E-16: Anker nur an primärer Zuordnung; Filter in der Identitätsauflösung nachziehen                                                                    |
| A-14   | finance 4.9, lifecycle KP-02                    | Kundenstatus `erased` gibt es nicht                                                                                      | Sperre über Beobachtungsstatus `erased` und `privacy_blocked`                                                                                          |
| A-15   | warehouse 7.19                                  | Kundenzuordnung über `ob_customer_source_link` statt über Cluster; der Join bricht bei manueller Verknüpfung ohne Rolle  | 4.21: Cluster als Hauptquelle, manuelle Verknüpfung mit Vorrang, ohne Rolle nur Prüfposten                                                             |
| A-16   | warehouse 3.7                                   | `v_dim_customer` in 0011 nutzt `privacy_blocked` aus 0013                                                                | `privacy_blocked` in 0014, `v_dim_customer` in 0015                                                                                                    |
| A-17   | lifecycle 8                                     | Löschen und Neuschreiben von Posten widerspricht Anfügetrigger und Schlüssel; ein Neubau hätte die Posten wieder erzeugt | E-13: an den Lauf gebundene Posten, Sperre über `erased` in der Zuordnung, keine Ersatzposten                                                          |
| A-18   | lifecycle 3.1                                   | Nummer `50007a` ist nicht zulässig                                                                                       | 50049                                                                                                                                                  |
| A-19   | alle Entwürfe                                   | Nummern 50067 bis 50090 mit widersprüchlicher Bedeutung                                                                  | Abschnitt 3.2 ist verbindlich                                                                                                                          |
| A-20   | finance Q-C01                                   | Kundenjobs an den Finanzabgleich gebunden                                                                                | E-10: nur T-34, Freigabe des Zwecks und für Profiling die freigegebene Version                                                                         |
| A-21   | finance 4.10                                    | Besuch nur über Kassenvorgang                                                                                            | 4.16: alle Signale aus Audit 4.9, gesteuert über `visit_sources`                                                                                       |
| A-22   | lifecycle                                       | Kundenkennzahlen ganz von nicht gelieferten Belegen abhängig                                                             | E-02: Fakten als Rechenbasis, Belege später mit Tor Q-30                                                                                               |
| A-23   | alle Entwürfe                                   | Transaktionsarten `BusinessCaseTo` und `BusinessCaseFrom` nicht dokumentiert                                             | 50106 mit Transaktionsart als Schlüssel                                                                                                                |
| A-24   | Datenprofil                                     | Trinkgeld und Direktzahlung ohne Abgrenzung                                                                              | Trinkgeld gleich Schlüssel oder Kategorie (OB25 5.645,89, OB26 1.672,50); Direktzahlung über alle Kassenpositionen (21.222,91 und 213.186,30)          |
| A-25   | Datenprofil                                     | Aufladung real gesamt 3.297.440 / 4.000.623                                                                              | 3.298.190,10 / 4.000.888,00 (netto, einschließlich zurückgegebener und wieder gebuchter Aufladungen)                                                   |

---

## Korrekturen durch Prüfung

Geprüft am 28.09.2026 mit lesenden SQL-Abfragen auf `tpstore`, `getstore`, `obstore` und `analysis` (dort nur `dblink`, keine Tabellen angelegt) sowie durch Code-Lektüre von `packages/openbeatz-store/migrations/0000` bis `0006`, `packages/identity-resolution/src/observations.ts` und `config.ts`, `packages/analytics-core/src/index.ts` und des Report-Generators. Alle anderen Referenzwerte der Vorfassung haben sich bestätigt, unter anderem Tabelle 2.2, die ganze Tabelle 2.3, die Weiterverkaufs-, Umpersonalisierungs- und Stornozahlen, die Zahlungssummen, alle GET-Flüsse, das offene Guthaben, Kasse, Pfand netto, Trinkgeld, Rabatt, Direktzahlung, die Ausgabe je Chip, Brücke und Statuskonflikte, die Tagesgrenze, die Hauptaufträge und Q-24.

| Nummer | Stelle                                     | Befund der Prüfung                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | Korrektur                                                                                                                                                                                                                                                                                             |
| ------ | ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| K-01   | Q-19                                       | Gültige Einladungstickets OB24 sind 6.041, nicht 6.039 (Widerspruch zu Tabelle 2.3; gemessen 6.041). Q-19 hätte als sperrendes Tor fehlgeschlagen.                                                                                                                                                                                                                                                                                                                                                                                                                  | Q-19 auf 6.041 gesetzt.                                                                                                                                                                                                                                                                               |
| K-02   | 2.5, 4.13, 4.14, Q-05                      | Pfandregel falsch. Die OB25-Positionen der Kategorie Pfand ohne Systemschlüssel mit −305 Credits haben **positive** Menge (54 Positionen). Die Regel „negative Menge ist Rücknahme“ hätte sie als Ausgabe gebucht. Zusätzlich gibt es Pfand-Merkzeilen ohne Wert: OB25 107.009 Positionen mit Menge 179.412, OB26 139.654 mit Menge 232.188. Mit der Vereinigungsregel wären sie in die Stückzahl gegangen, und Ausgabe, Rücknahme und Rücklaufquote wären um etwa 75 % verfälscht worden. Die Referenzstückzahlen der Vorfassung stammen nur aus Systemschlüsseln. | Richtung über das Vorzeichen des Werts; neue Betragsart `DEPOSIT_MEMO` mit `line_kind = 'memo'`; Stückzahlen nur aus Systemschlüsseln; Parameter `deposit_memo_policy`; 50106-Schlüssel um `value_sign` erweitert; neue Frage F-19; Q-05 prüft die Stückzahlen.                                       |
| K-03   | 4.13, E-09, Q-01, Q-09                     | 50106 deckte nicht alle Kombinationen ab: `Info Ok` (OB25 113.366, OB26 75.499), `DeviceReturned Ok` (670 / 678), `Document Ok` (2) und `Canceled`-Vorgänge ohne Position fehlten. Q-09 hätte jede Veröffentlichung gesperrt.                                                                                                                                                                                                                                                                                                                                       | Zeilen mit Ziel `none` ergänzt; Statusklasse `canceled` und Positionsart `none` zulässig.                                                                                                                                                                                                             |
| K-04   | 2.5, 4.15, Q-06, 7.3                       | In OB26 laufen die Auszahlungen am Stichtag noch (letzte am 28.09.2026). Ein sperrendes Tor mit festen Werten wäre beim nächsten GET-Lauf fehlgeschlagen. Die Vorfassung nannte OB25 und OB26 statisch.                                                                                                                                                                                                                                                                                                                                                             | Die Tore vergleichen gegen die Kontrollsummen 50074 desselben Laufs; feste Werte nur als Abnahme zum Stichtag; Signal `payout_open` in 50069.                                                                                                                                                         |
| K-05   | 4.5                                        | `status_conflict_get` war für ungebrückte Tickets wahr, sobald das Ticket ungültig ist (`coalesce(gt.cancelled,false)`), also massenhaft falsche Konflikte in OB22 bis OB24 und OB27.                                                                                                                                                                                                                                                                                                                                                                               | Konflikt nur, wenn eine Brücke besteht. Test ergänzt.                                                                                                                                                                                                                                                 |
| K-06   | 2.4, 4.3, R-TP-05                          | Bezahlte, nicht zustande gekommene Aufträge in OB27 fehlten (6 Aufträge mit 165.728 Cent). `timedout` mit vollständig erstatteter Zahlung ist in OB26 22, nicht 21.                                                                                                                                                                                                                                                                                                                                                                                                 | Werte ergänzt und korrigiert.                                                                                                                                                                                                                                                                         |
| K-07   | 2.4                                        | „7.356 bezahlte Aufträge ohne Zahlung vor dem 04.12.2025 (2.239.143 Euro)“ ließ sich nicht nachmessen. Gemessen wurden 7.422 bezahlte Kaufaufträge ohne Transaktion (Shop 7.006, Nachkauf 412, Backoffice 4) mit Auftragsbetrag 2.257.572,50 Euro und Ticketpreissumme 2.204.946 Euro.                                                                                                                                                                                                                                                                              | Gemessene Werte eingesetzt; die Maße sind getrennt benannt.                                                                                                                                                                                                                                           |
| K-08   | 2.4, 4.6, Q-15                             | Nachkäufe unter Nicht-Kaufaufträgen waren nur für OB26 und für Weiterverkauf in OB23 genannt. Es gibt sie in allen Editionen: unter Einladungen zum Beispiel OB23 1.212 Tickets mit 4.070.390 Cent, OB24 589, OB25 255, OB27 2; unter Weiterverkäufen OB24 72, OB25 27; dazu Eltern `approved` ohne Zahlung (OB25 8, OB26 4), `vouchered` (OB24 5) und `refunded` (OB23 3).                                                                                                                                                                                         | Vollständige Tabelle in 2.4; Q-15 verweist darauf.                                                                                                                                                                                                                                                    |
| K-09   | 2.4, 4.11, R-TP-04                         | „Gebühr ohne Auftrag nur `accessibility_fee`“ ist unvollständig. Es gibt 9 Gebühren ohne Auftrag (dazu `ticket_fee` OB25, `chargeback_bank_fee` und `shipping_fee_eu` OB23, `commission_fee` und `refund_fee` OB24).                                                                                                                                                                                                                                                                                                                                                | Liste vervollständigt.                                                                                                                                                                                                                                                                                |
| K-10   | 2.5, R-GET-03                              | 13.811 Abweichungen gelten nur für Real-Credits. Über alle Wertspalten sind es 13.873, alle mit Status `Canceled`.                                                                                                                                                                                                                                                                                                                                                                                                                                                  | Beide Werte mit Abgrenzung genannt.                                                                                                                                                                                                                                                                   |
| K-11   | 2.1                                        | Es gibt 15 lokale Analysetabellen (je 5 in drei Schemas), nicht 14.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | korrigiert                                                                                                                                                                                                                                                                                            |
| K-12   | 2.2                                        | Die Formulierung „Ticketstatus: zusätzlich …“ legte 17 Ticketstatus nahe. Gemessen sind 15, `created` und `declined` gibt es nur am Auftrag.                                                                                                                                                                                                                                                                                                                                                                                                                        | Beide Listen ausgeschrieben, Kanäle ergänzt.                                                                                                                                                                                                                                                          |
| K-13   | 4.18                                       | Die Euro-Werte am gleichen Stichtag (2,26 und 1,84 Millionen Euro) gelten für alle Kategorien (17.142 beziehungsweise 13.227 Tickets). Die Vorfassung stellte sie neben die Zahl der Eintrittstickets.                                                                                                                                                                                                                                                                                                                                                              | Werte richtig zugeordnet; Eintrittszahlen als Namensregel gekennzeichnet.                                                                                                                                                                                                                             |
| K-14   | 5.3, 3.6                                   | `ORDER_PURCHASE` verlangte kein verkauftes Ticket. Das weicht von den Hauptaufträgen in 2.4 ab (OB26 21.416 gegen 21.224, 192 bezahlte Aufträge nur mit Freitickets).                                                                                                                                                                                                                                                                                                                                                                                               | Bedingung „mindestens ein verkauftes Ticket“ über `is_main_order`; goldener Fall ergänzt.                                                                                                                                                                                                             |
| K-15   | E-10, 5.8, 6.1, 7.1, 10.2                  | Widerspruch: E-10 verlangte für alle Kundenjobs eine Version `approved` (also F-P1), obwohl 50016, 50094 und 50095 zum Zweck `ANALYTICS_AGG` ohne Profiling gehören und 6.1 dafür nur T-34 nennt.                                                                                                                                                                                                                                                                                                                                                                   | Zwei Freigabestufen (E-10 a und b); neue Frage F-P2 für die Freigabe von `ANALYTICS_AGG`; Jobtabelle und Abnahme angepasst.                                                                                                                                                                           |
| K-16   | 5.1, 5.3, Q-17, Q-21                       | Der Grundsatz „jede Messspalte hat genau eine besitzende Ereignisart“ war falsch: `credits_real` und `credits_gift` gehören acht Ereignisarten mit entgegengesetzten Vorzeichen (Zufluss positiv gegen Belastung positiv). Q-21 hätte außerdem bei `entitlement_delta` (`all_distinct`, bis zu zwei Kunden je Posten) immer fehlgeschlagen.                                                                                                                                                                                                                         | Spalten `sign_convention` und `conserved_measures` in 50091; Summen nur je Ereignisart; Q-21 nur über `conserved_measures`; Vorzeichen von `CHIP_PAYOUT` festgelegt.                                                                                                                                  |
| K-17   | 4.22                                       | `min(l.verification)` auf Text ergibt bei gemischten Stufen `manual_verified`, weil der Wert alphabetisch vor `rule_verified` liegt. Die schwächste Stufe ist aber `rule_verified`.                                                                                                                                                                                                                                                                                                                                                                                 | `verification_rank` in 50092; Minimum über den Rang.                                                                                                                                                                                                                                                  |
| K-18   | 4.26, 3.8                                  | Die Kohortenabfrage zählte `customers_in_cohort` nur unter Kunden mit Zeile in der Zieledition. Die Kohortengröße schrumpfte dadurch, und die Bindungsquote war verfälscht. `ob_customer_event_stat_run` und `edition_seq` an 50016 waren nicht definiert. Die Unterdrückung prüfte nur die Kohortengröße.                                                                                                                                                                                                                                                          | Größe getrennt berechnet, Raster über alle Editionen, Funktion definiert, `edition_seq` ergänzt, Unterdrückung je Zelle (`suppressed_mask`).                                                                                                                                                          |
| K-19   | 4.22, 4.23                                 | `visited` war für Nicht-Teilnehmer nicht festgelegt, also leer. `bool_or(visited IS NULL)` hätte `returning_visitors` in jeder Edition leer gemacht.                                                                                                                                                                                                                                                                                                                                                                                                                | `visited` ist falsch, wo Besuch bestimmbar ist; 4.23 prüft die Datenlage statt leerer Werte.                                                                                                                                                                                                          |
| K-20   | 4.24                                       | `bought_prev` und `bought_before` waren nicht definiert. Fehlende Editionen im Raster und leere `lag`-Werte waren nicht behandelt.                                                                                                                                                                                                                                                                                                                                                                                                                                  | Definiert, `coalesce` ergänzt, Raster beschrieben.                                                                                                                                                                                                                                                    |
| K-21   | 4.25, 3.3                                  | Der Wert war leer, sobald `gift_credit_policy` nicht `separate` war (CASE ohne ELSE) oder `ticket_net_cents` fehlte, zum Beispiel bei reinen Cashless-Kunden. Die Bedingung prüfte die Geschenkregel statt der Normalisierung. Grenzwertfelder: Der Segmentplan sieht 5 Einträge vor, die Funktionen verwenden 4. `early_bird_max_price_tier_relative` fehlte in 50007.                                                                                                                                                                                             | `coalesce` und Bedingung `monetary_basis` plus `credit_normalization_verified`; genau 4 Schwellen mit Prüfregel; Feld ergänzt.                                                                                                                                                                        |
| K-22   | 4.5, 3.3                                   | `v.admission_category_paths` wurde verwendet, war aber nicht definiert.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Feld in 50007 ergänzt.                                                                                                                                                                                                                                                                                |
| K-23   | 3.6, 4.4, 5.3                              | `TICKET_SOLD` übernahm Beträge aus dem Fakt, der bei heute stornierten Tickets 0 trägt. Der Ursprungswert eines stornierten Verkaufs war damit nicht darstellbar. `was_sold_origin` beachtete `exclude_from_kpi` nicht, und Q-16 wäre in dieser Einstellung fehlgeschlagen.                                                                                                                                                                                                                                                                                         | Spalten `origin_*_cents` in 50077; `TICKET_SOLD` und `TICKET_CANCELLED` nutzen sie; Regel für den Übertrag 2020 angeglichen.                                                                                                                                                                          |
| K-24   | 2.5, 2.6, 3.6, 4.16, 5.3, 5.5, 6.1         | Alle 88.802 Tag-Zuordnungen sind `TicketScan Ok` ohne Zeitpunkt (`source_created_at` leer). Das Signal `get_assignment_scan` kann keinen Tag belegen. `CHECK_IN` war nicht auf die Eintrittskategorie beschränkt, obwohl Campingpässe gescannt werden.                                                                                                                                                                                                                                                                                                              | Zeitqualität `edition_only`; Chips je Tag nur aus Validierung und Zutrittskontrolle; `CHECK_IN` nur für die Eintrittskategorie; `is_admission_category` in 50082.                                                                                                                                     |
| K-25   | 3.2, 10.1                                  | Der Tabellenname von 50013 wich vom Segmentplan ab (`ob_customer_consent` statt `ob_customer_consent_projection`).                                                                                                                                                                                                                                                                                                                                                                                                                                                  | angeglichen                                                                                                                                                                                                                                                                                           |
| K-26   | E-14, 3.2, 10.1, F-01                      | Nummernkollision der Migrationen: Segmentplan 5.1 belegt 0010 bis 0013 mit anderen Inhalten (Profil, Kennzahlen, Segmente, Datenschutz), und der Artikelplan hat für die Migrationen A bis D keine Nummern. Das Datenschutzprotokoll war doppelt geplant (`ob_privacy_audit` gegen 50097).                                                                                                                                                                                                                                                                          | Fortschreibung von Segmentplan 5.1 in T-05; Artikelplan-Migrationen vor 0010; nur ein Protokoll (50097). Keine Kollision bei den Tabellennummern: 50025 bis 50029, 50047 bis 50049, 50067 bis 50097 und 50103 bis 50106 sind frei. 50040 ist die Katalognummer „OB Location“ und wird hier umgesetzt. |
| K-27   | 2.1, 3.1, E-03                             | Die Buchungstabellen liegen im Schema `openbeatz_ledger` (in 3.1 nicht genannt). `ob_posting_line` hat eine Spalte `customer_row_id`, die E-03 in 0018 unterlaufen könnte.                                                                                                                                                                                                                                                                                                                                                                                          | Schema ergänzt; Regel für 0018 in E-03.                                                                                                                                                                                                                                                               |
| K-28   | 2.7, 5.2, F-18                             | Die Inhaberregel weicht ab: Audit 4.8 nennt `personalize_status='closed'`, der Code verwendet `closed` und `auto_closed` (`config.ts:37`).                                                                                                                                                                                                                                                                                                                                                                                                                          | Offenlegung und Vorgabe in F-18.                                                                                                                                                                                                                                                                      |
| K-29   | E-12, E-13, 3.5, 3.8, 5.7, 5.8, Q-12, Q-25 | Datenschutzlücken: Sekundärunterdrückung nur zeilenweise (Rückrechnung über Spalten und Summen möglich); `v_customer_kpi_latest` filterte weder Minderjährige noch Widerspruch; bei Mustern war ein fehlendes Altersband nicht ausgeschlossen; der Löschpfad kollidierte mit den Anfüge- und Fence-Triggern; der Klartextwächter deckte die Stufentabellen nicht ab; die Klartextspalten `site_name` und `unit_name` waren nicht ausdrücklich ausgeschlossen.                                                                                                       | Alles ergänzt, Tests in 8.2.                                                                                                                                                                                                                                                                          |
| K-30   | 8.2                                        | Es fehlten Tests zu K-02 bis K-24 (Pfandvorzeichen, Merkzeilen, `Info`, Konflikt ohne Brücke, Rang der Identitätsstufe, Kohortengröße, `visited`, reiner Cashless-Kunde, Hauptauftrag nur mit Freitickets, Campingscan, Prüfung der Migrationsnummern).                                                                                                                                                                                                                                                                                                             | ergänzt                                                                                                                                                                                                                                                                                               |
| K-31   | 2.3, 4.4                                   | Die Grenze „höchstens 1.563“ für den Regelwechsel ließ sich nicht aus den Daten nachvollziehen. Gemessen sind die Kandidaten je Edition (Verkaufsherkunft, Verkaufsstatus, Preis 0): 30 / 945 / 166 / 273 / 1.649 / 5.                                                                                                                                                                                                                                                                                                                                              | Grenze je Edition aus den Messwerten, abzüglich erkannter Nachfolger.                                                                                                                                                                                                                                 |
| K-32   | 3.7, 4.18, 4.21                            | `v_item_daily_current` und `v_source_record_edition` wurden verwendet, waren aber nicht definiert. `v_data_coverage` war ohne Laufbezug. Manuelle Verknüpfungen in 50092 hatten keine Edition.                                                                                                                                                                                                                                                                                                                                                                      | Sichten definiert, Edition aus dem Herkunftsdatensatz, Widerspruch zwischen manueller Verknüpfung und Cluster als Prüfposten (Q-28).                                                                                                                                                                  |
| K-33   | Q-14, 2.5                                  | 361.486 gilt nur für `Pos Ok` in OB26. Der OB25-Wert fehlte.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | Abgrenzung genannt, OB25 279.034 ergänzt.                                                                                                                                                                                                                                                             |
| K-34   | Q-24                                       | Die Begründung „Umsatz enthielt `free`“ war unvollständig. Der Report zählt alle Tickets mit den Status `approved`, `claimed`, `sold`, `repersonalized` und `free`, einschließlich Nachfolgern mit Preis 0, ohne Prüfung von Auftragsstatus und `paid` (bestätigt: 47.899 / 581.058.210 und 45.183 / 581.009.310).                                                                                                                                                                                                                                                  | Begründung präzisiert.                                                                                                                                                                                                                                                                                |

**Nicht geprüft** (übernommen, nur mit Abgleich über die Namensregel oder aus Profilen): Eintrittswerte und Check-in-Quoten je Edition in 2.4, Übertrag 2020 (9.377 und 4.488), Chips ohne Ticket und ohne Zuordnung, Anteil 84,1 % Kaufauftrag, Kategoriedrift, Verdichtung der Chip-Käufe, 11.119 Tickets mit Zeitnäherung, Vorverkaufsanteile OB26 und R-GET-02 je Position. Die Tore Q-03, Q-04 und Q-29 messen diese Werte beim ersten Lauf selbst nach.
