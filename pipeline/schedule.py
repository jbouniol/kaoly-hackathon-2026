"""Join the live schedule to asset, roster and documented visit evidence."""

from collections import Counter, defaultdict
from dataclasses import dataclass

from .normalize import FINANCE_CUTOFF, Tables, cents, iso, minutes, scaled

SCHEDULE = "interventions/interventions_planifiees.csv"
IDF = "interventions/interventions_idf.csv"
LYON = "interventions/interventions_lyon.csv"
USAGE = "interventions/pieces_utilisees.csv"
ASSETS = "parc/parc_equipements.csv"
STAFF = "rh/salaries.csv"
ROSTER = "rh/planning_techniciens.csv"
CONTRACTS = "contrats/contrats_maintenance.csv"
PARTS = "stock/catalogue_pieces.csv"
STOCK = "stock/stock_magasins.csv"
VANS = "stock/stock_vehicules.csv"
CLAIMS = "stock/garanties_constructeur.csv"
CRM_IDF = "crm/clients_idf_sellsy.csv"
CRM_LYON = "crm/clients_lyon_ebp.csv"
LAUNCH_TABLES = (
    SCHEDULE,
    IDF,
    LYON,
    USAGE,
    ASSETS,
    STAFF,
    ROSTER,
    CONTRACTS,
    PARTS,
    STOCK,
    VANS,
    CLAIMS,
    CRM_IDF,
    CRM_LYON,
)


def source(table: str, key: str, row: int) -> dict:
    return {"table": table, "id": key, "row": row}


def index(tables: Tables, table: str, field: str) -> dict:
    rows = {
        r[field]: (r, source(table, r[field], n))
        for n, r in enumerate(tables[table], 2)
    }
    if len(rows) != len(tables[table]):
        raise ValueError(f"Duplicate {field} in {table}")
    return rows


def catalog(tables: Tables) -> dict:
    warehouses = index(tables, STOCK, "ref")
    uses = Counter(r["ref_piece"] for r in tables[USAGE])
    vans = defaultdict(dict)
    for r in tables[VANS]:
        vans[r["ref"]][r["technicien"]] = {
            "qty": int(r["quantite"]),
            "target": int(r["quantite_cible_kit"]),
        }
    parts = {}
    for r in tables[PARTS]:
        ref = r["ref"]
        depot = warehouses[ref][0]
        parts[ref] = {
            "ref": ref,
            "label": r["libelle"],
            "family": r["famille"],
            "brand": r["marque"],
            "buyCents": cents(r["prix_achat_ht"]),
            "sellCents": cents(r["prix_vente_ht"]),
            "stock": {
                "Gennevilliers": int(depot["stock_gennevilliers"]),
                "Vénissieux": int(depot["stock_venissieux"]),
            },
            "vans": vans[ref],
            "uses": uses[ref],
        }
    claims = [
        {
            "visitId": r["intervention_id"],
            "ref": r["ref_piece"],
            "assetId": r["equipement_id"],
        }
        for r in tables[CLAIMS]
        if r["date_demande"] <= FINANCE_CUTOFF
    ]
    return {"parts": parts, "claims": claims}


def contract_data(r: dict) -> dict:
    return {
        "id": r["contrat_id"],
        "tier": r["formule"],
        "start": iso(r["date_debut"]),
        "end": iso(r["date_fin"]),
        "status": r["statut"],
        "annualCents": cents(r["prix_annuel_ht"]),
        "clientRef": r["client_ref"],
    }


def asset_data(r: dict) -> dict:
    return {
        "id": r["equipement_id"],
        "type": r["type"],
        "brand": r["marque"],
        "model": r["modele"],
        "installed": iso(r["date_mise_en_service"]),
        "gas": r["fluide"] or None,
        "chargeGrams": scaled(r["charge_kg"], 1000),
        "lastCheck": iso(r["dernier_controle_etancheite"]),
        "contractId": r["contrat_id"] or None,
    }


LYON_TYPES = {
    "DEP": "depannage",
    "RETOUR": "revisite",
    "CTRL FLUIDE": "controle_etancheite",
    "PREV": "preventive",
    "INSTAL": "installation",
    "VISITE": "visite_devis",
}


@dataclass(slots=True)
class Visit:
    id: str
    client: str
    asset: str
    date: str
    kind: str
    status: str
    outcome: str
    symptom: str
    notes: str
    duration: int | None
    reported: str | None
    sources: list[dict]
    parts: list[dict]

    def summary(self) -> dict:
        return {
            "id": self.id,
            "date": self.date,
            "symptom": self.symptom,
            "outcome": self.outcome,
            "partRefs": [p["ref"] for p in self.parts],
            "minutes": self.duration,
            "sources": self.sources
            if self.reported
            else [{**self.sources[0], "field": "Saisi le"}, *self.sources[1:]],
        }

    def confirms_return(self, parent: "Visit", ref: str) -> bool:
        # An undated paper slip can trigger a review with a recorded installation,
        # never a billing decision. A known future entry cannot support even a review.
        return (
            self.kind == "revisite"
            and self.status == "terminee"
            and self.outcome == "resolu"
            and parent.date <= self.date <= FINANCE_CUTOFF
            and (not self.reported or self.date <= self.reported <= FINANCE_CUTOFF)
            and (
                not parent.reported or parent.date <= parent.reported <= FINANCE_CUTOFF
            )
            and parent.id != self.id
            and self.client == parent.client
            and self.asset == parent.asset
            and self.symptom != ""
            and self.symptom == parent.symptom
            and any(p["ref"] == ref and p["quantity"] > 0 for p in self.parts)
        )


