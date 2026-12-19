"""Convert scalar values without silently coercing blanks or invalid times to zero."""

import re
from collections.abc import Iterator
from datetime import date, datetime
from decimal import Decimal
from functools import lru_cache

from examples.load_data import parse_lyon_duration_minutes

Row = dict[str, str]
Tables = dict[str, list[Row]]
SAGE = "finance/factures_idf_sage.csv"
EBP = "finance/factures_lyon_ebp.csv"
FINANCE_CUTOFF = "2026-11-30"
SCHEDULE_AS_OF = "2026-12-01T09:30:00+01:00"


def scaled(raw: str, factor: int) -> int | None:
    value = "".join(raw.split()).replace(",", ".")
    if not value:
        return None
    exact = Decimal(value) * factor
    if not exact.is_finite() or exact != exact.to_integral_value():
        raise ValueError(f"Invalid precision: {raw!r}")
    return int(exact)


def cents(raw: str) -> int | None:
    return scaled(raw, 100)


@lru_cache(maxsize=8192)
def iso(raw: str) -> str | None:
    if not raw.strip():
        return None
    value = raw.split()[0]
    if "/" in value:
        fmt = "%d/%m/%y" if len(value.split("/")[-1]) == 2 else "%d/%m/%Y"
        return datetime.strptime(value, fmt).date().isoformat()
    return date.fromisoformat(value).isoformat()


def invoice_rows(tables: Tables, table: str) -> Iterator[tuple[int, Row, str, str]]:
    """Yield each known invoice once at close; refuse inconsistent identities."""
    ref, day = ("numero", "date_facture") if table == SAGE else ("N° pièce", "Date")
    seen = {}
    for n, row in enumerate(tables[table], 2):
        issued = iso(row[day])
        if not issued or issued > FINANCE_CUTOFF:
            continue
        number = row[ref].strip()
        if not number or (number in seen and row != seen[number]):
            raise ValueError(f"Missing or conflicting invoice ID in {table}:{n}")
        if number in seen:
            continue
        seen[number] = row
        yield n, row, number, issued


def minutes(raw: str) -> int | None:
    if not raw.strip():
        return None
    if not re.fullmatch(r"\d+(?:h[0-5]?\d)?", raw.strip()):
        return None
    return parse_lyon_duration_minutes(raw)


def siret(raw: str) -> str | None:
    value = "".join(raw.split())
    return value if re.fullmatch("[0-9]{14}", value) else None
