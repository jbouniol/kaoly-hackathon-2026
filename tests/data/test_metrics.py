"""Pin the observed dashboard figures and exercise the accounting and cohort boundaries."""

from copy import deepcopy

import pytest

from examples.load_data import load_csv
from pipeline.metrics import CALLS, EBP, QUOTES, SAGE, metrics
from pipeline.reconcile import reconcile
from pipeline.schedule import ASSETS, CLAIMS, CONTRACTS, IDF, LYON, USAGE, VANS

TABLES = (SAGE, EBP, CALLS, QUOTES, CONTRACTS, ASSETS, IDF, LYON, USAGE, VANS, CLAIMS)


def _measure(tables, matches=None):
    rows = metrics({name: tables.get(name, []) for name in TABLES}, matches or [])
    by_key = {r["key"]: r for r in rows}
    assert len(by_key) == len(rows)
    return by_key


@pytest.fixture(scope="module")
def observed():
    tables = {name: load_csv(name) for name in TABLES}
    matches = reconcile(tables)
    return tables, _measure(tables, matches)


def test_metric_examples_are_real_fields_and_rows(observed):
    tables, measures = observed
    for metric in measures.values():
        assert metric["formula"] and metric["from"] <= metric["to"]
        assert metric["sources"] and metric["evidenceKind"] in {"observed", "inferred"}
        for sample in metric["sources"]:
            assert sample["row"] >= 2
            row = tables[sample["table"]][sample["row"] - 2]
            assert sample["id"] and sample["id"] in row.values()
            assert sample["field"] in row
    assert {s["table"] for s in measures["cash_open"]["sources"]} == {SAGE, EBP}
    assert measures["orphan_matched"]["evidenceKind"] == "inferred"


def test_commercial_and_financial_measures(observed):
    _, measures = observed
    values = {k: m["value"] for k, m in measures.items()}
    assert values["cash_open"] == 318_779_852
    assert values["cash_overdue"] == 195_057_596
    assert values["cash_90"] == 87_499_095
    assert values["cash_daily"] == 4_539_453
    assert measures["cash_daily"]["numerator"] == 1_516_177_195
    assert measures["cash_daily"]["denominator"] == 334
    assert measures["cash_open"]["to"] == "2026-11-30"
    assert values["expired_count"] == 223
    assert values["expired_value"] == 30_626_000
    assert values["slow_quotes_count"] == 604
    assert values["slow_quotes_value"] == 781_650_731
    assert values["pending_quotes_count"] == 112
    assert values["pending_quotes_value"] == 121_982_883
    assert measures["pending_quotes_value"]["to"] == "2026-12-01"


def test_operational_volumes(observed):
    _, measures = observed
    values = {k: m["value"] for k, m in measures.items()}
    assert (values["calls_missed"], values["calls_total"]) == (13_795, 93_113)
    assert (values["monday_missed"], values["monday_total"]) == (1_329, 4_141)
    assert (values["returns_idf"], values["repairs_idf"]) == (8_479, 25_277)
    assert (values["returns_unique_idf"], values["repairs_unique_idf"]) == (
        8_400,
        25_081,
    )
    assert values["expired_visits_unique_idf"] == 638
    assert (values["returns_lyon"], values["repairs_lyon"]) == (2_710, 7_965)
    assert (values["expired_visits_idf"], values["expired_revisited_idf"]) == (649, 129)
    assert (values["expired_visits_lyon"], values["expired_revisited_lyon"]) == (
        154,
        37,
    )
    assert (values["orphan_total"], values["orphan_matched"]) == (1_721, 1_674)
    assert (values["r404a_known"], values["r404a_unknown"]) == (7_638, 1_143)
    assert (values["warranty_claims"], values["warranty_credits"]) == (84, 948_285)
    for key, numerator, denominator in (
        ("aircall_1_10", 5_470, 37_338),
        ("aircall_11_20", 3_711, 24_791),
        ("aircall_21_30", 488, 2_261),
        ("aircall_31_40", 20, 64),
        ("kit_coverage", 3_088, 9_128),
    ):
        metric = measures[key]
        assert metric["unit"] == "%"
        assert (metric["numerator"], metric["denominator"]) == (numerator, denominator)
        assert metric["value"] == pytest.approx(100 * numerator / denominator)


