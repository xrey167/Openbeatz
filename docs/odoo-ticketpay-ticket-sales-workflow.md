# TicketPAY to Odoo: Ticketverkauf, Kunden und Erlös-Soll-Ist

Stand: 25.09.2026. Das ist der fachliche Zielablauf und die derzeit verifizierte
Einrichtungsgrenze. Es behauptet keine fertige Live-Synchronisation oder
buchhalterische Freigabe.

## Odoo-Zielmodell

- `product.template` / `product.product`: wiederverwendbare Artikelstämme und
  Varianten (Ticketart, Gültigkeit, Camping- oder Upgrade-Option). TicketPAY-
  Produkt-ID und Preisstufe gehören in eine externe Referenz, nicht in den
  sichtbaren Artikelnamen.
- `res.partner`: Organisationen wie Vereine, Sponsoren und Lieferanten als
  Unternehmen; zugehörige natürliche Personen als Kontakte mit `parent_id`.
  Der Ticketkäufer ist nicht automatisch der Ticketinhaber.
- Verkaufszeile: ein verkauftes Produkt plus Menge, Steuer und eine analytische
  Verteilung pro OB26-Projekt, Erlösbereich und Erlösposition.
- TicketPAY-Order-/Payment-Referenz: externe Quell-ID und Status zur
  Abstimmung. Nicht jede Bestellung muss als eigener Odoo-Kunde oder als
  einzelne Odoo-Rechnung repliziert werden.
- Kontoauszug/Auszahlung: TicketPAY-Auszahlung über ein Verrechnungskonto
  gegen die Bank abstimmen; Gebühren und Erstattungen gesondert nach
  Buchhaltungsfreigabe erfassen. Der Netto-Auszahlungsbetrag ist nicht der
  Brutto-Ticketumsatz.

## Kunden und personenbezogene Daten

1. Vereine, Sponsoren und Firmen werden als Unternehmen mit einer oder mehreren
   Kontaktpersonen erfasst. Duplikate über normalisierte E-Mail und vorhandene
   externe Kontakt-ID prüfen; keinen neuen Datensatz allein wegen anderer
   Schreibweise erzeugen.
2. Bei B2C-Tickets ist die bestellende/zahlende Person der Käufer; Namen auf
   einzelnen Tickets können Begleitpersonen sein. Diese nicht automatisch als
   Debitoren/Kontakte anlegen.
3. Käuferkontakte nur dann in Odoo anlegen oder aktualisieren, wenn ein
   definierter Zweck besteht (z. B. Rechnung, Support oder ausdrücklich
   freigegebene Kommunikation). Nur benötigte Felder übernehmen, stabile
   TicketPAY-/SSO-Referenz zur Deduplizierung verwenden und Zugriffe begrenzen.
   Newsletter-Einwilligung nie aus einem Kauf oder einem Ticket ableiten.
4. Für eine reine Erlösabstimmung genügt oft eine tägliche/periodische
   aggregierte Verkaufsbuchung samt TicketPAY-Exportreferenz. Ob stattdessen
   Einzelaufträge oder Einzelrechnungen zu erfassen sind, muss mit der
   Buchhaltung/Steuerberatung anhand der tatsächlich von TicketPAY ausgestellten
   Belege und der Belegpflicht festgelegt werden.

## Erlöspositionen: sichere Vorbelegung

Die OB26-Struktur besitzt eine eigene Erlösdimension `Kostenpositionen` und
den Bereich `OB26-AREA-15 Einnahmen`:

- Ticketprodukte aus `DAY TICKETS`, `TWO DAYS TICKET`, `WEEKEND TICKETS` und
  den entsprechenden VIP-Ticketgruppen: Vorschlag
  `OB26-26-15-023 Ticket Einnahmen`.
- Produkte aus `FREE TICKETS`: Vorschlag
  `OB26-26-15-024 Ticket Einnahmen Free Tickets`; Kontingent und Nullumsatz
  müssen geprüft werden.
- Camping, Schließfächer, Zusatzartikel, Upgrade, Anwohner, Weiterverkauf und
  Vor-Ort-Verkauf bleiben ohne fachlich bestätigte Erlösposition auf
  „Prüfung“. Ein Artikel-Match ist keine Erlöszuordnung.

Diese Vorschläge stehen zusätzlich im TicketPAY-Crosswalk. Die tatsächliche
steuerliche Zuordnung und Odoo-Erlöskonten müssen vor Aktivierung geprüft
werden. TicketPAY-Preise in Cent und Quell-Steuersätze werden nicht als
freigegebener Verkaufspreis bzw. Odoo-Steuer übernommen.

## Aktueller technischer Zustand

