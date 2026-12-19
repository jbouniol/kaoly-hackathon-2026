"""Representative resolved cases for support and a separate offline valuation input."""

from collections import defaultdict

from .normalize import EBP, FINANCE_CUTOFF, SAGE, Tables, invoice_rows
from .schedule import ASSETS, CONTRACTS, IDF, LYON, Visit, contract_data, index


def history(tables: Tables, records: dict[str, Visit]) -> list[dict]:
    """Keep up to three distinct recent symptoms per equipment, brand and fault family."""
    assets = index(tables, ASSETS, "equipement_id")
    by_issue = defaultdict(set)
    output = []
    for visit in sorted(records.values(), key=lambda v: (v.date, v.id), reverse=True):
        if (
            visit.kind not in {"depannage", "revisite"}
            or visit.status != "terminee"
            or visit.outcome != "resolu"
            or not visit.notes
            or not visit.symptom
            or not visit.reported
            or not visit.date <= visit.reported <= FINANCE_CUTOFF
        ):
            continue
        equipment = assets.get(visit.asset)
        if not equipment or equipment[0]["client_ref"] != visit.client:
            continue
        asset, proof = equipment
        source = visit.sources[0]
        fault = tables[source["table"]][source["row"] - 2].get("code_panne", "")
        refs = [p["ref"] for p in visit.parts]
        # Lyon has no fault code. Only a formal part line can identify a family.
        family = fault or (refs[0].split("-")[0] if refs else "")
        seen = by_issue[asset["type"], asset["marque"], family]
        symptom = visit.symptom.casefold()
        if len(seen) >= 3 or symptom in seen:
            continue
        seen.add(symptom)
        output.append(
            {
                "id": visit.id,
                "date": visit.date,
                "type": asset["type"],
                "brand": asset["marque"],
                "symptom": visit.symptom,
                "resolution": visit.notes,
                "partRefs": refs,
                "sources": [*visit.sources, proof],
            }
        )
    return output


def _direct_visits(tables: Tables) -> set[str]:
    return {
        row[field].strip()
        for table, field in ((SAGE, "intervention_id"), (EBP, "Réf. bon"))
        for _, row, _, _ in invoice_rows(tables, table)
        if row[field].strip()
    }


def billing(
    tables: Tables, records: dict[str, Visit], matches: list[dict]
) -> list[dict]:
    """Leave all pricing and foreclosure decisions to the same rules as live work orders."""
    assets = index(tables, ASSETS, "equipement_id")
    contracts = index(tables, CONTRACTS, "contrat_id")
    direct = _direct_visits(tables)
    proposals = {}
    for match in matches:
        if ref := match["visitId"]:
            proposals[ref] = "ambiguous" if match["ambiguous"] else "proposed"
        for alternative in match["alternatives"]:
            proposals[alternative] = "ambiguous"

    output = []
    for v in records.values():
        if (
            v.id in direct
            or v.date > FINANCE_CUTOFF
            or v.kind not in {"depannage", "revisite", "controle_etancheite"}
        ):
            continue
        sources = list(v.sources)
        lyon = sources[0]["table"] == LYON
        reported = v.reported
        if not lyon and tables[IDF][sources[0]["row"] - 2]["rapport"] != "app":
            # The IDF mobile app submits at the visit. Paper delivery has no timestamp here.
            reported = None
        equipment = assets.get(v.asset)
        contract_id = None
        if equipment:
            asset, proof = equipment
            if asset["client_ref"] != v.client:
                proof = {**proof, "field": "client_ref"}
            sources.append(proof)
            contract_id = asset["contrat_id"] or None
        contract = contracts.get(contract_id)
        if contract:
            sources.append(contract[1])
        output.append(
            {
                "id": v.id,
                "date": v.date,
                "branch": "Vénissieux" if lyon else "Gennevilliers",
                "type": v.kind,
                "status": v.status,
                "minutes": v.duration,
                "clientRef": v.client,
                "assetId": v.asset if equipment else None,
                "contractId": contract_id,
                "contract": contract_data(contract[0]) if contract else None,
                "parts": v.parts,
                "reportDate": reported
                if reported and v.date <= reported <= FINANCE_CUTOFF
                else None,
                "match": proposals.get(v.id, "unmatched"),
                "sources": sources,
            }
        )
    return output
