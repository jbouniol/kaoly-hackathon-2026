"""Auditable aggregates for the two branches. Source rows are examples, not totals."""

from collections import Counter, defaultdict
from collections.abc import Iterator
from datetime import date, datetime, timedelta
from decimal import ROUND_HALF_UP, Decimal

from .normalize import (
    EBP,
    FINANCE_CUTOFF,
    SAGE,
    SCHEDULE_AS_OF,
    Tables,
    cents,
    invoice_rows,
    iso,
    scaled,
)
from .schedule import ASSETS, CLAIMS, CONTRACTS, IDF, LYON, USAGE, VANS, index, source

HISTORY_START = "2024-12-01"
EXPORT_DAY = SCHEDULE_AS_OF[:10]
CUTOFF = date.fromisoformat(FINANCE_CUTOFF)
CALLS = "telephonie/appels_aircall.csv"
QUOTES = "commerce/devis.csv"


def _metric(
    key,
    value,
    unit,
    formula,
    sources,
    *,
    start=HISTORY_START,
    end=FINANCE_CUTOFF,
    numerator=None,
    denominator=None,
    inferred=False,
):
    return {
        "key": key,
        "value": value,
        "unit": unit,
        "from": start,
        "to": end,
        "numerator": numerator,
        "denominator": denominator,
        "formula": formula,
        "sources": sources,
        "evidenceKind": "inferred" if inferred else "observed",
    }


def _example(rows, table, id_field, field):
    return [{**source(table, row[id_field], n), "field": field} for n, row in rows[:1]]


def _amount(row, field):
    value = cents(row[field])
    if value is None:
        raise ValueError(f"Missing amount in {field}")
    return value


def _cash(tables: Tables) -> list[dict]:
    year_start = CUTOFF.replace(month=1, day=1)
    days = (CUTOFF - year_start).days + 1
    ninety_days_ago = (CUTOFF - timedelta(days=90)).isoformat()
    totals = Counter()
    examples = defaultdict(dict)
    for table, paid, due, amount in (
        (SAGE, "date_reglement", "date_echeance", "montant_ttc"),
        (EBP, "Réglée le", "Echéance", "Total TTC"),
    ):
        for n, row, number, _ in invoice_rows(tables, table):
            payment = iso(row[paid])
            if payment and payment <= FINANCE_CUTOFF:
                if payment < year_start.isoformat():
                    continue
                buckets = ["cash_daily"]
            else:
                buckets = ["cash_open"]
                deadline = iso(row[due])
                if deadline and deadline < FINANCE_CUTOFF:
                    buckets.append("cash_overdue")
                    if deadline < ninety_days_ago:
                        buckets.append("cash_90")
            value = _amount(row, amount)
            for key in buckets:
                totals[key] += value
                if table not in examples[key]:
                    examples[key][table] = {
                        **source(table, number, n),
                        "field": amount,
                    }

    result = [
        _metric(
            key,
            totals[key],
            "cents incl. VAT",
            formula,
            list(examples[key].values()),
            start=FINANCE_CUTOFF,
        )
        for key, formula in (
            (
                "cash_open",
                "Total including VAT across both branches for invoices issued by close and still unpaid then, including those paid later.",
            ),
            (
                "cash_overdue",
                "Outstanding balance including VAT on invoices due before close, including any disputes.",
            ),
            (
                "cash_90",
                "Outstanding balance including VAT on invoices more than 90 days overdue at close.",
            ),
        )
    ]
    paid_total = totals["cash_daily"]
    daily = int((Decimal(paid_total) / days).to_integral_value(rounding=ROUND_HALF_UP))
    result.append(
        _metric(
            "cash_daily",
            daily,
            "cents incl. VAT/day",
            f"Total paid including VAT since 1 January divided by {days:,} calendar days. Not a margin or a forecast.",
            list(examples["cash_daily"].values()),
            start=year_start.isoformat(),
            numerator=paid_total,
            denominator=days,
        )
    )
    return result


def _aircall(tables: Tables) -> list[dict]:
    calls, monday = [], []
    hourly = defaultdict(list)
    for n, row in enumerate(tables[CALLS], 2):
        timestamp = datetime.fromisoformat(row["date_heure"])
        if not HISTORY_START <= row["date_heure"][:10] <= FINANCE_CUTOFF:
            continue
        entry = (n, row)
        calls.append(entry)
        if timestamp.weekday() == 0 and 8 <= timestamp.hour < 10:
            monday.append(entry)
        if row["file"] == "SAV IDF":
            hourly[timestamp.date(), timestamp.hour].append(entry)

    result = []
    for key, group, scope in (
        ("calls", calls, "all queues"),
        (
            "monday",
            monday,
            "all queues, Mondays from 08:00 up to but not including 10:00",
        ),
    ):
        missed = [(n, r) for n, r in group if r["decroche"] == "non"]
        result.extend(
            [
                _metric(
                    f"{key}_total",
                    len(group),
                    "calls",
                    f"Incoming calls, {scope}.",
                    _example(group, CALLS, "date_heure", "date_heure"),
                ),
                _metric(
                    f"{key}_missed",
                    len(missed),
                    "calls",
                    f"Missed calls, {scope}.",
                    _example(missed, CALLS, "date_heure", "decroche"),
                ),
            ]
        )
    for high in range(10, 41, 10):
        low = high - 9
        group = [
            entry
            for hour in hourly.values()
            if low <= len(hour) <= high
            for entry in hour
        ]
        if not group:
            continue  # No measured rate without calls in the band.
        missed = [(n, r) for n, r in group if r["decroche"] == "non"]
        result.append(
            _metric(
                f"aircall_{low}_{high}",
                100 * len(missed) / len(group),
                "%",
                f"SAV IDF: missed calls ÷ incoming calls × 100 for hours with {low} to {high} calls. Each call counts once.",
                _example(missed or group, CALLS, "date_heure", "decroche"),
                numerator=len(missed),
                denominator=len(group),
            )
        )
    return result


