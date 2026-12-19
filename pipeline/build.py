"""Compile deterministic, traceable snapshots from the original read-only exports."""

import argparse
import json
from hashlib import sha256
from pathlib import Path

from examples.load_data import DATA_DIR, load_csv

from .collections_queue import collections_queue
from .crosswalk import clients, groups, technician_links
from .history import billing, history
from .metrics import metrics
from .normalize import FINANCE_CUTOFF, SCHEDULE_AS_OF, Tables, siret
from .queues import customer_reviews, renewals, rescheduling
from .reconcile import reconcile
from .schedule import (
    ASSETS,
    IDF,
    LAUNCH_TABLES,
    LYON,
    USAGE,
    Visit,
    catalog,
    jobs,
    visits,
)

OUTPUT = Path(__file__).resolve().parents[1] / "web/generated/v1"
RULES_VERSION = "2026.1"


def encode(data: object) -> bytes:
    return (
        json.dumps(data, ensure_ascii=False, allow_nan=False, separators=(",", ":"))
        + "\n"
    ).encode("utf-8")


def quality(
    tables: Tables, records: dict[str, Visit], schedule: list[dict]
) -> list[str]:
    duplicates = len(tables[IDF]) + len(tables[LYON]) - len(records)
    unlinked = sum(r["intervention_id"] not in records for r in tables[USAGE])
    durations = sum(v.duration is None for v in records.values())
    pending = sum(
        not v.reported or v.reported > FINANCE_CUTOFF for v in records.values()
    )
    unknown = sum(
        j["asset"]["chargeGrams"] is None for j in schedule if j["asset"]["gas"]
    )
    conflicts = sum(
        any(
            s["table"] == ASSETS and s.get("field") == "client_ref"
            for s in j["sources"]
        )
        for j in schedule
    )
    return [
        f"Excluded {duplicates:,} identical visit rows from matching. Raw counts still include them.",
        f"{unlinked:,} part installations count towards demand but have no identifiable work order or case.",
        f"After deduplication, {durations:,} visits lack a valid duration. No labour value was calculated for them.",
        f"{pending:,} Lyon work orders had no confirmed entry date at close. A recorded installation alone warrants a check, not an invoice.",
        f"{unknown:,} jobs list a refrigerant but no charge quantity.",
        f"Jobs to review because the schedule and equipment register list different customers: {conflicts:,}.",
    ]


def snapshot(profile: str) -> dict[str, bytes]:
    schema = json.loads((DATA_DIR / "SCHEMA.json").read_bytes())
    tables, counts, hashes = {}, {}, {}
    for entry in schema["files"]:
        path = entry["path"]
        if profile == "launch" and path not in LAUNCH_TABLES:
            continue
        hashes[path] = sha256((DATA_DIR / path).read_bytes()).hexdigest()
        if entry["format"] == "csv":
            tables[path] = load_csv(path)
            counts[path] = len(tables[path])
        else:
            with (DATA_DIR / path).open("rb") as stream:
                counts[path] = sum(bool(line.strip()) for line in stream)
    records = visits(tables)
    schedule = jobs(tables, records)
    warnings = quality(tables, records, schedule)
    outputs = {
        "jobs": schedule,
        "catalog": catalog(tables),
        "crosswalk": {"groups": [], "technicians": [], "matches": []},
        "queues": [],
        "metrics": [],
        "history": [],
    }
    capabilities = ["jobs", "catalog"]
    if profile == "full":
        customers = clients(tables)
        aliases = groups(customers)
        technicians = technician_links(tables)
        matches = reconcile(tables)
        outputs["crosswalk"] = {
            "groups": aliases,
            "technicians": technicians,
            "matches": matches,
        }
        outputs["queues"] = [
            *customer_reviews(customers, aliases),
            *rescheduling(tables, schedule, outputs["catalog"]["parts"]),
            *renewals(tables, customers),
            *collections_queue(tables, aliases),
        ]
        outputs["metrics"] = metrics(tables, matches)
        outputs["history"] = history(tables, records)
        outputs["billing"] = billing(tables, records, matches)
        capabilities = list(outputs)
        unidentified = sum(
            siret(r.get("siret", r.get("Siret", ""))) is None
            for r, _ in customers.values()
        )
        unresolved = sum(
            len(link["visitIds"]) for link in technicians if link["techId"] is None
        )
        warnings.extend(
            [
                f"Kept {unidentified:,} records separate because they lack a valid SIRET.",
                f"The roster does not identify a single technician for {unresolved:,} Lyon work orders.",
                "Matches without a direct reference are tentative. A paper work order with no entry date does not prove submission.",
            ]
        )
    encoded = {f"{name}.json": encode(data) for name, data in outputs.items()}
    manifest = {
        "schemaVersion": 1,
        "profile": profile,
        "sourceHashes": hashes,
        "rowCounts": counts,
        "financeCutoff": FINANCE_CUTOFF,
        "scheduleAsOf": SCHEDULE_AS_OF,
        "rulesVersion": RULES_VERSION,
        "capabilities": capabilities,
        "warnings": warnings,
    }
    digest = sha256(encode(manifest))
    for content in encoded.values():
        digest.update(content)
    manifest["snapshotId"] = f"v1-{profile}-{digest.hexdigest()[:16]}"
    encoded["manifest.json"] = encode(manifest)
    return encoded


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--profile", choices=["launch", "full"], default="full")
    parser.add_argument(
        "--check", action="store_true", help="Compare bytes without writing anything"
    )
    args = parser.parse_args()
    files = snapshot(args.profile)
    if args.check:
        stale = [
            name
            for name, content in files.items()
            if not (OUTPUT / name).is_file() or (OUTPUT / name).read_bytes() != content
        ]
        if args.profile == "launch" and (OUTPUT / "billing.json").exists():
            stale.append("billing.json")
        if stale:
            raise SystemExit("Missing or stale snapshots: " + ", ".join(stale))
    else:
        OUTPUT.mkdir(parents=True, exist_ok=True)
        for name, content in files.items():
            (OUTPUT / name).write_bytes(content)
        if args.profile == "launch":
            (OUTPUT / "billing.json").unlink(missing_ok=True)
    print(
        f"{args.profile}: {len(files)} files, {sum(map(len, files.values())):,} bytes"
    )


if __name__ == "__main__":
    main()
