#!/usr/bin/env python3
"""Export the master-data tables of the TicketPAY and GET stores to Excel.

Each table becomes one worksheet whose columns are exactly the table's columns,
in table order. Movement data (orders, tickets, transactions, positions, fees)
and person tables (buyers, ticket holders, chip users) are not exported.

Personal data: unit and site names (`get.get_unit.name`, `get.get_site.name`)
are exported unchanged and can contain names of natural persons (sole traders,
GbR partners). Treat the output as personal data under the GDPR.

Besides one workbook per source (`ticketpay-stammdaten.xlsx`,
`get-stammdaten.xlsx`), every table is also written to its own Excel list
(`<source>/<table>.xlsx`, e.g. `ticketpay/tp_event.xlsx`) with exactly the
table's columns and rows.

Usage:
  TICKETPAY_STORE_DATABASE_URL=postgresql://... GET_STORE_DATABASE_URL=postgresql://... \
    python3 scripts/export-master-data-xlsx.py [output-directory] [tenant-key]

Requires `psql` on PATH and `openpyxl` (pip install openpyxl).
"""

from __future__ import annotations

import csv
import io
import os
import subprocess
import sys
from datetime import datetime, timezone
from decimal import Decimal

from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill
from openpyxl.utils import get_column_letter

TICKETPAY_TABLES = [
    ("ticketpay", "tp_shop", "Shop", "Verkaufsshop bei TicketPAY"),
    ("ticketpay", "tp_event", "Events", "Festival-Editionen (TicketPAY-Events)"),
    ("ticketpay", "tp_product", "Produkte", "TicketPAY-Artikel: Tickets, Zusatzartikel, Upgrades"),
    ("ticketpay", "tp_campaign", "Kampagnen", "Vorverkaufs- und Marketingkampagnen mit Kennzahlen"),
]

GET_TABLES = [
    ("get", "get_project", "Projekte", "GET-Projekte (Festival-Editionen)"),
    ("get", "get_unit", "Units", "Organisationseinheiten (bei derivation=transactions aus Transaktionen abgeleitet)"),
    ("get", "get_site", "Sites", "Standorte/Kassen (bei derivation=transactions aus Transaktionen abgeleitet)"),
    ("get", "get_area", "Areas", "Bereiche"),
    ("get", "get_product_list", "Produktlisten", "Produktlisten"),
    ("get", "get_product", "Produkte", "GET-Artikel (bei derivation=transaction_items aus Positionen abgeleitet)"),
    ("get", "get_product_variant", "Varianten", "Artikelvarianten mit Steuersatz und Buchungskategorie"),
    ("get", "get_accounting_category", "Buchungskategorien", "Buchungskategorien"),
    ("get", "get_tax_rate", "Steuersaetze", "Steuersätze"),
]

INTEGER_TYPES = {"smallint", "integer", "bigint"}
DECIMAL_TYPES = {"numeric", "real", "double precision"}
TIMESTAMP_TYPES = {"timestamp with time zone", "timestamp without time zone"}


def psql(url: str, tenant: str, sql: str) -> str:
    script = (
        "BEGIN;\n"
        f"SELECT set_config('app.tenant_key', '{tenant}', true) \\g /dev/null\n"
        f"{sql};\n"
        "COMMIT;\n"
    )
    result = subprocess.run(
        ["psql", url, "-X", "-q", "-v", "ON_ERROR_STOP=1"],
        input=script,
        capture_output=True,
        text=True,
        check=False,
    )
    if result.returncode != 0:
        raise RuntimeError(result.stderr.strip())
    return result.stdout


def columns(url: str, tenant: str, schema: str, table: str) -> list[tuple[str, str]]:
    out = psql(
        url,
        tenant,
        "COPY (SELECT column_name, data_type FROM information_schema.columns "
        f"WHERE table_schema = '{schema}' AND table_name = '{table}' ORDER BY ordinal_position) "
        "TO STDOUT WITH CSV",
    )
    return [(row[0], row[1]) for row in csv.reader(io.StringIO(out))]


def convert(value: str, data_type: str) -> object:
    if value == "\\N":
        return None
    if value == "":
        return ""
    if data_type in INTEGER_TYPES:
        return int(value)
    if data_type in DECIMAL_TYPES:
        number = Decimal(value)
        return int(number) if number == number.to_integral_value() else float(number)
    if data_type == "boolean":
        return value == "t"
    if data_type in TIMESTAMP_TYPES:
        parsed = datetime.fromisoformat(value.replace(" ", "T"))
        if parsed.tzinfo is not None:
            parsed = parsed.astimezone(timezone.utc).replace(tzinfo=None)
        return parsed
    return value