def _quotes(tables: Tables) -> list[dict]:
    start = "2025-12-01"
    pending, slow = [], []
    for n, row in enumerate(tables[QUOTES], 2):
        requested, sent = row["date_demande"], row["date_envoi"]
        if row["statut"] in {"en_attente", "a_envoyer"}:
            if requested and requested <= EXPORT_DAY:
                pending.append((n, row))
        elif start <= sent <= FINANCE_CUTOFF and requested:
            if row.get("date_reponse", "") > FINANCE_CUTOFF:
                continue
            lag = date.fromisoformat(sent) - date.fromisoformat(requested)
            if lag.days > 10:
                slow.append((n, row))

    result = []
    for key, rows, first, last, formula in (
        (
            "slow_quotes",
            slow,
            start,
            FINANCE_CUTOFF,
            "Quotes sent over 12 months more than 10 days after the request, excluding pending quotes.",
        ),
        (
            "pending_quotes",
            pending,
            EXPORT_DAY,
            EXPORT_DAY,
            "Quotes pending or awaiting dispatch at export, excluded from the late quotes.",
        ),
    ):
        result.extend(
            [
                _metric(
                    f"{key}_count",
                    len(rows),
                    "quotes",
                    formula,
                    _example(rows, QUOTES, "devis_id", "statut"),
                    start=first,
                    end=last,
                ),
                _metric(
                    f"{key}_value",
                    sum(_amount(r, "montant_ht") for _, r in rows),
                    "cents excl. VAT",
                    f"{formula} Quoted total excluding VAT, not secured revenue.",
                    _example(rows, QUOTES, "devis_id", "montant_ht"),
                    start=first,
                    end=last,
                ),
            ]
        )
    return result


def _contracts_and_visits(tables: Tables) -> Iterator[dict]:
    expired = {
        key: (r, ref)
        for key, (r, ref) in index(tables, CONTRACTS, "contrat_id").items()
        if r["statut"] == "échu non renouvelé"
        and r["date_fin"]
        and r["date_fin"] <= FINANCE_CUTOFF
    }
    example = [next(iter(expired.values()))[1]] if expired else []
    yield _metric(
        "expired_count",
        len(expired),
        "contracts",
        "Contracts that expired without renewal by close, excluding cancellations.",
        [{**ref, "field": "statut"} for ref in example],
        start=FINANCE_CUTOFF,
    )
    yield _metric(
        "expired_value",
        sum(_amount(r, "prix_annuel_ht") for r, _ in expired.values()),
        "cents excl. VAT/yr",
        "Total annual price excluding VAT of expired, unrenewed contracts. No renewals assumed.",
        [{**ref, "field": "prix_annuel_ht"} for ref in example],
        start=FINANCE_CUTOFF,
    )
    assets = index(tables, ASSETS, "equipement_id")
    for table in (IDF, LYON):
        yield from _visits(table, tables[table], assets, expired)


def _visits(table, rows, assets, expired) -> Iterator[dict]:
    """Count retrospective visit rows; in IDF also report distinct visit IDs."""
    if table == IDF:
        region, ref, day = "idf", "intervention_id", "debut_intervention"
        kind, repair, repeat = "type", "depannage", "revisite"
        state, client, asset = "statut", "client_ref", "equipement_id"
    else:
        region, ref, day = "lyon", "N° bon", "Date interv"
        kind, repair, repeat = "Type", "DEP", "RETOUR"
        state, client, asset = "Etat", "Code client", "Matériel"

    groups = defaultdict(list)
    evidence = []
    revisited = set()
    for n, row in enumerate(rows, 2):
        visited = iso(row[day])
        if not visited or not HISTORY_START <= visited <= FINANCE_CUTOFF:
            continue
        if row[kind] in (repair, repeat):
            groups[row[kind]].append((n, row))
        if row[state].lower() != "terminee" or row[asset] not in assets:
            continue
        machine, machine_ref = assets[row[asset]]
        contract_id = machine["contrat_id"]
        if contract_id not in expired:
            continue
        contract, contract_ref = expired[contract_id]
        if (
            row[client] == machine["client_ref"] == contract["client_ref"]
            and visited > contract["date_fin"]
        ):
            revisited.add(contract_id)
            groups["after"].append((n, row))
            if not evidence:
                evidence = [
                    {**source(table, row[ref], n), "field": day},
                    {**machine_ref, "field": "contrat_id"},
                    {**contract_ref, "field": "date_fin"},
                ]

    for key, category, unit, definition in (
        ("repairs", repair, "repairs", "Repair visits across all statuses."),
        (
            "returns",
            repeat,
            "returns",
            "Return visits across all statuses. A return is not a separate breakdown.",
        ),
        (
            "expired_visits",
            "after",
            "visits",
            "Visits completed after expiry for the same customer and equipment linked to the contract in the register.",
        ),
    ):
        group = groups[category]
        inferred = category == "after"
        samples = evidence if inferred else _example(group, table, ref, kind)
        yield _metric(
            f"{key}_{region}",
            len(group),
            unit,
            f"{definition} Historical rows, including duplicates.",
            samples,
            inferred=inferred,
        )
        if table == IDF:
            yield _metric(
                f"{key}_unique_idf",
                len({r[ref] for _, r in group}),
                unit,
                f"{definition} Distinct visit IDs.",
                samples,
                inferred=inferred,
            )
    yield _metric(
        f"expired_revisited_{region}",
        len(revisited),
        "contracts",
        "Distinct expired contracts matched by equipment and customer to a visit completed after expiry.",
        evidence,
        inferred=True,
    )


