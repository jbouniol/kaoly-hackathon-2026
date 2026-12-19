import type { Job, Part } from '@/contracts/snapshot';
import { emptyFacts } from '@/contracts/events';
import { coverage } from './coverage';
import { fluidAction } from './fluids';
import { shortDate } from './common';

const fluidQuestion = 'Que dit la plaque ?';
const contractQuestion = 'Quel contrat couvre la machine ?';

export function companionQuestions(job: Job) {
  return [
    job.priorReturns.length ? 'Pourquoi vérifier le retour ?' : 'Par quoi commencer ?',
    job.expectedPart
      ? 'Où est la pièce ?'
      : job.asset.gas
        ? fluidQuestion
        : 'Quel est le créneau ?',
    contractQuestion,
  ];
}

// No names, private notes, identifiers or contact details enter the voice context.
export function briefing(job: Job, part?: Part) {
  const prior = job.priorReturns.find(
    (r) => job.expectedPart && r.date < job.date && r.partRefs.includes(job.expectedPart),
  );
  const requested = part?.ref === job.expectedPart ? part : undefined;
  const cover = coverage(job);
  const inspection = fluidAction(job, emptyFacts(), cover);
  const { asset } = job;
  const unit = `${asset.type} ${asset.brand}`;
  const history = prior
    ? `Le bon du ${shortDate(prior.date)} indique un remplacement sur cette machine. Le lien avec ce retour reste à confirmer.`
    : 'Aucun remplacement correspondant n’est confirmé sur ce bon.';
  const schedule = `Créneau du ${shortDate(job.date)}, de ${job.slot.replace('-', ' à ')}. ${job.status === 'en_attente_piece' ? 'Livraison en attente, pas d’heure d’arrivée confirmée.' : 'Ce créneau ne garantit pas l’heure d’arrivée.'}`;
  const stock = requested
    ? `${requested.label.replace(' / ', ', ')}. Au dernier relevé : ${requested.stock.Vénissieux} à Lyon et ${requested.stock.Gennevilliers} à Paris.`
    : 'Le bon ne permet pas de confirmer le stock d’une pièce précise.';
  const plate = !asset.gas
    ? 'Le fluide n’est pas renseigné sur la fiche.'
    : asset.chargeGrams === null
      ? `La fiche indique ${asset.gas}, mais la charge manque. Relève la masse totale en kilos sur la plaque.`
      : `Le parc indique ${(asset.chargeGrams / 1000).toLocaleString('fr-FR')} kilos de ${asset.gas}. Vérifie la valeur sur la plaque.`;
  const next = prior
    ? 'Avant de repartir, fais vérifier le bon du retour par le planning.'
    : cover.blocked
      ? 'Vérifie le lien entre l’équipement et le contrat avec le bureau.'
      : job.status === 'en_attente_piece'
        ? 'Vérifie la réception effective de la pièce avec le magasin avant le départ.'
        : 'Commence par comparer la référence de la plaque au modèle indiqué sur le bon.';
  return {
    unit,
    history,
    next,
    schedule,
    stock,
    plate,
    model: asset.model,
    contract: cover.reason,
    inspection: inspection
      ? [
          inspection.title,
          ...inspection.reasons.filter((line) => !line.includes('×')).slice(-2),
        ].join('. ')
      : 'La fiche seule ne permet pas de certifier qu’un contrôle a été fait.',
    prior: !!prior,
  };
}

type Topic = 'next' | 'history' | 'plate' | 'stock' | 'contract' | 'schedule' | 'unit';
const normalize = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

