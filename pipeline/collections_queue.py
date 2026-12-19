"""One internal review per establishment, based on invoices open at close."""

import re
from collections import defaultdict
from dataclasses import dataclass

from examples.load_data import iter_jsonl

from .crosswalk import clients as client_index
from .normalize import (
    EBP,
    FINANCE_CUTOFF,
    SAGE,
    Tables,
    cents,
    invoice_rows,
    iso,
    siret,
)
from .schedule import IDF, LYON, source

MAIL = "messagerie/courriels.jsonl"
DISPUTE = re.compile(r"Facture ((?:LY-F|FA)\d{4}-\d+)\s*[—–-]\s*erreur", re.IGNORECASE)


@dataclass(frozen=True, slots=True)
class _Invoice:
    number: str
    client: str
    label: str
    issued: str
    due: str | None
    amount: int
    reminders: str
    visit: str
    intervention: bool
    evidence: dict


def _open_invoices(tables: Tables) -> list[_Invoice]:
    invoices = []
    for table in (SAGE, EBP):
        sage = table == SAGE
        for n, row, number, issued in invoice_rows(tables, table):
            paid = iso(row["date_reglement" if sage else "Réglée le"])
            if paid and paid <= FINANCE_CUTOFF:
                continue
            amount = cents(row["montant_ttc" if sage else "Total TTC"])
            if amount is None:
                raise ValueError(f"Missing gross amount for {number}")
            invoices.append(
                _Invoice(
                    number,
                    row["client_ref" if sage else "Code client"].strip(),
                    row.get("client_libelle", "").strip(),
                    issued,
                    iso(row["date_echeance" if sage else "Echéance"]),
                    amount,
                    row["nb_relances" if sage else "Relances"].strip(),
                    row["intervention_id" if sage else "Réf. bon"].strip(),
                    row["nature" if sage else "Nature"].lower() == "intervention",
                    source(table, number, n),
                )
            )
    return invoices


def _disputes() -> dict[str, dict]:
    """Match original complaints by exact invoice number, not replies or body text."""
    disputes = {}
    for n, message in enumerate(iter_jsonl(MAIL), 1):
        match = DISPUTE.fullmatch(message["objet"].strip())
        if match and message["date"] and message["date"][:10] <= FINANCE_CUTOFF:
            disputes.setdefault(match[1].upper(), source(MAIL, message["id"], n))
    return disputes


def _direct_visits(tables: Tables, wanted: set[str]) -> dict:
    visits = {}
    for table in (IDF, LYON):
        for n, row in enumerate(tables[table], 2):
            key = row["intervention_id" if table == IDF else "N° bon"]
            if key not in wanted:
                continue
            day = iso(row["debut_intervention" if table == IDF else "Date interv"])
            entered = day if table == IDF else iso(row["Saisi le"])
            if not day or not entered or not day <= entered <= FINANCE_CUTOFF:
                continue
            client = row["client_ref" if table == IDF else "Code client"]
            if key in visits and visits[key][:2] != (client, day):
                raise ValueError(f"Conflicting visit for {key}")
            visits.setdefault(key, (client, day, source(table, key, n)))
    return visits


def _total(invoices: list[_Invoice]) -> str:
    value = sum(i.amount for i in invoices)
    euros, fraction = divmod(abs(value), 100)
    return f"{'−' if value < 0 else ''}€{euros:,}.{fraction:02d} incl. VAT"