def _orphan_invoices(matches: list[dict]) -> list[dict]:
    proposed = [m for m in matches if m.get("visitId")]

    def examples(rows, include_visit=False):
        if not rows:
            return []
        match = rows[0]
        links = [(EBP, match.get("invoiceId"), "Réf. bon")]
        if include_visit:
            links.append((LYON, match["visitId"], "N° bon"))
        references = {(s["table"], s["id"]): s for s in match.get("sources", [])}
        return [
            {
                **references.get((table, key), {}),
                "table": table,
                "id": key,
                "field": field,
            }
            for table, key, field in links
            if key
        ]

    return [
        _metric(
            "orphan_total",
            len(matches),
            "invoices",
            "Lyon service invoices with no work order reference at close.",
            examples(matches),
        ),
        _metric(
            "orphan_matched",
            len(proposed),
            "invoices",
            "Invoices with no reference and a proposed work order match. A match proves neither the rate nor payment.",
            examples(proposed, True),
            inferred=True,
        ),
    ]


def _equipment(tables: Tables) -> list[dict]:
    known, unknown = [], []
    for n, row in enumerate(tables[ASSETS], 2):
        if row["fluide"] == "R404A":
            group = unknown if scaled(row["charge_kg"], 1000) is None else known
            group.append((n, row))
    result = [
        _metric(
            f"r404a_{key}",
            len(rows),
            "units",
            f"R404A units with {status} refrigerant charge.",
            _example(rows, ASSETS, "equipement_id", "charge_kg"),
            start=EXPORT_DAY,
            end=EXPORT_DAY,
        )
        for key, rows, status in (
            ("known", known, "a recorded"),
            ("unknown", unknown, "an unknown"),
        )
    ]
    claims = [
        (n, r)
        for n, r in enumerate(tables[CLAIMS], 2)
        if HISTORY_START <= r["date_demande"] <= FINANCE_CUTOFF
    ]
    accepted = [(n, r) for n, r in claims if r["statut"] == "acceptée"]
    result.extend(
        [
            _metric(
                "warranty_claims",
                len(claims),
                "claims",
                "Warranty claims filed, regardless of status.",
                _example(claims, CLAIMS, "demande_id", "date_demande"),
            ),
            _metric(
                "warranty_credits",
                sum(_amount(r, "avoir_ht") for _, r in accepted),
                "cents excl. VAT",
                "Credits excluding VAT recorded for accepted claims, by filing date. These are not cash receipts.",
                _example(accepted, CLAIMS, "demande_id", "avoir_ht"),
            ),
        ]
    )
    kit = {
        r["ref"]: n
        for n, r in enumerate(tables[VANS], 2)
        if int(r["quantite_cible_kit"]) > 0
    }
    used = tables[USAGE]
    if used:
        covered = [(n, r) for n, r in enumerate(used, 2) if r["ref_piece"] in kit]
        samples = _example(covered, USAGE, "intervention_id", "ref_piece")
        if covered:
            ref = covered[0][1]["ref_piece"]
            samples.append(
                {**source(VANS, ref, kit[ref]), "field": "quantite_cible_kit"}
            )
        result.append(
            _metric(
                "kit_coverage",
                100 * len(covered) / len(used),
                "%",
                "Installed part lines listed in the target kit ÷ all installed part lines × 100. Excludes free text and does not prove stock availability.",
                samples,
                numerator=len(covered),
                denominator=len(used),
            )
        )
    return result


def metrics(tables: Tables, matches: list[dict]) -> list[dict]:
    """Build observed measures and explicitly labelled link inferences, without pricing cases."""
    return [
        *_cash(tables),
        *_aircall(tables),
        *_quotes(tables),
        *_contracts_and_visits(tables),
        *_orphan_invoices(matches),
        *_equipment(tables),
    ]