def visits(tables: Tables) -> dict[str, Visit]:
    records = {}
    seen = {}
    for table in (IDF, LYON):
        for n, r in enumerate(tables[table], 2):
            if table == IDF:
                key = r["intervention_id"]
                day = iso(r["debut_intervention"])
                visit = Visit(
                    key,
                    r["client_ref"],
                    r["equipement_id"],
                    day,
                    r["type"],
                    r["statut"],
                    r["resultat"],
                    r["symptome_client"],
                    r["compte_rendu"],
                    minutes(r["duree_sur_site_min"]),
                    day,
                    [source(table, key, n)],
                    [],
                )
            else:
                key = r["N° bon"]
                visit = Visit(
                    key,
                    r["Code client"],
                    r["Matériel"],
                    iso(r["Date interv"]),
                    LYON_TYPES[r["Type"]],
                    r["Etat"].lower().replace(" ", "_"),
                    r["Résultat"].replace(" ", "_"),
                    r["Panne signalée"],
                    r["Observations"],
                    minutes(r["Durée"]),
                    iso(r["Saisi le"]),
                    [source(table, key, n)],
                    [],
                )
            if key in seen:
                if r != seen[key]:
                    raise ValueError(f"Conflicting visits for {key}")
                continue
            seen[key] = r
            records[key] = visit
    for n, r in enumerate(tables[USAGE], 2):
        visit = records.get(r["intervention_id"])
        if visit is None:
            continue
        visit.parts.append({"ref": r["ref_piece"], "quantity": float(r["quantite"])})
        visit.sources.append(source(USAGE, visit.id, n))
    return records


def jobs(tables: Tables, records: dict[str, Visit]) -> list[dict]:
    clients = index(tables, CRM_IDF, "id_client") | index(tables, CRM_LYON, "Code")
    assets = index(tables, ASSETS, "equipement_id")
    staff = index(tables, STAFF, "matricule")
    contracts = index(tables, CONTRACTS, "contrat_id")
    stock = index(tables, STOCK, "ref")
    roster = {
        (r["matricule"], r["date"]): (r["statut"], source(ROSTER, r["matricule"], n))
        for n, r in enumerate(tables[ROSTER], 2)
    }
    returns = defaultdict(list)
    for visit in records.values():
        if visit.kind == "revisite":
            returns[visit.asset].append(visit)
    output = []
    for n, r in enumerate(tables[SCHEDULE], 2):
        key, day, tech = r["planif_id"], r["date_prevue"], r["technicien"]
        asset, asset_source = assets[r["equipement_id"]]
        employee, employee_source = staff[tech]
        sources = [source(SCHEDULE, key, n), asset_source, employee_source]
        if asset["client_ref"] != r["client_ref"]:
            sources[1] = {**asset_source, "field": "client_ref"}
            sources.extend(
                clients[client][1] for client in (r["client_ref"], asset["client_ref"])
            )
        if employee["site"] != r["agence"]:
            raise ValueError(f"Invalid employee branch for {key}")
        shift = roster.get((tech, day))
        if shift:
            sources.append(shift[1])
        contract = contracts.get(asset["contrat_id"])
        if contract:
            sources.append(contract[1])
        ref = r["piece_attendue"] or None
        if ref:
            sources.append(stock[ref][1])
        parent_id = r["intervention_origine"] or None
        parent = records[parent_id] if parent_id else None
        prior = []
        if (
            parent
            and ref
            and parent.client == r["client_ref"]
            and parent.asset == r["equipement_id"]
        ):
            prior = [
                v.summary()
                for v in returns[parent.asset]
                if v.confirms_return(parent, ref)
            ]
        output.append(
            {
                "id": key,
                "branch": r["agence"],
                "date": day,
                "slot": r["creneau_prevu"],
                "priority": r["priorite"],
                "status": r["statut"],
                "type": r["type"],
                "clientRef": r["client_ref"],
                "clientName": r["client_nom"],
                "techId": tech,
                "techName": f"{employee['prenom']} {employee['nom']}",
                "asset": asset_data(asset),
                "contract": contract_data(contract[0]) if contract else None,
                "parentVisitId": parent_id,
                "parentVisit": parent.summary() if parent else None,
                "expectedPart": ref,
                "priorReturns": prior,
                "roster": shift[0] if shift else None,
                "sources": sources,
            }
        )
    return output
