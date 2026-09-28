# Stammdaten als Excel-Listen

Export der Stammdaten-Tabellen aus dem TicketPAY-Store (`tpstore`) und dem
GET-Store (`getstore`), Mandant `openbeatz`, Stand 28.09.2026. Erzeugt mit
`scripts/export-master-data-xlsx.py`.

Umfang: alle TicketPAY-Events 2022 bis 2027 (inklusive Testevent 108756) und die
GET-Projekte Open Beatz Festival 2025 und 2026.

Jede Tabelle liegt als eigene Excel-Liste vor. Spalten und Zeilen entsprechen
genau der Tabelle (Spaltenreihenfolge der Tabelle, sortiert nach `source_id`).
Bewegungsdaten (Aufträge, Tickets, Transaktionen, Positionen, Gebühren) und
Personen-Tabellen (Käufer, Ticketinhaber, Chip-Nutzer) werden nicht exportiert.

**Maskierte Namen:** Namen natürlicher Personen sind ersetzt. Dieselbe
Originalbezeichnung bekommt innerhalb eines Exports immer dieselbe Bezeichnung.

| Tabelle         | Regel                                                                                                                                                                                                                          |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `get_unit.name` | Bleibt nur bei Gesellschaften (GmbH, AG, UG, KG, e.V., OHG) sowie Open Beatz und GET. Einzelunternehmer und GbRs werden zu „Betreiber NN (Name maskiert)“. `manager_query` wird zu „(maskiert)“.                               |
| `get_site.name` | Nur der Kassencode bleibt, gefolgt vom Betreiber, z. B. „F23 · Betreiber 07 (Name maskiert)“. Kassen ohne Code behalten nur allgemeine Namen (z. B. „EC Parkplatz 3“), sonst „Kasse ohne Code NN (Name maskiert)“.             |
| `tp_campaign`   | Testkampagnen (Name enthält „test“) tragen Vornamen von Mitarbeitern und werden zu „Testkampagne NN (Name maskiert)“, Beschreibung und Link zu „(maskiert)“. Artist-Support-Kampagnen behalten den öffentlichen Künstlernamen. |

Die Originalwerte stehen weiter in den Stores. `--unmasked` schreibt sie in die
Listen; diese Ausgabe enthält personenbezogene Daten und darf nicht ins
Repository.

| Datei                              | Tabelle                       | Zeilen |
| ---------------------------------- | ----------------------------- | -----: |
| `ticketpay/tp_shop.xlsx`           | `ticketpay.tp_shop`           |      1 |
| `ticketpay/tp_event.xlsx`          | `ticketpay.tp_event`          |      8 |
| `ticketpay/tp_product.xlsx`        | `ticketpay.tp_product`        |   1469 |
| `ticketpay/tp_campaign.xlsx`       | `ticketpay.tp_campaign`       |    384 |
| `get/get_project.xlsx`             | `get.get_project`             |      2 |
| `get/get_unit.xlsx`                | `get.get_unit`                |    156 |
| `get/get_site.xlsx`                | `get.get_site`                |    402 |
| `get/get_area.xlsx`                | `get.get_area`                |      0 |
| `get/get_product_list.xlsx`        | `get.get_product_list`        |      0 |
| `get/get_product.xlsx`             | `get.get_product`             |   3333 |
| `get/get_product_variant.xlsx`     | `get.get_product_variant`     |   3333 |
| `get/get_accounting_category.xlsx` | `get.get_accounting_category` |     30 |
| `get/get_tax_rate.xlsx`            | `get.get_tax_rate`            |      4 |
| `get/get_tax_rate_project.xlsx`    | `get.get_tax_rate_project`    |      7 |

GET liefert für diesen Zugang keine Stammdaten-Endpunkte. Units, Sites, Produkte
und Varianten sind aus den Transaktionen und Positionen abgeleitet (Spalte
`derivation`). Areas und Produktlisten sind deshalb leer.

Zusätzlich fassen `ticketpay-stammdaten.xlsx` und `get-stammdaten.xlsx` alle
Tabellen einer Quelle als Blätter mit einer Übersicht zusammen.

Neu erzeugen:

```bash
TICKETPAY_STORE_DATABASE_URL=postgresql://... GET_STORE_DATABASE_URL=postgresql://... \
  python3 scripts/export-master-data-xlsx.py data/master-data openbeatz
```
