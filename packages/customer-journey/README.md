# Customer Journey

`@openbeatz/customer-journey` gibt die Kette **Kunde → bei TicketPAY gekaufte
Artikel → Artikel und Zahlungen bei GET** aus. Jeder Schritt zeigt die
Match-Entscheidung und die zugehörigen Datensätze. Das Paket liest nur und
schreibt nirgendwohin.

## Schnellstart

API-Keys in `.env` (im Repo-Root, ist per `.gitignore` ausgeschlossen) oder als
Umgebungsvariablen hinterlegen:

```dotenv
TICKETPAY_API_KEY=...
OPENBEATZ_GET_BEARER_TOKEN=...
TICKETPAY_EVENT_IDS_JSON=["118605"]
OPENBEATZ_GET_PROJECT_ID=123e4567-e89b-12d3-a456-426614174000
```

Event- und Projekt-IDs findest du mit:

```bash
pnpm customer-journey sources
```

Bericht ausgeben:

```bash
pnpm customer-journey report                           # Text, maskiert
pnpm customer-journey report --json journey.json       # zusätzlich alle Datensätze als JSON
pnpm customer-journey report --customer <sso-id|e-mail> # nur ein Kunde
pnpm customer-journey report --unmasked                # Barcodes, E-Mails, Chip-IDs im Klartext
pnpm customer-journey report --get-transactions project # alle GET-Transaktionen über tagSession zuordnen
```

Im Code:

```ts
import { formatJourneyReport, runCustomerJourney } from "@openbeatz/customer-journey";

const report = await runCustomerJourney(); // liest die Keys aus process.env
console.log(formatJourneyReport(report));
```

## Was abgeglichen wird

| Schritt | Verbindung                       | Regel                                                                                                            |
| ------- | -------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| K1      | Kunde → TicketPAY-Auftrag        | `sso_user_id`, sonst die E-Mail des Auftrags (klein geschrieben), sonst nur der Auftrag selbst                   |
| —       | Auftrag → Tickets, Zahlungen     | `shop_order_id` bzw. `order_id` innerhalb von TicketPAY                                                          |
| K2      | TicketPAY-Ticket → GET-Ticket    | identischer Barcode; sonst GET `externalId` = TicketPAY-Ticket- oder Auftrags-ID, nur bei `sourceName` TicketPAY |
| K3      | GET-Ticket → Chip-Session        | GET-Tag-Zuordnung mit `ticketId` bzw. `externalTicketId`                                                         |
| K4      | Chip-Session → GET-Transaktionen | `tags/{tagNr}/sessions/{zähler}/transactions` oder `tagSession` der Projekt-Transaktionen                        |
| K5      | Transaktion → Positionen         | `finances` jeder Transaktion: Produkt, Menge, Credits, MwSt, Buchungskategorie                                   |

Passt mehr als ein GET-Ticket oder beanspruchen zwei TicketPAY-Tickets dasselbe
GET-Ticket, lautet das Ergebnis `ambiguous`. Es wird dann nichts zugeordnet.
Ein Abgleich über Namen, Beträge oder Datum findet nicht statt.

Der Bericht listet außerdem TicketPAY-Tickets ohne geladenen Auftrag und
GET-Tickets aus TicketPAY ohne TicketPAY-Gegenstück.

## Grenzen

- Im Standardmodus `chip-session` wird je Chip der Endpunkt
  `tags/{tagNr}/sessions/{zähler}/transactions` abgefragt. Dafür wird die
  `tagSession` der Tag-Zuordnung als `<Tag-Nr.><Trenner><Zähler>` gelesen, z. B.
  `04A1B2C3-3`. Passt das Format nicht, bleibt die Chip-Session „offen“ mit Grund.
- `--get-transactions project` (oder `OPENBEATZ_JOURNEY_GET_TRANSACTIONS=project`)
  lädt stattdessen alle Transaktionen des Projekts einmal und ordnet sie über ihr
  Feld `tagSession` zu. Das braucht keinen Parser und ist für ganze Events
  meist schneller.
- Pro Ressource werden höchstens 200 000 Datensätze gelesen
  (`maxRecordsPerResource`). Ein größerer Export bricht mit einer Meldung ab
  und wird nicht still abgeschnitten.
- Die JSON-Datei enthält die Datensätze im gewählten Maskierungsmodus und wird
  mit Dateirechten `600` geschrieben.
