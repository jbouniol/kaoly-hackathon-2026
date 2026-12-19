"""Verify both snapshot profiles without touching the checked-in outputs."""

import json
from collections import Counter

import pytest

from examples.load_data import load_csv
from pipeline.build import snapshot
from pipeline.normalize import FINANCE_CUTOFF
from pipeline.schedule import IDF, LYON, USAGE, visits


@pytest.fixture(scope="module")
def full():
    return {key: json.loads(content) for key, content in snapshot("full").items()}


def test_launch_contains_same_live_records_without_full_capabilities(full):
    launch = snapshot("launch")
    assert len(launch) == 7 and "billing.json" not in launch
    assert all(
        json.loads(launch[key]) == full[key] for key in ("jobs.json", "catalog.json")
    )
    assert json.loads(launch["manifest.json"])["capabilities"] == ["jobs", "catalog"]
    assert len(full["manifest.json"]["sourceHashes"]) == 20
    jobs = full["jobs.json"]
    assert len({job["id"] for job in jobs}) == 190
    assert Counter(job["status"] for job in jobs) == {
        "en_cours": 16,
        "planifiee": 131,
        "en_attente_piece": 43,
    }
    assert all(job["roster"] == "travail" for job in jobs)


def test_explicit_schedule_beats_ambiguous_initials(full):
    jobs = {job["id"]: job for job in full["jobs.json"]}
    job = jobs["PLAN-2026-0001"]
    assert job["techId"] == "E101" and job["asset"]["chargeGrams"] is None
    assert job["contract"]["end"] == "2025-02-28"
    assert job["parentVisit"]["minutes"] == 85
    (prior,) = job["priorReturns"]
    assert prior["id"] == "LY26-5540" and prior["minutes"] == 29
    assert prior["sources"][-1] == {"table": USAGE, "id": prior["id"], "row": 8746}
    assert full["catalog.json"]["parts"][job["expectedPart"]]["stock"] == {
        "Vénissieux": 0,
        "Gennevilliers": 3,
    }
    yasmine = jobs["PLAN-2026-0157"]
    assert (
        yasmine["asset"]["chargeGrams"] == 9530 and yasmine["asset"]["gas"] == "R404A"
    )
    links = full["crosswalk.json"]["technicians"]
    assert any(link["initials"] == "DDE" and not link["techId"] for link in links)
    assert (
        next(link for link in links if job["parentVisitId"] in link["visitIds"])[
            "status"
        ]
        == "probable"
    )


def test_no_return_without_same_asset_symptom_and_logged_installation(full):
    jobs = [j for j in full["jobs.json"] if j["priorReturns"]]
    assert {j["id"][-4:] for j in jobs if j["branch"] == "Vénissieux"} == {
        "0001",
        "0087",
        "0038",
        "0093",
    }
    records = visits({k: load_csv(k) for k in (IDF, LYON, USAGE)})
    for job in jobs:
        parent = records[job["parentVisitId"]]
        for item in job["priorReturns"]:
            visit = records[item["id"]]
            assert (
                visit.kind == "revisite"
                and visit.status == "terminee"
                and visit.outcome == "resolu"
            )
            assert visit.asset == parent.asset == job["asset"]["id"]
            assert visit.client == parent.client == job["clientRef"]
            assert (
                visit.symptom == parent.symptom
                and job["expectedPart"] in item["partRefs"]
            )
            assert parent.date <= visit.date <= FINANCE_CUTOFF
    parent = records["LY26-5539"]
    visit = records["LY26-5540"]
    visit.reported = "2026-12-02"
    assert not visit.confirms_return(parent, "REGUL-KAL-100")
    visit.reported = None
    assert visit.summary()["sources"][0]["field"] == "Saisi le"
    assert not visit.confirms_return(parent, "wrong")


def test_only_valid_duplicate_establishments_and_traceable_queue_items(full):
    groups = full["crosswalk.json"]["groups"]
    assert len(groups) == 90
    assert sum(len({m["branch"] for m in g["members"]}) == 2 for g in groups) == 37
    assert all(len(g["siret"]) == 14 and g["siret"].isdigit() for g in groups)
    candidates = full["queues.json"]
    assert len(candidates) == len({c["id"] for c in candidates})
    assert {c["entityRef"] for c in candidates if c["category"] == "crosswalk"} == {
        g["siret"] for g in groups
    }
    assert all(c["sources"] and c["queue"] != "field" for c in candidates)
    pending = [c for c in candidates if c["category"] == "reschedule"]
    assert len(pending) == 43 and all(c["blockers"] for c in pending)
    assert all(c["amountCents"] is None for c in pending)


def test_valuation_never_treats_an_alternative_as_unmatched(full):
    matches = full["crosswalk.json"]["matches"]
    possible = {
        ref
        for match in matches
        for ref in [match["visitId"], *match["alternatives"]]
        if ref
    }
    billing = full["billing.json"]
    assert len(billing) == len({v["id"] for v in billing})
    assert {v["id"] for v in billing if v["match"] != "unmatched"} == possible
    assert all(
        not v["reportDate"] or v["date"] <= v["reportDate"] <= FINANCE_CUTOFF
        for v in billing
    )
    assert any(v["reportDate"] is None and v["branch"] == "Vénissieux" for v in billing)
    history = full["history.json"]
    assert {h["type"] for h in history} >= {
        job["asset"]["type"] for job in full["jobs.json"]
    }
    assert all(
        h["date"] <= FINANCE_CUTOFF and h["resolution"] and h["sources"]
        for h in history
    )