export function createGuide(job: Job, part?: Part) {
  const facts = briefing(job, part);
  const proof = job.parentVisit
    ? `Le diagnostic du ${shortDate(job.parentVisit.date)} est à comparer avec le bon de retour.`
    : 'Vérifie le dossier avec le planning avant de conclure.';
  const details: Record<Topic, string> = {
    next: facts.prior ? facts.history : facts.plate,
    history: `${proof} N’annule rien sans confirmation.`,
    plate:
      job.asset.chargeGrams === null
        ? 'Cherche la ligne de charge totale en kilogrammes, près du type de fluide. Ne note pas une quantité d’appoint.'
        : facts.inspection,
    stock: job.expectedPart
      ? 'Le relevé ne prouve ni la réservation ni la livraison. Confirme avec le magasin avant tout transfert.'
      : 'Précise la référence avec le magasin avant de commander.',
    contract:
      'La couverture dépend de la machine et de la date de visite, pas du seul nom du client. Fais valider tout écart.',
    schedule:
      job.status === 'en_attente_piece'
        ? 'Tant que la réception n’est pas confirmée, ne promets pas de passage.'
        : 'Le planning contient un créneau, pas une position en direct.',
    unit: `Modèle inscrit au parc : ${facts.model}. Compare-le à la plaque signalétique accessible, sans démonter l’appareil.`,
  };
  const greeting = `${facts.unit}. ${facts.next} Tu peux m’interrompre à tout moment.`;
  let topic: Topic = 'next';
  let last = greeting;
  function answer(question: string) {
    const q = normalize(question);
    const tell = (text: string) => {
      last = text;
      return text;
    };
    const discuss = (key: Topic) => {
      topic = key;
      return tell(facts[key]);
    };
    if (
      /\b(danger|fumee|incendie|fuite|electri\w*|shunt\w*|demonter|ouvrir|brancher|recharger|pression|vanne|court circuit)\b/.test(
        q,
      )
    )
      return tell(
        'Je ne peux pas guider cette manipulation. Mets-toi en sécurité et contacte le référent technique.',
      );
    if (
      /\b(annul(?:e|er)|factur(?:e|er)|envoie|valid(?:e|er)|reserv(?:e|er)|commande (?:la|le|un|une)|tarif|montant|prix)\b/.test(
        q,
      )
    )
      return tell(
        'Je peux expliquer le bon, pas valider une opération. Le bureau doit vérifier la demande.',
      );
    if (/\b(repete|redis|redire|pas entendu|pas compris|plus lentement)\b/.test(q)) return last;
    if (/\b(garantie|constructeur)\b/.test(q))
      return tell(
        'La garantie constructeur est distincte du contrat. Fais vérifier la pièce et la date de mise en service avant toute demande.',
      );
    if (/\b(contrat|couvert\w*|couvre|formule|prise en charge)\b/.test(q))
      return discuss('contract');
    if (/\b(date|quand|jour)\b/.test(q) && /\b(remplac\w*|pose\w*|repar\w*)\b/.test(q))
      return discuss('history');
    if (/\b(quand|horaire|heure|creneau)\b/.test(q)) return discuss('schedule');
    if (
      /\b(historique|remplac\w*|doublon|precedent\w*|deja|dernier passage|retour)\b/.test(q) &&
      facts.prior
    )
      return discuss('history');
    if (
      /\b(stock|piece|carte|magasin|livr\w*|paris|lyon|disponib\w*|commander)\b/.test(q) ||
      (job.expectedPart && /\b(elle est ou|ou est elle|ou la trouver)\b/.test(q))
    )
      return discuss('stock');
    if (/\b(plaque|charge|fluide|gaz|kilos?|kilogrammes?|kg|etancheite|controle\w*)\b/.test(q)) {
      if (/\b(etancheite|controle\w*)\b/.test(q) && job.asset.chargeGrams !== null) {
        topic = 'plate';
        return tell(facts.inspection);
      }
      return discuss('plate');
    }
    if (/\b(planning|arrivee|rendez vous|passage)\b/.test(q)) return discuss('schedule');
    if (/\b(modele|machine|equipement|marque|appareil|reference)\b/.test(q)) {
      topic = 'unit';
      return tell(`${facts.unit}. ${details.unit}`);
    }
    if (/\b(commencer|faire|commence|premier|depart|priorite|repartir|prochaine etape)\b/.test(q))
      return discuss('next');
    if (
      /\b(plus|precision\w*|precis\w*|indication\w*|detail\w*|developpe|explique|pourquoi|ensuite|comment|continue|et apres)\b/.test(
        q,
      )
    ) {
      if (topic === 'next')
        return discuss(facts.prior ? 'history' : job.expectedPart ? 'stock' : 'plate');
      return tell(details[topic]);
    }
    if (/^(attends?|stop|pause|pardon|arrete)$/.test(q)) return tell('Je t’écoute.');
    return tell(
      'Je n’ai pas cette information. Je peux préciser le planning, le contrat ou la fiche de la machine.',
    );
  }
  return { greeting, answer };
}