- Das OB27-TicketPAY-Produktregister umfasst 330 Einträge; 291 Artikel-Matches
  sind hoch, 29 mittel und 10 ungeklärt. Das Register enthält keine
  Käufer-/Ticketinhaberdaten.
- In Odoo sind 20 nicht verkaufbare Ticketartikel-Stämme mit 125 Varianten
  (119 korrigierte Variantenreferenzen live gegengeprüft) hinterlegt. Alle
  bleiben `sale_ok = false`, `purchase_ok = false` und Preis 0, bis Artikel,
  Preis, Steuer, Erlöskonto und Veröffentlichung freigegeben sind.
- `Festivalbudget OB26 2026` hat 213 Positionen und bleibt im Status Entwurf.
  167 Kostenpositionen enthalten vorläufige, nicht freigegebene Schätzwerte
  (Summe 1,1 Mio. €); 46 Erlöspositionen sind weiterhin 0 €.
- Die drei analytischen Pläne erzwingen für Ticketkatalog-Produkte jetzt
  zusätzlich die analytischen Dimensionen `Project Plan`, `Kostenbereiche` und
  `Kostenpositionen` auf `sale_order` und `invoice`. Die Regeln sind auf die
  Produktkategorie `OpenBeatz / Ticketkatalog` begrenzt. Für Einkauf bleiben
  `purchase_order` und `bill` wie zuvor verpflichtend. Die Regeln wurden live
  im Odoo-Formular gespeichert, nach Neuladen sichtbar bestätigt und per
  read-only Audit für alle drei Pläne verifiziert.
- Beim Abruf wurden im TicketPAY-Schema persönliche Felder (z. B. E-Mail,
  Anschrift, Geburtsdatum und Ticket-/Barcodeinformationen) festgestellt.
  Die Bestellressource meldet für OB26 10.000 Datensätze (möglicher
  API-Deckel) und für OB27 7.702; Ticketdaten melden ebenfalls 10.000 bei
  OB26. Deshalb ist der volle historische Exportumfang noch nicht belegt.
  Personenbezogene Datensätze wurden durch diesen Schema-Check nicht nach
  Odoo übertragen.

## Vorführ- und Freigabereihenfolge

1. Im Budgetbericht den Bereich Einnahmen und darunter die Erlöspositionen
   zeigen. Noch keine Werte als freigegeben ausgeben, solange die 2026-Sollwerte
   nicht durch die zuständige Person bestätigt sind.
2. Eine TicketPAY-Testbestellung nur mit synthetischem DEMO-Kontakt verwenden.
   Vorläufig nicht verkaufen oder eine Rechnung buchen.
3. `sale_order`- und `invoice`-Pflichtzuordnungen sind auf allen drei Plänen
   für Ticketkatalog-Artikel konfiguriert. Als nächstes je einen nicht
   bestätigten Entwurf testen. Für jede Position ist der fachlich richtige
   Erlöscode auszuwählen, nicht nur irgendeine Kostenposition.
4. Artikel erst nach Entscheidung zu Steuersätzen, Erlöskonten, Varianten,
   Storno/Erstattung und Produktveröffentlichung aktivieren.
5. Buchhaltung klärt, ob TicketPAY bereits Kundenbelege erstellt. Erst danach
   Einzelaufträge/Rechnungen oder eine periodische Sammelbuchung konfigurieren,
   damit Umsatz und Steuer weder fehlen noch doppelt erfasst werden.
6. Soll-Ist-End-to-End erst an einem klar markierten, synthetischen DEMO-Beleg
   in Entwurf testen. Eine echte Testbuchung oder Auszahlung bleibt getrennt
   und wird nicht ohne ausdrückliche, konkrete Freigabe gebucht.

## Offene Gates

- Ein End-to-End-Entwurfstest der `sale_order`-/`invoice`-Anwendungsregeln
  steht noch aus. Produktpreise, Steuer, Erlöskonten und Verkaufserlaubnis sind
  weiterhin nicht freigegeben.
- Planbeträge für 2026: 213 Werte noch nicht freigegeben.
- TicketPAY-Komplettabgleich OB26: API-Datensatzgrenzen/zeitliche Partitionierung
  noch zu klären; Gesamtumsatz nicht aus den ersten 10.000 Datensätzen ableiten.
- Umsatzrealisierung, Steuer/Belegmodell, Erstattungen, Gebühren und
  Verrechnungskonto: Freigabe durch Buchhaltung/Steuerberatung nötig.
- Kein Buyer-/Ticketinhaber-Import nach Odoo und keine Sales-/Invoice- oder
  Buchungssynchronisation fertiggestellt.
