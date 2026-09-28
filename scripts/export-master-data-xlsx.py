#!/usr/bin/env python3
"""Export the master-data tables of the TicketPAY and GET stores to Excel.

Each table becomes one worksheet whose columns are exactly the table's columns,
in table order. Movement data (orders, tickets, transactions, positions, fees)
and person tables (buyers, ticket holders, chip users) are not exported.

Names of natural persons are masked by default:
- GET units (`get_unit.name`) keep their name only when it names a legal entity
  (GmbH, AG, UG, KG, e.V., OHG, Open Beatz, GET); sole traders and GbRs become
  "Betreiber NN (Name maskiert)".
- GET sites (`get_site.name`) keep only their site code, followed by the
  operator label ("F23 · Betreiber 07 (Name maskiert)"); sites without a code
  keep a generic name or become "Kasse ohne Code NN (Name maskiert)".
- TicketPAY test campaigns (name contains "test"), which carry staff first
  names, become "Testkampagne NN (Name maskiert)" together with their
  description. Artist support campaigns keep the public artist name.
The same original name always gets the same label within one export.
`--unmasked` writes the original values; that output is personal data under the
GDPR and must not be committed.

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
import re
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
    ("get", "get_tax_rate_project", "Steuersatz je Projekt", "Welche Projekte welchen Steuersatz verwenden"),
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
    order = "source_id" if any(name == "source_id" for name, _ in cols) else f'"{cols[0][0]}"' 
    # Arrays are exported as their PostgreSQL text form.
    out = psql(
        url,
        tenant,
        f"COPY (SELECT {names} FROM {schema}.{table} WHERE tenant_key = '{tenant}' "
        f"ORDER BY {order}) TO STDOUT WITH (FORMAT csv, NULL '\\N')",
    )
    types = [data_type for _, data_type in cols]
    return [
        [convert(value, types[index]) for index, value in enumerate(record)]
        for record in csv.reader(io.StringIO(out))
    ]


HEADER_FILL = PatternFill("solid", fgColor="DDE7F3")

ENTITY = re.compile(r"GmbH|mbH|\bAG\b|\bUG\b|\bKG\b|e\.\s?V\.|\bOHG\b|^Open Beatz|^GET$", re.I)
SITE_CODE = re.compile(r"^([A-Z]{1,3}\d{2}[a-z]?(?:\.\d)?)\b")
GENERIC_SITE = re.compile(r"^(EC Parkplatz \d+|Flügel|Shot Ice|Wegbier|Stadl Breakfast|Overlord All|Overlord Backstage( and Artist)?)$")


class Masker:
    """Replaces names of natural persons with stable labels (see module docstring)."""

    def __init__(self) -> None:
        self.units: dict[str, str] = {}
        self.unit_label_by_id: dict[str, str] = {}
        self.sites: dict[str, str] = {}
        self.campaigns: dict[str, str] = {}

    def unit(self, name: str | None) -> str | None:
        if name is None or ENTITY.search(name):
            return name
        return self.units.setdefault(name, f"Betreiber {len(self.units) + 1:02d} (Name maskiert)")

    def site(self, name: str | None, unit_id: str | None) -> str | None:
        if name is None:
            return None
        code = SITE_CODE.match(name)
        if code:
            operator = self.unit_label_by_id.get(unit_id or "", "Betreiber unbekannt")
            return f"{code.group(1)} · {operator}"
        if GENERIC_SITE.match(name):
            return name
        return self.sites.setdefault(name, f"Kasse ohne Code {len(self.sites) + 1:02d} (Name maskiert)")

    def campaign(self, name: str | None) -> str | None:
        if name is None or "test" not in name.lower():
            return name
        return self.campaigns.setdefault(name, f"Testkampagne {len(self.campaigns) + 1:02d} (Name maskiert)")

    def apply(self, table: str, cols: list[tuple[str, str]], data: list[list[object]]) -> None:
        index = {name: i for i, (name, _) in enumerate(cols)}
        for record in data:
            if table == "get_unit":
                record[index["name"]] = self.unit(record[index["name"]])
                self.unit_label_by_id[str(record[index["source_id"]])] = record[index["name"]] or "Betreiber ohne Namen"
                if record[index["manager_query"]] is not None:
                    record[index["manager_query"]] = "(maskiert)"
            elif table == "get_site":
                record[index["name"]] = self.site(record[index["name"]], record[index["unit_source_id"]])
            elif table == "tp_campaign":
                masked = self.campaign(record[index["name"]])
                if masked != record[index["name"]]:
                    record[index["name"]] = masked
                    for column in ("name_de", "name_en", "description", "campaign_link"):
                        if column in index and record[index[column]] is not None:
                            record[index[column]] = "(maskiert)"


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


def write_workbook(
    path: str, url: str, tenant: str, tables: list[tuple[str, str, str, str]], source: str, masker: Masker | None
) -> None:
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
        if masker is not None:
            masker.apply(table, cols, data)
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
    args = [arg for arg in sys.argv[1:] if arg != "--unmasked"]
    masker = None if "--unmasked" in sys.argv else Masker()
    out_dir = args[0] if len(args) > 0 else "data/master-data"
    tenant = args[1] if len(args) > 1 else os.environ.get("OPENBEATZ_STORE_TENANT_KEY", "openbeatz")
    os.makedirs(out_dir, exist_ok=True)
    ticketpay_url = os.environ.get("TICKETPAY_STORE_DATABASE_URL")
    get_url = os.environ.get("GET_STORE_DATABASE_URL")
    if not ticketpay_url and not get_url:
        sys.exit("Set TICKETPAY_STORE_DATABASE_URL and/or GET_STORE_DATABASE_URL.")
    if ticketpay_url:
        write_workbook(os.path.join(out_dir, "ticketpay-stammdaten.xlsx"), ticketpay_url, tenant, TICKETPAY_TABLES, "TicketPAY", masker)
    if get_url:
        write_workbook(os.path.join(out_dir, "get-stammdaten.xlsx"), get_url, tenant, GET_TABLES, "GET", masker)


if __name__ == "__main__":
    main()
