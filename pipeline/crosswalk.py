"""Keep establishment matches and probable paper identities separate from contracts."""

from collections import defaultdict

from .normalize import Tables, iso, siret
from .schedule import CRM_IDF, CRM_LYON, LYON, ROSTER, STAFF, index


def clients(tables: Tables) -> dict:
    return index(tables, CRM_IDF, "id_client") | index(tables, CRM_LYON, "Code")


def groups(customers: dict) -> list[dict]:
    by_number = defaultdict(list)
    for ref, (row, proof) in customers.items():
        paris = proof["table"] == CRM_IDF
        number = siret(row["siret" if paris else "Siret"])
        if number:
            by_number[number].append(
                {
                    "id": ref,
                    "name": row["raison_sociale" if paris else "Nom"],
                    "branch": "Gennevilliers" if paris else "Vénissieux",
                }
            )
    return [
        {"siret": number, "members": members}
        for number, members in sorted(by_number.items())
        if len(members) > 1
    ]


def technician_links(tables: Tables) -> list[dict]:
    """Group slips by identical evidence. Missing or contradictory rosters stay unresolved."""
    employees = defaultdict(list)
    for row in tables[STAFF]:
        if row["site"] == "Vénissieux" and row["service"] in {
            "Technique",
            "Installation",
        }:
            employees[row["initiales"]].append(row)
    roster = {(r["matricule"], r["date"]): r["statut"] for r in tables[ROSTER]}
    by_evidence = defaultdict(list)
    for row in tables[LYON]:
        day, initials = iso(row["Date interv"]), row["Tech"]
        candidates = tuple(
            r["matricule"]
            for r in employees[initials]
            if r["date_entree"] <= day
            and (not r["date_sortie"] or day <= r["date_sortie"])
        )
        working = tuple(
            ref for ref in candidates if roster.get((ref, day)) == "travail"
        )
        missing = tuple(ref for ref in candidates if (ref, day) not in roster)
        by_evidence[initials, candidates, working, missing].append(row["N° bon"])
    result = []
    for (initials, candidates, working, missing), ids in sorted(by_evidence.items()):
        probable = working[0] if len(working) == 1 and not missing else None
        result.append(
            {
                "initials": initials,
                "candidates": list(candidates),
                "working": list(working),
                "missingRoster": list(missing),
                "techId": probable,
                "visitIds": ids,
                "method": "site_employment_roster",
                "status": "probable" if probable else "review",
            }
        )
    return result
