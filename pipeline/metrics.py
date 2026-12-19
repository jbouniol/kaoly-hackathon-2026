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
            "centimes TTC",
            formula,
            list(examples[key].values()),
            start=FINANCE_CUTOFF,
        )
        for key, formula in (
            (
                "cash_open",
                "Factures émises à la clôture ou avant, sans règlement ou réglées après la clôture. Somme TTC des deux agences.",
            ),
            (
                "cash_overdue",
                "Encours TTC dont la date d’échéance précède la clôture, litiges éventuels compris.",
            ),
            (
                "cash_90",
                "Encours TTC dont la date d’échéance précède la clôture de plus de 90 jours.",
            ),
        )
    ]
    paid_total = totals["cash_daily"]
    daily = int((Decimal(paid_total) / days).to_integral_value(rounding=ROUND_HALF_UP))
    result.append(
        _metric(
            "cash_daily",
            daily,
            "centimes TTC/j",
            f"Somme TTC des factures réglées depuis le 1er janvier divisée par {days} jours calendaires. Ni marge ni prévision.",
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
        ("calls", calls, "toutes files"),
        ("monday", monday, "toutes files, lundi de 8 h à 10 h exclues"),
    ):
        missed = [(n, r) for n, r in group if r["decroche"] == "non"]
        result.extend(
            [
                _metric(
                    f"{key}_total",
                    len(group),
                    "appels",
                    f"Appels entrants, {scope}.",
                    _example(group, CALLS, "date_heure", "date_heure"),
                ),
                _metric(
                    f"{key}_missed",
                    len(missed),
                    "appels",
                    f"Appels non décrochés, {scope}.",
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
                f"SAV IDF : appels manqués / entrants × 100, sur les heures de {low} à {high} appels. Chaque appel compte une fois.",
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
            "Devis envoyés sur douze mois plus de 10 jours après la demande, hors attente.",
        ),
        (
            "pending_quotes",
            pending,
            EXPORT_DAY,
            EXPORT_DAY,
            "Devis en attente ou à envoyer à la date d’export, hors des devis lents.",
        ),
    ):
        result.extend(
            [
                _metric(
                    f"{key}_count",
                    len(rows),
                    "devis",
                    formula,
                    _example(rows, QUOTES, "devis_id", "statut"),
                    start=first,
                    end=last,
                ),
                _metric(
                    f"{key}_value",
                    sum(_amount(r, "montant_ht") for _, r in rows),
                    "centimes HT",
                    f"{formula} Somme HT proposée, pas de chiffre d’affaires acquis.",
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
        "contrats",
        "Contrats échus non renouvelés à la clôture, hors résiliations.",
        [{**ref, "field": "statut"} for ref in example],
        start=FINANCE_CUTOFF,
    )
    yield _metric(
        "expired_value",
        sum(_amount(r, "prix_annuel_ht") for r, _ in expired.values()),
        "centimes HT/an",
        "Somme des prix annuels HT des contrats échus non renouvelés, sans présumer de leur reconquête.",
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
        ("repairs", repair, "dépannages", "Dépannages, tous statuts confondus."),
        (
            "returns",
            repeat,
            "retours",
            "Retours, tous statuts. Un retour n’est pas une panne distincte.",
        ),
        (
            "expired_visits",
            "after",
            "visites",
            "Visites terminées après échéance, même client et équipement lié au contrat dans le parc.",
        ),
    ):
        group = groups[category]
        inferred = category == "after"
        samples = evidence if inferred else _example(group, table, ref, kind)
        yield _metric(
            f"{key}_{region}",
            len(group),
            unit,
            f"{definition} Lignes brutes en rétrospective, doublons inclus.",
            samples,
            inferred=inferred,
        )
        if table == IDF:
            yield _metric(
                f"{key}_unique_idf",
                len({r[ref] for _, r in group}),
                unit,
                f"{definition} Identifiants d’intervention distincts.",
                samples,
                inferred=inferred,
            )
    yield _metric(
        f"expired_revisited_{region}",
        len(revisited),
        "contrats",
        "Contrats échus distincts retrouvés par équipement et client sur une visite terminée après échéance.",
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
            "factures",
            "Factures d’intervention lyonnaises sans référence de bon à la clôture.",
            examples(matches),
        ),
        _metric(
            "orphan_matched",
            len(proposed),
            "factures",
            "Factures sans référence avec un bon proposé. Le rapprochement ne prouve ni le tarif ni le règlement.",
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
            "équipements",
            f"Équipements au R404A dont la charge est {status}.",
            _example(rows, ASSETS, "equipement_id", "charge_kg"),
            start=EXPORT_DAY,
            end=EXPORT_DAY,
        )
        for key, rows, status in (
            ("known", known, "renseignée"),
            ("unknown", unknown, "inconnue"),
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
                "dossiers",
                "Demandes de garantie déposées, tous statuts confondus.",
                _example(claims, CLAIMS, "demande_id", "date_demande"),
            ),
            _metric(
                "warranty_credits",
                sum(_amount(r, "avoir_ht") for _, r in accepted),
                "centimes HT",
                "Avoirs HT inscrits sur les demandes acceptées, par date de dépôt. Ce ne sont pas des encaissements.",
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
                "Lignes de pièces posées dont la référence figure au kit cible / toutes les lignes × 100. Hors texte libre, sans garantie de stock.",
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