def rows(url: str, tenant: str, schema: str, table: str, cols: list[tuple[str, str]]) -> list[list[object]]:
    names = ", ".join(f'"{name}"' for name, _ in cols)
    # Arrays are exported as their PostgreSQL text form.
    out = psql(
        url,
        tenant,
        f"COPY (SELECT {names} FROM {schema}.{table} WHERE tenant_key = '{tenant}' "
        "ORDER BY source_id) TO STDOUT WITH (FORMAT csv, NULL '\\N')",
    )
    types = [data_type for _, data_type in cols]
    return [
        [convert(value, types[index]) for index, value in enumerate(record)]
        for record in csv.reader(io.StringIO(out))
    ]


HEADER_FILL = PatternFill("solid", fgColor="DDE7F3")


def fill_sheet(sheet, cols: list[tuple[str, str]], data: list[list[object]]) -> None:
    sheet.append([name for name, _ in cols])
    for cell in sheet[1]:
        cell.font = Font(bold=True)
        cell.fill = HEADER_FILL
    for record in data:
        sheet.append(record)
    sheet.freeze_panes = "A2"
    if cols:
        sheet.auto_filter.ref = f"A1:{get_column_letter(len(cols))}{max(len(data) + 1, 1)}"
    for index, (name, data_type) in enumerate(cols, start=1):
        width = max([len(name)] + [len(str(record[index - 1])) for record in data[:500] if record[index - 1] is not None])
        sheet.column_dimensions[get_column_letter(index)].width = min(max(width + 2, 10), 60)
        if data_type in TIMESTAMP_TYPES:
            for row_cells in sheet.iter_rows(min_row=2, min_col=index, max_col=index):
                for cell in row_cells:
                    cell.number_format = "yyyy-mm-dd hh:mm:ss"


def write_table_workbook(path: str, table: str, cols: list[tuple[str, str]], data: list[list[object]]) -> None:
    """One Excel list per table: a single sheet named after the table."""
    workbook = Workbook()
    sheet = workbook.active
    sheet.title = table[:31]
    fill_sheet(sheet, cols, data)
    workbook.save(path)


def write_workbook(path: str, url: str, tenant: str, tables: list[tuple[str, str, str, str]], source: str) -> None:
    table_dir = os.path.join(os.path.dirname(path), source.lower())
    os.makedirs(table_dir, exist_ok=True)
    workbook = Workbook()
    overview = workbook.active
    overview.title = "Uebersicht"
    exported_at = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC")
    overview.append([f"{source} Stammdaten", f"Export {exported_at}", f"Mandant {tenant}"])
    overview.append([])
    overview.append(["Blatt", "Tabelle", "Beschreibung", "Zeilen"])
    for cell in overview[1] + overview[3]:
        cell.font = Font(bold=True)
    for schema, table, sheet_name, description in tables:
        cols = columns(url, tenant, schema, table)
        data = rows(url, tenant, schema, table, cols)
        overview.append([sheet_name, f"{schema}.{table}", description, len(data)])
        fill_sheet(workbook.create_sheet(sheet_name), cols, data)
        table_path = os.path.join(table_dir, f"{table}.xlsx")
        write_table_workbook(table_path, table, cols, data)
        print(f"{table_path}: {len(data)} Zeilen")
    for index, width in enumerate([22, 34, 80, 10], start=1):
        overview.column_dimensions[get_column_letter(index)].width = width
    workbook.save(path)
    print(f"{path}: {len(tables)} Tabellen")


def main() -> None:
    out_dir = sys.argv[1] if len(sys.argv) > 1 else "data/master-data"
    tenant = sys.argv[2] if len(sys.argv) > 2 else os.environ.get("OPENBEATZ_STORE_TENANT_KEY", "openbeatz")
    os.makedirs(out_dir, exist_ok=True)
    ticketpay_url = os.environ.get("TICKETPAY_STORE_DATABASE_URL")
    get_url = os.environ.get("GET_STORE_DATABASE_URL")
    if not ticketpay_url and not get_url:
        sys.exit("Set TICKETPAY_STORE_DATABASE_URL and/or GET_STORE_DATABASE_URL.")
    if ticketpay_url:
        write_workbook(os.path.join(out_dir, "ticketpay-stammdaten.xlsx"), ticketpay_url, tenant, TICKETPAY_TABLES, "TicketPAY")
    if get_url:
        write_workbook(os.path.join(out_dir, "get-stammdaten.xlsx"), get_url, tenant, GET_TABLES, "GET")


if __name__ == "__main__":
    main()
