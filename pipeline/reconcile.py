"""Propose one-to-one links for Lyon intervention invoices missing a paper slip ID."""

from collections import Counter, defaultdict
from datetime import date
from decimal import Decimal
from typing import NamedTuple

from .normalize import EBP as INVOICES
from .normalize import FINANCE_CUTOFF, Row, Tables, cents, invoice_rows, iso
from .schedule import ASSETS, CONTRACTS
from .schedule import LYON as VISITS
from .schedule import USAGE as PARTS

SEARCH_DAYS = 60


class _Slip(NamedTuple):
    day: date
    id: str
    row: int
    entered: str
    unknown_coverage: bool


def _included(
    visit: Row,
    day: str,
    assets: dict[str, Row],
    contracts: dict[str, Row],
    with_parts: set[str],
) -> bool | None:
    """Is all documented work included? Unknown equipment never proves coverage."""
    asset = assets.get(visit["Matériel"])
    if not asset or asset["client_ref"] != visit["Code client"]:
        return None
    if not asset["contrat_id"]:
        return False
    contract = contracts.get(asset["contrat_id"])
    if not contract or contract["client_ref"] != visit["Code client"]:
        return None
    start, end = iso(contract["date_debut"]), iso(contract["date_fin"])
    if (
        not start
        or (not end and contract["statut"] != "actif")
        or (end and end < start)
    ):
        return None
    if day < start:
        return False
    if end and day > end:
        # Expired by date yet still marked active; align with coverage.ts review guard.
        return None if contract["statut"] == "actif" else False
    tier = contract["formule"]
    if tier not in {"Premium", "Essentiel", "Confort"}:
        return None
    if (
        tier == "Premium"
        or visit["Etat"] == "CLIENT ABSENT"
        or visit["Type"] == "CTRL FLUIDE"
    ):
        return True
    if tier == "Essentiel" and visit["Type"] == "DEP":
        return False
    return visit["N° bon"] not in with_parts


def _available_slips(tables: Tables, reserved: set[str]) -> dict[str, list[_Slip]]:
    assets = {r["equipement_id"]: r for r in tables[ASSETS]}
    contracts = {r["contrat_id"]: r for r in tables[CONTRACTS]}
    with_parts = {
        p["intervention_id"]
        for p in tables[PARTS]
        if p["ref_piece"].strip()
        and p["quantite"].strip()
        and Decimal(p["quantite"].replace(",", ".")) > 0
    }
    slips = defaultdict(list)
    seen = set()
    for row, visit in enumerate(tables[VISITS], 2):
        client, ref = visit["Code client"], visit["N° bon"]
        if not client or not ref or ref in reserved:
            continue
        day, entered = iso(visit["Date interv"]), iso(visit["Saisi le"])
        if not day or not entered or not day <= entered <= FINANCE_CUTOFF:
            continue
        if ref in seen:
            raise ValueError(f"Duplicate slip ID: {ref}")
        seen.add(ref)
        if visit["Type"] not in {"DEP", "RETOUR", "CTRL FLUIDE"}:
            continue
        if visit["Etat"] not in {"TERMINEE", "CLIENT ABSENT"}:
            continue
        included = _included(visit, day, assets, contracts, with_parts)
        if included is not True:
            slips[client].append(
                _Slip(date.fromisoformat(day), ref, row, entered, included is None)
            )
    return slips


def reconcile(tables: Tables) -> list[dict]:
    """Process known orphan invoices chronologically; reserve explicit links first.

    The oldest eligible slip expires first. Keep all alternatives even if proposed
    elsewhere, so assignment order cannot turn competing links into apparent proof.
    """
    # Even a disputed explicit reference must not be reassigned by inference.
    reserved = set()
    orphans = []
    for row, invoice, number, issued in invoice_rows(tables, INVOICES):
        if invoice["Nature"] != "INTERVENTION":
            continue
        if ref := invoice["Réf. bon"].strip():
            reserved.add(ref)
        else:
            orphans.append((issued, number, row, invoice))

    slips = _available_slips(tables, reserved)
    choices = {}
    claims = Counter()
    for issued, number, _, invoice in orphans:
        day = date.fromisoformat(issued)
        choices[number] = sorted(
            slip
            for slip in slips.get(invoice["Code client"], [])
            if 0 <= (day - slip.day).days <= SEARCH_DAYS
        )
        claims.update(s.id for s in choices[number])

    used = set()
    matches = []
    for issued, number, row, invoice in sorted(orphans):
        options = choices[number]
        pick = next((s for s in options if s.id not in used), None)
        others = [s for s in options if s != pick]
        gap = None
        if pick:
            used.add(pick.id)
            gap = (date.fromisoformat(issued) - pick.day).days
            blockers = ["Verify the match and the rate"]
            if len(options) > 1:
                blockers.append("Several work orders could match")
            if claims[pick.id] > 1:
                blockers.append("This work order could match several invoices")
            if pick.unknown_coverage:
                blockers.append("Check contract coverage")
            if pick.entered > issued:
                blockers.append("Work order entered after invoicing")
            if gap >= 6 * 7:
                blockers.append("Six-week deadline reached")
        else:
            blockers = [
                "Work orders already proposed for other invoices"
                if options
                else "No compatible work order"
            ]
        amount = cents(invoice["Total HT"])
        if amount is None:
            blockers.append("Amount excluding VAT unknown")
        evidence = [pick, *others] if pick else others
        matches.append(
            {
                "invoiceId": number,
                "clientRef": invoice["Code client"],
                "amountCents": amount,
                "basis": "HT",
                "visitId": pick.id if pick else None,
                "alternatives": [s.id for s in others],
                "ambiguous": len(options) > 1 or any(claims[s.id] > 1 for s in options),
                "gapDays": gap,
                "method": "client_date_fifo",
                "status": "proposed" if pick else "unmatched",
                "blockers": blockers,
                "sources": [
                    {"table": INVOICES, "id": number, "row": row},
                    *({"table": VISITS, "id": s.id, "row": s.row} for s in evidence),
                ],
            }
        )
    return matches
