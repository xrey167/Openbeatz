# Historischer Komplettaufbau und Auswertung

Ziel: Einmal alle Stammdaten und Bewegungsdaten aus TicketPAY und GET historisch in die
Datenbank laden, daraus Kunden, Kunden-Lifetime, Artikel und Statistiken aufbauen, alles
vollständig evaluieren und danach die Auswertung 2026 liefern.

## 1. Umfang

| Quelle    | Objekt     | Umfang                                                                                                                                                                                                              |
| --------- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| TicketPAY | Events     | 33962 OB22, 79556 OB23, 94978 OB24, 109459 OB25, 109885 OB25 (zweites Event „- Open Beatz Festival 2025 -“), 118605 OB26, 125447 OB27 (Vorverkauf läuft), 108756 Test (nur geladen, in Auswertungen ausgeschlossen) |
| TicketPAY | Stammdaten | Shop, Events, Produkte, Kampagnen, Gutscheine                                                                                                                                                                       |
| TicketPAY | Bewegungen | Aufträge, Tickets, Zahlungen, Gebühren, Stornos, Besucher-Snapshot                                                                                                                                                  |
| GET       | Projekte   | 676af5b6-… OB25, 110b2730-… OB26                                                                                                                                                                                    |
| GET       | Stammdaten | Projekt, Buchungskategorien, Steuersätze; Units, Sites, Produkte, Varianten abgeleitet aus Bewegungen (Migration get-store 0006, der Key sieht keine Stammdaten-Endpunkte)                                          |
| GET       | Bewegungen | Tickets, Tag-Zuordnungen (Chip ↔ Ticket), Transaktionen mit Positionen                                                                                                                                              |
| OpenBeatz | Kanonisch  | Brücke TicketPAY-Ticket ↔ GET-Ticket, Kunden (Identity Resolution), Artikel und Kategorien, Event-Mapping, Kennzahlen                                                                                               |

Zeitraum TicketPAY: `created_iso` ab 2019-01-01 (das älteste Event wurde 2020 angelegt),
fensterweise Export mit Halbierung bei der 10.000er-Grenze.

## 2. Ablauf (Teilaufgaben in Reihenfolge)

1. **TicketPAY historisch laden**: `source-store-loader --only-ticketpay` mit allen Event-IDs.
   Idempotent: unveränderte Datensätze erzeugen keine neue Revision.
2. **GET OB26 abschließen**, danach **GET OB25 laden** (eigener Lauf, nur Projekt OB25).
3. **GET-Stammdaten ableiten** (`--derive-get`) nach dem letzten GET-Lauf, damit alle
   Positionen und Transaktionen ihre Produkte, Varianten, Sites und Units finden.
4. **Vollständigkeit prüfen**: Store-Zeilen gegen API-Zählungen je Event/Projekt und Ressource,
   Summen, Verknüpfungsquoten, Wiederholungslauf für Gebühren (bekannte Abweichung zwischen
   zwei Läufen: 126.940 vs. 126.954 gelesen, 126.972 im Store; Offset-Paging mit Duplikaten).
5. **Brücke TicketPAY ↔ GET**: `tp_ticket.barcode_hmac` = `get_ticket.barcode_hmac`
   (beide Stores, gleiches Secret und Domain), Abdeckung je Event/Projekt.
6. **Kunden (Identity Resolution)** nach `docs/openbeatz-identity-resolution-spec.md`:
   Beobachtungen je Rolle (Käufer, Ticketinhaber, Chip-Nutzer) aus den API-Daten, nur
   HMAC-Schlüssel im Store, stufenweise Regeln, Konfliktschutz, Review-Queue. Ohne SSO,
   SSO-ID wird nachgetragen, sobald vorhanden.
7. **Kunden-Lifetime**: je Kunde Erst- und Letztkauf, Anzahl Festivals (Editionen mit Ticket),
   Tickets, Ticketumsatz, Zusatzartikel, GET-Umsatz (Gastro/Cashless über Chip-Session),
   Aufladungen, Check-in-Quote, Wiederkehrerquote je Edition.
8. **Artikel**: kanonische Artikel und Kategoriebaum nach
   `docs/openbeatz-article-structure-plan.md` (Workflow-Ergebnis), Zuordnung jedes
   TicketPAY-Produkts, jeder Gebührenart und jedes GET-Produkts.
9. **Statistiken** je Edition: verkaufte Tickets gesamt und nach Kategorie, Zusatzartikel nach
   Artikel, Stornos, Gebühren, Zahlarten, Kampagnen, Gastro nach Artikel und Kategorie,
   Aufladungen/Auszahlungen, Kunden neu vs. wiederkehrend.
10. **Evaluation**: Plausibilitäts-Workflow über alle Dimensionen mit adversarialer Prüfung;
    Beispieldatensätze aller Objekte (maskiert, nur lokal).
11. **Report 2026** (Edition OB26, TicketPAY-Event 118605, GET-Projekt OB26).

## 3. Definitionen für die Auswertung

- **Verkauftes Ticket**: `tp_ticket` des Events, Auftrag bezahlt, Ticket nicht storniert.
  Stornos (`tp_cancellation`) werden getrennt ausgewiesen, Testevent 108756 ausgeschlossen.
- **Kategorie**: Kategorie des kanonischen Artikels (Festivalticket, Tagesticket, VIP, Camping,
  Parken, Upgrade, Merchandise, Gutschein, Sonstiges), Zuordnung laut Artikelplan.
- **Zusatzartikel**: alle TicketPAY-Artikel, die kein Eintrittsticket sind
  (Camping, Parken, Upgrades, Merchandise, Pakete usw.).
- **Umsatz**: Ticketpreis brutto in Cent aus TicketPAY; Gebühren getrennt; GET-Umsatz in
  echten Credits (`real_credits_gross`), Geschenk-Credits getrennt.
- **Kunde**: Cluster der Identity Resolution; ohne Freigabe der Review-Queue werden Kunden
  als Spanne ausgewiesen (untere Grenze = nur automatische Verknüpfungen).

## 4. Datenschutz

- Stores enthalten keine Klartext-PII; Kundenschlüssel sind HMACs mit eigenem Identity-Secret.
- Berichte enthalten nur Aggregate; Beispieldatensätze sind maskiert und bleiben lokal.
- Die in diesem Chat übertragenen API-Schlüssel sollten nach Abschluss rotiert werden.