def _candidate(invoices, members, clients, visits, disputes) -> dict | None:
    invoices.sort(key=lambda i: (i.due or "9999-12-31", i.number))
    late = [i for i in invoices if i.due and i.due < FINANCE_CUTOFF]
    contested = [i for i in invoices if i.number in disputes]
    if not late and not contested:
        return None

    first = (contested or late)[0]
    category = "dispute" if contested else "reminder"
    blockers = set()
    sources = {(i.evidence["table"], i.number): i.evidence for i in invoices}
    name = first.label
    if len(members) > 1:
        blockers.add("Several accounts share a SIRET. Check the grouping.")
    for client in members:
        if client not in clients:
            blockers.add("Identify the customer account.")
            continue
        row, proof = clients[client]
        sources[proof["table"], client] = proof
        if client == first.client or not name:
            name = row.get("raison_sociale") or row["Nom"]
        if row.get("statut") == "inactif" or row.get("Actif") == "Non":
            blockers.add("Inactive account. Check the recipient.")
        if not siret(row.get("siret") or row.get("Siret", "")):
            blockers.add("Missing or invalid SIRET. Verify the customer site.")
    for invoice in invoices:
        if not invoice.client:
            blockers.add("No account on the invoice. Confirm the customer’s identity.")
        if not invoice.due or invoice.due < invoice.issued or invoice.amount <= 0:
            blockers.add("Check the due date or amount.")
        if invoice.visit in visits:
            client, day, proof = visits[invoice.visit]
            sources[proof["table"], invoice.visit] = proof
            if client not in members or day > invoice.issued:
                blockers.add("Check that the work order matches the invoice.")
        elif invoice.intervention:
            blockers.add("Work order missing or unavailable at close.")

    count = len(invoices)
    detail = [
        f"{count:,} open invoice{'s' if count > 1 else ''}",
        f"Overdue: {_total(late)}",
    ]
    if contested:
        for invoice in contested:
            mail = disputes[invoice.number]
            sources[MAIL, mail["id"]] = mail
        detail.append(f"Disputed invoices: {_total(contested)}")
        blockers.add("Dispute reported. Finance approval required.")
    else:
        if count != len(late):
            blockers.add("Select only overdue invoices before sending a reminder.")
        if any(not i.reminders.isdecimal() for i in late):
            blockers.add("Reminder history is incomplete.")
        elif any(int(i.reminders) for i in late):
            blockers.add("Reminder already recorded. Review the next step.")
        else:
            detail.append("0 reminders")
        detail.append("No dispute found")

    return {
        "id": f"{category}:{first.number}",
        "queue": "contracts" if contested else "collections",
        "entityRef": first.number,
        "category": category,
        "title": f"{'Dispute' if contested else 'Payment reminder'} · {name or 'Unidentified customer'}",
        "detail": " · ".join(detail),
        # Governance must check total exposure, not just the overdue subset.
        "amountCents": sum(i.amount for i in invoices),
        "basis": "TTC",
        "dueDate": first.due,
        "blockers": sorted(blockers),
        "sources": list(sources.values()),
    }


def collections_queue(tables: Tables, groups: list[dict]) -> list[dict]:
    """Route disputed accounts before proposing reminders, even across branches."""
    clients = client_index(tables)
    by_name = defaultdict(list)
    for ref, (row, _) in clients.items():
        by_name[row.get("raison_sociale") or row["Nom"]].append(ref)
    aliases = {}
    for group in groups:
        if siret(group["siret"]):
            members = tuple(sorted(m["id"] for m in group["members"]))
            aliases.update(dict.fromkeys(members, members))

    invoices = _open_invoices(tables)
    visits = _direct_visits(tables, {i.visit for i in invoices if i.visit})
    disputes = _disputes()
    accounts = defaultdict(list)
    for invoice in invoices:
        ref = invoice.client
        # Include a unique exact label in exposure only; it can never permit automation.
        if not ref and invoice.label and len(by_name[invoice.label]) == 1:
            ref = by_name[invoice.label][0]
        accounts[aliases.get(ref, (ref or invoice.number,))].append(invoice)

    candidates = []
    for members, account in accounts.items():
        candidate = _candidate(account, members, clients, visits, disputes)
        if candidate:
            candidates.append(candidate)
    return sorted(
        candidates, key=lambda c: (bool(c["blockers"]), c["dueDate"] or "", c["id"])
    )
