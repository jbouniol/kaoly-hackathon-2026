"""Source-backed proposals only: no reservation, renewal or collection is executed."""

from collections import Counter
from datetime import date, timedelta

from .normalize import FINANCE_CUTOFF, SCHEDULE_AS_OF, Tables, cents
from .schedule import CONTRACTS, ROSTER, source


def customer_reviews(customers: dict, groups: list[dict]) -> list[dict]:
    reviews = []
    for group in groups:
        ref, members = group["siret"], group["members"]
        branches = sorted({m["branch"] for m in members})
        reviews.append(
            {
                "id": f"crosswalk:{ref}",
                "queue": "contracts",
                "category": "crosswalk",
                "entityRef": ref,
                "title": f"Comparer les fiches · {members[0]['name']}",
                "detail": f"{' et '.join(branches)} : {len(members)} fiches portent le même SIRET. Valider le lien sans fusion ni transfert de contrat.",
                "amountCents": None,
                "basis": None,
                "dueDate": None,
                "blockers": [],
                "sources": [customers[m["id"]][1] for m in members],
            }
        )
    return reviews


def renewals(tables: Tables, customers: dict) -> list[dict]:
    """Distinguish win-backs from reminders for the next documented annual cycle."""
    results = []
    for n, row in enumerate(tables[CONTRACTS], 2):
        if row["reconduction"] != "expresse":
            continue
        expired = row["statut"] == "échu non renouvelé"
        if expired and row["date_fin"] and row["date_fin"] <= FINANCE_CUTOFF:
            due = row["date_fin"]
            label = "Contrat échu"
            detail = (
                "Échéance dépassée. Vérifier le parc et proposer une nouvelle offre."
            )
        elif row["statut"] == "actif" and row["dernier_renouvellement"]:
            # Only flag contracts with an explicit anniversary due within one month.
            renewed = date.fromisoformat(row["dernier_renouvellement"])
            anniversary = renewed.replace(year=renewed.year + 1)
            if anniversary.isoformat()[:7] != SCHEDULE_AS_OF[:7]:
                continue
            previous_month = anniversary.replace(day=1) - timedelta(days=1)
            due = previous_month.replace(
                day=min(anniversary.day, previous_month.day)
            ).isoformat()
            label = "Renouvellement à vérifier"
            detail = "Échéance estimée d’après le dernier renouvellement. Vérifier la proposition avant toute reconduction."
        else:
            continue
        ref = row["contrat_id"]
        customer, proof = customers[row["client_ref"]]
        name = customer.get("raison_sociale") or customer["Nom"]
        results.append(
            {
                "id": f"renewal:{ref}",
                "queue": "contracts",
                "category": "renewal",
                "entityRef": ref,
                "title": f"{label} · {name}",
                "detail": f"{row['formule']} · {detail} Prix annuel de référence, non acquis.",
                "amountCents": cents(row["prix_annuel_ht"]),
                "basis": "HT",
                "dueDate": due,
                "blockers": [],
                "sources": [source(CONTRACTS, ref, n), proof],
            }
        )
    return sorted(results, key=lambda r: r["dueDate"], reverse=True)


def rescheduling(tables: Tables, schedule: list[dict], parts: dict) -> list[dict]:
    """Look for a free later slot, on the same technician's roster, in priority order."""
    roster = {
        (r["matricule"], r["date"]): source(ROSTER, r["matricule"], n)
        for n, r in enumerate(tables[ROSTER], 2)
        if r["statut"] == "travail"
    }
    booked = Counter((j["techId"], j["date"], j["slot"]) for j in schedule)
    slots = sorted({(j["date"], j["slot"]) for j in schedule})
    waiting = [j for j in schedule if j["status"] == "en_attente_piece"]
    results = []
    for job in sorted(
        waiting, key=lambda j: (j["priority"], j["date"], j["slot"], j["id"])
    ):
        tech, day, slot = job["techId"], job["date"], job["slot"]
        part = parts[job["expectedPart"]]
        stock = part["stock"]
        sources = list(job["sources"])
        blockers = ["Livraison non confirmée."]
        detail = [
            f"{job['priority']} · {part['label']}",
            f"Stock : {stock['Vénissieux']} à Lyon, {stock['Gennevilliers']} à Paris.",
        ]
        if booked[tech, day, slot] > 1:
            blockers.append("Chevauchement dans le planning initial.")
        if job["roster"] != "travail":
            blockers.append("Disponibilité initiale à vérifier.")
        if job["priorReturns"]:
            blockers.insert(
                0, "Pose déjà documentée : vérifier le retour avant tout transfert."
            )
            sources.extend(job["parentVisit"]["sources"])
            sources.extend(job["priorReturns"][0]["sources"])
            if any(s.get("field") == "Saisi le" for s in sources):
                blockers.append(
                    "Date de saisie papier inconnue : confirmer le bon auprès du dispatch."
                )
        else:
            for new_day, new_slot in slots:
                if (
                    (new_day, new_slot) <= (day, slot)
                    or (tech, new_day) not in roster
                    or booked[tech, new_day, new_slot]
                ):
                    continue
                booked[tech, new_day, new_slot] += 1
                proof = roster[tech, new_day]
                if proof not in sources:
                    sources.append(proof)
                next_date = date.fromisoformat(new_day).strftime("%d/%m")
                detail.append(
                    f"Option après réception : {next_date} à {new_slot[:5]}, sous réserve du trajet et de l’accord du client. Aucune réservation."
                )
                break
            else:
                detail.append(
                    "Pas de créneau ultérieur identifié sur le planning de ce technicien."
                )
        results.append(
            {
                "id": f"reschedule:{job['id']}",
                "queue": "parts",
                "category": "reschedule",
                "entityRef": job["id"],
                "title": f"Retour à vérifier · {job['clientName']}",
                "detail": " ".join(detail),
                "amountCents": None,
                "basis": None,
                "dueDate": day,
                "blockers": blockers,
                "sources": sources,
            }
        )
    return results