def test_proposed_links_are_neither_confirmed_nor_counted_from_alternatives():
    matches = [
        {"invoiceId": "A", "visitId": None, "alternatives": ["X"]},
        {"invoiceId": "B", "visitId": ""},
        {"invoiceId": "C", "visitId": "X", "alternatives": ["Y", "Z"]},
    ]
    before = deepcopy(matches)
    measures = _measure({}, matches)
    assert matches == before
    assert measures["orphan_total"]["value"] == 3
    assert measures["orphan_matched"]["value"] == 1
    assert [s["id"] for s in measures["orphan_matched"]["sources"]] == ["C", "X"]


def test_cutoff_excludes_future_invoices_not_future_payments():
    sage = {
        "numero": "F",
        "date_facture": "2026-11-30",
        "date_reglement": "2026-12-01",
        "date_echeance": "2026-11-30",
        "montant_ttc": "2.30",
    }
    ebp = {
        "N° pièce": "A",
        "Date": "01/07/26",
        "Echéance": "01/09/26",
        "Réglée le": "",
        "Total TTC": "1\u00a0234,56",
    }
    tables = {
        SAGE: [
            sage,
            sage | {"numero": "G", "date_facture": "2026-12-01"},
            sage | {"numero": "H", "date_reglement": "2026-11-30"},
        ],
        EBP: [
            ebp,
            ebp | {"N° pièce": "B", "Echéance": "31/08/2026", "Total TTC": "1,03"},
        ],
    }
    before = deepcopy(tables)
    measures = _measure(tables)
    assert tables == before
    assert measures["cash_daily"]["numerator"] == 230
    assert measures["cash_open"]["value"] == 230 + 123_456 + 103
    assert measures["cash_overdue"]["value"] == 123_456 + 103
    assert measures["cash_90"]["value"] == 103


def test_duplicate_invoices_count_once_but_conflicting_or_missing_amounts_fail():
    invoice = {
        "numero": "F",
        "date_facture": "2026-11-30",
        "date_reglement": "",
        "date_echeance": "2026-12-30",
        "montant_ttc": "17.32",
    }
    assert _measure({SAGE: [invoice, invoice.copy()]})["cash_open"]["value"] == 1_732
    with pytest.raises(ValueError, match="conflicting invoice"):
        _measure({SAGE: [invoice, invoice | {"montant_ttc": "4"}]})
    with pytest.raises(ValueError, match="Missing amount"):
        _measure({SAGE: [invoice | {"montant_ttc": ""}]})


def test_quotes_use_sent_date_and_strict_delay_without_backlog_overlap():
    quote = {
        "devis_id": "A",
        "date_demande": "2025-11-20",
        "date_envoi": "2025-12-01",
        "statut": "sans_reponse",
        "montant_ht": "5.01",
    }
    measures = _measure(
        {
            QUOTES: [
                quote,
                quote | {"devis_id": "B", "date_demande": "2025-11-21"},
                quote | {"devis_id": "C", "date_envoi": "2026-12-01"},
                quote
                | {"devis_id": "E", "statut": "accepte", "date_reponse": "2026-12-01"},
                quote | {"devis_id": "D", "statut": "en_attente", "montant_ht": "2"},
            ]
        }
    )
    assert measures["slow_quotes_value"]["value"] == 501
    assert measures["pending_quotes_value"]["value"] == 200


def test_monday_window_and_call_weighting_are_distinct():
    first = {"date_heure": "2026-11-30 08:00:00", "file": "SAV IDF", "decroche": "non"}
    calls = [
        first,
        first | {"file": "SAV Lyon"},
        first | {"date_heure": "2026-11-30 10:00:00", "file": "Standard"},
    ]
    calls.extend([first | {"date_heure": "2026-11-30 09:00:00", "decroche": "oui"}] * 9)
    measures = _measure({CALLS: calls})
    assert measures["monday_missed"]["value"] == 2
    assert measures["monday_total"]["value"] == 11
    assert measures["aircall_1_10"]["value"] == 10
    assert "aircall_11_20" not in measures
