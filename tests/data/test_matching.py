"""Lyon EBP reconciliation: timing, exclusivity, coverage and raw-source provenance."""

from collections import Counter
from copy import deepcopy
from datetime import date

import pytest

from examples.load_data import load_csv
from pipeline.normalize import FINANCE_CUTOFF, iso
from pipeline.reconcile import ASSETS, CONTRACTS, INVOICES, PARTS, VISITS, reconcile


def _invoice(number, issued="30/11/26", ref=""):
    return {
        "N° pièce": number,
        "Date": issued,
        "Code client": "C",
        "Nature": "INTERVENTION",
        "Réf. bon": ref,
        "Total HT": "1\u00a0140,50",
    }


def _slip(ref, day="10/11/2026", **changes):
    return {
        "N° bon": ref,
        "Code client": "C",
        "Date interv": day,
        "Saisi le": day,
        "Etat": "TERMINEE",
        "Type": "DEP",
        "Matériel": "E",
        **changes,
    }


def _tables(invoices, slips):
    return {INVOICES: invoices, VISITS: slips, ASSETS: [], CONTRACTS: [], PARTS: []}


def test_fifo_preserves_competing_options_and_reserves_later_direct_links():
    invoices = [
        _invoice("B"),
        _invoice("A", "15/11/26"),
        _invoice("D", ref="D1"),
        _invoice("C"),
    ]
    slips = [_slip("Z"), _slip("A"), _slip("D1", "01/11/26")]
    tables = _tables(invoices, slips)
    original = deepcopy(tables)
    a, b, c = reconcile(tables)
    assert tables == original
    assert (a["invoiceId"], a["visitId"], a["alternatives"]) == ("A", "A", ["Z"])
    assert (b["invoiceId"], b["visitId"], b["alternatives"]) == ("B", "Z", ["A"])
    assert b["sources"][1] == {"table": VISITS, "id": "Z", "row": 2}
    assert c["visitId"] is None and c["gapDays"] is None
    assert c["alternatives"] == ["A", "Z"] and c["status"] == "unmatched"
    assert all(m["ambiguous"] for m in (a, b, c))
    assert a["amountCents"] == 114050 and a["basis"] == "HT"


def test_single_shared_option_is_still_ambiguous():
    tables = _tables([_invoice("A"), _invoice("B")], [_slip("S")])
    a, b = reconcile(tables)
    assert a["visitId"] == "S" and not a["alternatives"]
    assert b["visitId"] is None and b["alternatives"] == ["S"]
    assert a["ambiguous"] and b["ambiguous"]


def test_only_facts_known_at_cutoff_and_eligible_at_issue_are_used():
    invoices = [
        _invoice("A", "20/11/26"),
        _invoice("B", "01/12/26", "same"),
        _invoice("C", "01/12/26"),
        _invoice("D", ""),
        _invoice("E") | {"Nature": "CONTRAT"},
    ]
    slips = [
        _slip("same", "20/11/26", **{"Saisi le": "30/11/26"}),
        _slip("future", "21/11/26"),
        _slip("old", "20/09/26"),
        _slip("late", **{"Saisi le": "01/12/26"}),
        _slip("unknown", **{"Saisi le": ""}),
        _slip("other", **{"Code client": "X"}),
        _slip("free", Type="VISITE"),
        _slip("cancelled", Etat="ANNULEE"),
    ]
    (match,) = reconcile(_tables(invoices, slips))
    assert match["visitId"] == "same" and match["gapDays"] == 0
    assert not match["ambiguous"] and match["status"] == "proposed"
    assert "Work order entered after invoicing" in match["blockers"]
    assert "Check contract coverage" in match["blockers"]


def test_search_window_does_not_extend_the_accounting_deadline():
    slips = [_slip("S", "01/10/26", Etat="CLIENT ABSENT"), _slip("old", "30/09/26")]
    (match,) = reconcile(_tables([_invoice("A")], slips))
    assert match["gapDays"] == 60 and not match["alternatives"]
    assert "Six-week deadline reached" in match["blockers"]


@pytest.mark.parametrize(
    "tier,kind,quantity,eligible",
    [
        ("Premium", "DEP", "1", False),
        ("Essentiel", "DEP", "", True),
        ("Essentiel", "RETOUR", "", False),
        ("Essentiel", "RETOUR", "1", True),
        ("Confort", "DEP", "0", False),
        ("Confort", "DEP", "1,5", True),
        ("Confort", "CTRL FLUIDE", "", False),
    ],
)
def test_coverage_at_visit_and_only_formal_parts(tier, kind, quantity, eligible):
    tables = _tables([_invoice("A")], [_slip("S", Type=kind)])
    tables[ASSETS] = [{"equipement_id": "E", "client_ref": "C", "contrat_id": "CT"}]
    tables[CONTRACTS] = [
        {
            "contrat_id": "CT",
            "client_ref": "C",
            "formule": tier,
            "date_debut": "2025-11-11",
            "date_fin": "2026-11-10",
            "statut": "échu non renouvelé",
        }
    ]
    if quantity:
        tables[PARTS] = [
            {"intervention_id": "S", "ref_piece": "P", "quantite": quantity}
        ]
    (match,) = reconcile(tables)
    assert (match["visitId"] == "S") is eligible
    tables[CONTRACTS][0]["date_fin"] = "2026-11-09"
    assert reconcile(tables)[0]["visitId"] == "S"


def _day(raw):
    parsed = iso(raw)
    assert parsed is not None
    return date.fromisoformat(parsed)


def test_source_ledger_reconciles_to_distinct_invoices_and_citable_slips():
    tables = {
        key: load_csv(key) for key in (INVOICES, VISITS, ASSETS, CONTRACTS, PARTS)
    }
    matches = reconcile(tables)
    invoices = [
        r
        for r in tables[INVOICES]
        if r["Nature"] == "INTERVENTION" and _day(r["Date"]) <= _day(FINANCE_CUTOFF)
    ]
    direct = {r["Réf. bon"]: r for r in invoices if r["Réf. bon"]}
    assert len(direct) == 6902
    visits = {r["N° bon"]: r for r in tables[VISITS]}
    for ref, invoice in direct.items():
        assert visits[ref]["Code client"] == invoice["Code client"]
        assert _day(visits[ref]["Date interv"]) <= _day(invoice["Date"])
    assert (
        len(matches)
        == len({m["invoiceId"] for m in matches})
        == len(invoices) - len(direct)
    )
    assert Counter(m["status"] for m in matches) == {"proposed": 1674, "unmatched": 47}
    assert Counter(min(2, len(m["sources"]) - 1) for m in matches) == {
        0: 45,
        1: 1082,
        2: 594,
    }
    assert len({m["visitId"] for m in matches if m["visitId"]}) == 1674
    for match in matches:
        source, *slips = match["sources"]
        invoice = tables[INVOICES][source["row"] - 2]
        assert invoice["N° pièce"] == match["invoiceId"] and not invoice["Réf. bon"]
        for slip in slips:
            visit = tables[VISITS][slip["row"] - 2]
            assert visit["N° bon"] == slip["id"] and slip["id"] not in direct
            assert invoice["Code client"] == visit["Code client"]
            assert _day(visit["Saisi le"]) <= _day(FINANCE_CUTOFF)
            gap = (_day(invoice["Date"]) - _day(visit["Date interv"])).days
            assert 0 <= gap <= 60
            if slip["id"] == match["visitId"]:
                assert gap == match["gapDays"]
