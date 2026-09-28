# Stammdaten als Excel-Listen

Export der Stammdaten-Tabellen aus dem TicketPAY-Store (`tpstore`) und dem
GET-Store (`getstore`), Mandant `openbeatz`, Stand 28.09.2026. Erzeugt mit
`scripts/export-master-data-xlsx.py`.

Jede Tabelle liegt als eigene Excel-Liste vor. Spalten und Zeilen entsprechen
genau der Tabelle (Spaltenreihenfolge der Tabelle, sortiert nach `source_id`).
Bewegungsdaten (Aufträge, Tickets, Transaktionen, Positionen, Gebühren) und
Personen-Tabellen (Käufer, Ticketinhaber, Chip-Nutzer) werden nicht exportiert.

**Achtung, personenbezogene Daten:** Die Namen der Units und Sites
(`get_unit.name`, `get_site.name` und die Blätter „Units“ und „Sites“ in
`get-stammdaten.xlsx`) enthalten bei Einzelunternehmern und GbRs die Namen
natürlicher Personen (z. B. „Vorname Nachname“, „… e.K.“, „… GbR“). Das sind
personenbezogene Daten im Sinne der DSGVO. Sie liegen bewusst unverändert im
Repository, weil die Listen der Tabelle genau entsprechen sollen. Das Repository
darf deshalb nur für berechtigte Personen zugänglich sein. Sollen die Namen
nicht im Repository liegen, müssen die Dateien vor einem Push auch aus der
Git-Historie entfernt werden.

| Datei                              | Tabelle                       | Zeilen |
| ---------------------------------- | ----------------------------- | -----: |
| `ticketpay/tp_shop.xlsx`           | `ticketpay.tp_shop`           |      1 |
| `ticketpay/tp_event.xlsx`          | `ticketpay.tp_event`          |      8 |
| `ticketpay/tp_product.xlsx`        | `ticketpay.tp_product`        |    339 |
| `ticketpay/tp_campaign.xlsx`       | `ticketpay.tp_campaign`       |      9 |
| `get/get_project.xlsx`             | `get.get_project`             |      1 |
| `get/get_unit.xlsx`                | `get.get_unit`                |     72 |
| `get/get_site.xlsx`                | `get.get_site`                |    186 |
| `get/get_area.xlsx`                | `get.get_area`                |      0 |
| `get/get_product_list.xlsx`        | `get.get_product_list`        |      0 |
| `get/get_product.xlsx`             | `get.get_product`             |   1405 |
| `get/get_product_variant.xlsx`     | `get.get_product_variant`     |   1405 |
| `get/get_accounting_category.xlsx` | `get.get_accounting_category` |     30 |
| `get/get_tax_rate.xlsx`            | `get.get_tax_rate`            |      4 |

Zusätzlich fassen `ticketpay-stammdaten.xlsx` und `get-stammdaten.xlsx` alle
Tabellen einer Quelle als Blätter mit einer Übersicht zusammen.

Neu erzeugen:

```bash
TICKETPAY_STORE_DATABASE_URL=postgresql://... GET_STORE_DATABASE_URL=postgresql://... \
  python3 scripts/export-master-data-xlsx.py data/master-data openbeatz
```
