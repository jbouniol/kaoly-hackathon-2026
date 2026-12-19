"""Check establishment exposure, dispute priority and candidate provenance."""

from collections import Counter
from copy import deepcopy

import pytest

from examples.load_data import load_csv
from pipeline.collections_queue import EBP, MAIL, SAGE, collections_queue
from pipeline.crosswalk import clients, groups
from pipeline.normalize import FINANCE_CUTOFF, iso
from pipeline.schedule import CRM_IDF, CRM_LYON, IDF, LYON


def _sage(number, **fields):
    return {
        "numero": number,
        "date_facture": "2026-11-01",
        "date_echeance": "2026-11-29",
        "date_reglement": "",
        "montant_ttc": "260.40",
        "client_ref": "A",
        "nature": "contrat",
        "intervention_id": "",
        "nb_relances": "0",
        **fields,
    }


@pytest.fixture
def ledger(monkeypatch):
    messages = []
    monkeypatch.setattr(
        "pipeline.collections_queue.iter_jsonl", lambda path: iter(messages)
    )
    tables = {
        SAGE: [_sage("FA2026-000001")],
        EBP: [],
        CRM_IDF: [
            {"id_client": "A", "raison_sociale": "Café", "siret": "01111111111111"}
        ],
        CRM_LYON: [],
        IDF: [],
        LYON: [],
    }
    return tables, messages


def test_total_includes_not_yet_due_and_future_payment_but_excludes_future_invoice(
    ledger,
):
    tables, _ = ledger
    tables[SAGE] += [
        _sage("B", date_echeance=FINANCE_CUTOFF, date_reglement="2026-12-01"),
        _sage("C", date_echeance="2026-12-12", montant_ttc="1500"),
        _sage("D", date_reglement=FINANCE_CUTOFF),
        _sage("E", date_facture="2026-12-01", date_echeance="2027-01-01"),
        _sage("FA2026-000001"),
    ]
    original = deepcopy(tables)
    (item,) = collections_queue(tables, [])
    assert tables == original
    assert item["amountCents"] == 202080
    assert "€260.40 incl. VAT" in item["detail"] and item["blockers"]
    assert [s["id"] for s in item["sources"] if s["table"] == SAGE] == [
        "FA2026-000001",
        "B",
        "C",
    ]
    assert collections_queue(tables | {SAGE: tables[SAGE][1:5]}, []) == []


def test_dispute_suspends_whole_establishment_across_branches(ledger):
    tables, messages = ledger
    tables[CRM_LYON] = [{"Code": "B", "Nom": "Café Lyon", "Siret": "011 111 111 11111"}]
    tables[EBP] = [
        {
            "N° pièce": "LY-F2026-00001",
            "Code client": "B",
            "Date": "12/11/26",
            "Echéance": "12/12/2026",
            "Réglée le": "",
            "Total TTC": "1\u00a0140,09",
            "Réf. bon": "LY26-0001",
            "Nature": "INTERVENTION",
            "Relances": "",
        }
    ]
    tables[LYON] = [
        {
            "N° bon": "LY26-0001",
            "Code client": "B",
            "Date interv": "10/11/26",
            "Saisi le": "01/12/26",
        }
    ]
    aliases = groups(clients(tables))
    complaint = {
        "id": "M1",
        "date": "2026-11-30T23:59:00",
        "objet": "Facture LY-F2026-00001 — erreur",
    }
    messages.extend(
        [
            complaint | {"id": "M2", "objet": "RE: " + complaint["objet"]},
            complaint | {"id": "M3", "date": "2026-12-01T00:00:00"},
        ]
    )
    (reminder,) = collections_queue(tables, aliases)
    assert reminder["queue"] == "collections" and reminder["amountCents"] == 140049
    messages.append(complaint)
    (item,) = collections_queue(tables, aliases)
    assert (item["queue"], item["category"]) == ("contracts", "dispute")
    assert item["amountCents"] == 140049 and item["blockers"]
    assert item["entityRef"] == "LY-F2026-00001"
    assert {s["id"] for s in item["sources"]} == {
        "A",
        "B",
        "M1",
        "FA2026-000001",
        "LY-F2026-00001",
    }
    assert "€1,140.09 incl. VAT" in item["detail"]


def test_missing_sirets_and_ambiguous_names_do_not_merge(ledger):
    tables, _ = ledger
    tables[CRM_IDF] = [
        {"id_client": ref, "raison_sociale": "Café", "siret": ""} for ref in ("A", "B")
    ]
    tables[SAGE] += [
        _sage("X", client_ref="B"),
        _sage("Y", client_ref="", client_libelle="Café"),
    ]
    items = collections_queue(tables, [])
    assert len(items) == 3
    assert all(i["blockers"] and i["amountCents"] == 26040 for i in items)


def test_unconfirmed_identity_and_prior_or_unknown_reminders_prevent_automation(ledger):
    tables, _ = ledger
    for changes in (
        {"client_ref": "", "client_libelle": "Café"},
        {"nb_relances": "1"},
        {"nb_relances": ""},
    ):
        tables[SAGE] = [_sage("X"), _sage("Y", montant_ttc="90", **changes)]
        (item,) = collections_queue(tables, [])
        assert item["blockers"] and item["amountCents"] == 35040


def test_grouped_amount_preserves_the_exact_policy_boundary(ledger):
    tables, _ = ledger
    tables[SAGE].append(_sage("B", montant_ttc="239.60"))
    (item,) = collections_queue(tables, [])
    assert item["amountCents"] == 50000 and not item["blockers"]
    tables[SAGE].append(_sage("B", montant_ttc="15.00"))
    with pytest.raises(ValueError, match="conflicting invoice ID"):
        collections_queue(tables, [])


def test_export_provenance_and_unique_coverage_of_every_overdue_invoice():
    tables = {p: load_csv(p) for p in (SAGE, EBP, CRM_IDF, CRM_LYON, IDF, LYON)}
    items = collections_queue(tables, groups(clients(tables)))
    pausa = next(i for i in items if i["entityRef"] == "FA2026-011438")
    assert "Pausa Café" in pausa["title"] and "0 reminders" in pausa["detail"]
    assert (pausa["queue"], pausa["category"], pausa["blockers"]) == (
        "collections",
        "reminder",
        [],
    )
    assert (pausa["amountCents"], pausa["basis"], pausa["dueDate"]) == (
        26040,
        "TTC",
        "2026-11-08",
    )
    assert {(s["id"], s["row"]) for s in pausa["sources"]} == {
        ("FA2026-011438", 28759),
        ("CLI-10056", 20),
        ("INT-IDF-2026-14999", 37657),
    }
    seen = Counter(
        s["id"] for i in items for s in i["sources"] if s["table"] in (SAGE, EBP)
    )
    assert len(items) == len({i["id"] for i in items}) and max(seen.values()) == 1
    for table, number, issued, due, paid in (
        (SAGE, "numero", "date_facture", "date_echeance", "date_reglement"),
        (EBP, "N° pièce", "Date", "Echéance", "Réglée le"),
    ):
        for row in tables[table]:
            if iso(row[issued]) > FINANCE_CUTOFF or (
                row[paid] and iso(row[paid]) <= FINANCE_CUTOFF
            ):
                assert not seen[row[number]]
            elif iso(row[due]) < FINANCE_CUTOFF:
                assert seen[row[number]] == 1
    disputed = [i for i in items if i["category"] == "dispute"]
    assert len(disputed) == 23 and all(i["blockers"] for i in disputed)
    assert sum(s["table"] == MAIL for i in disputed for s in i["sources"]) == 26
