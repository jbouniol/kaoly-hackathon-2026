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
    ? `Le ${shortDate(prior.date)}, un technicien a déjà changé cette pièce. Il faut vérifier si c’est bien la même panne.`
    : 'Sur ce bon, je ne vois pas de remplacement confirmé pour cette panne.';
  const schedule = `C’est prévu le ${shortDate(job.date)}, entre ${job.slot.replace('-', ' et ')}. ${job.status === 'en_attente_piece' ? 'Mais on attend encore la pièce.' : 'Je n’ai pas d’heure plus précise.'}`;
  const stock = requested
    ? requested.stock.Vénissieux === 0
      ? requested.stock.Gennevilliers === 0
        ? 'D’après le dernier relevé, il n’en reste ni à Lyon, ni à Paris.'
        : `À Lyon, il n’y en a plus. Au dernier relevé, il en restait ${requested.stock.Gennevilliers} à Paris.`
      : `Au dernier relevé, il y en avait ${requested.stock.Vénissieux} à Lyon et ${requested.stock.Gennevilliers} à Paris.`
    : 'Je n’ai pas la référence de la pièce. Tu peux la vérifier avec le magasin ?';
  const plate = !asset.gas
    ? 'Je n’ai pas le type de fluide sur la fiche. Tu le vois sur la plaque ?'
    : asset.chargeGrams === null
      ? `C’est du ${asset.gas}. La charge manque sur le bon. Tu vois un poids sur la plaque ?`
      : `Sur la fiche, j’ai ${(asset.chargeGrams / 1000).toLocaleString('fr-FR')} ${asset.chargeGrams <= 1000 ? 'kilo' : 'kilos'} de ${asset.gas}. Tu as la même chose sur la plaque ?`;
  const next = prior
    ? 'Avant de repartir, vérifie avec le planning si tu dois vraiment y retourner.'
    : cover.blocked
      ? 'Demande au bureau de vérifier si le contrat correspond bien à cette machine.'
      : job.status === 'en_attente_piece'
        ? 'Avant de partir, appelle le magasin pour vérifier que la pièce est bien arrivée.'
        : 'Tu peux commencer par comparer le modèle sur la plaque avec celui du bon.';
  let contract = cover.reason;
  if (!cover.blocked) {
    if (cover.tier) contract = `Oui, cette machine est couverte par la formule ${cover.tier}.`;
    else if (!job.contract)
      contract = 'Je ne vois pas de contrat pour cette machine. La visite est hors contrat.';
    else if (job.contract.end && job.contract.end < job.date)
      contract = `Le contrat ${job.contract.tier} a pris fin le ${shortDate(job.contract.end)}. Il ne couvre plus cette visite.`;
  }
  let check = 'Je ne peux pas te confirmer le dernier contrôle. Il faut regarder le registre.';
  if (inspection?.kind === 'fluid_offer')
    check = 'Le contrôle est à proposer à part. Aucun contrôle enregistré pour cette visite.';
  else if (inspection?.kind === 'fluid_included')
    check = 'Le contrôle est inclus dans le contrat. Il reste à le planifier.';
  else if (inspection?.kind === 'fluid_review')
    check =
      asset.chargeGrams === null ? plate : 'Demande le justificatif du dernier contrôle au bureau.';
  return {
    unit,
    history,
    next,
    schedule,
    stock,
    plate,
    model: asset.model,
    contract,
    inspection: check,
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

const fixed = {
  caution: 'Là, je ne peux pas te guider. Mets-toi en sécurité et appelle le référent technique.',
  approval: 'Je ne peux pas valider ça. Il faut le vérifier avec le bureau.',
  warranty: 'Pour la garantie, il faut vérifier la pièce et la date de mise en service.',
  pause: 'Oui, je t’écoute.',
  unknown: 'Je n’ai pas cette information. On regarde ensemble le bon, le stock ou le contrat ?',
};

export function createGuide(job: Job, part?: Part) {
  const facts = briefing(job, part);
  const details: Record<Topic, string> = {
    next: facts.prior ? facts.history : facts.plate,
    history: job.parentVisit
      ? `Compare le diagnostic du ${shortDate(job.parentVisit.date)} avec le bon de retour. Le planning pourra te dire si tu dois y aller.`
      : 'Vérifie avec le planning avant de repartir.',
    plate:
      job.asset.gas && job.asset.chargeGrams === null
        ? 'Regarde à côté du nom du fluide. Ce qu’il nous faut, c’est la charge totale en kilogrammes.'
        : facts.inspection,
    stock: job.expectedPart
      ? 'Appelle le magasin avant de partir. Même si la pièce est en stock, ça ne garantit pas la livraison.'
      : 'Demande au magasin de vérifier la référence avant de commander.',
    contract:
      'Pour vérifier la couverture, regarde la machine et la date de visite. Le nom du client ne suffit pas.',
    schedule:
      job.status === 'en_attente_piece'
        ? 'Tant que la pièce n’est pas arrivée, mieux vaut ne pas promettre d’heure au client.'
        : 'Je vois le créneau prévu, mais pas la position du technicien.',
    unit: 'Je t’ai mis le modèle à l’écran. Compare-le à la plaque, sans démonter la machine.',
  };
  const greeting = facts.prior
    ? `Salut ! Pour la machine ${job.asset.brand}, j’ai un doute. On dirait que la pièce a déjà été changée. On vérifie ?`
    : job.status === 'en_attente_piece'
      ? 'Salut ! On attend encore une pièce. Tu veux qu’on regarde le stock ?'
      : 'Salut ! J’ai le bon sous les yeux. Tu veux vérifier quoi en premier ?';
  const machine = `${facts.unit}. Modèle : ${facts.model}.`;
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
      return tell(fixed.caution);
    if (
      /\b(annul(?:e|er)|factur(?:e|er)|envoie|valid(?:e|er)|reserv(?:e|er)|commande (?:la|le|un|une)|tarif|montant|prix)\b/.test(
        q,
      )
    )
      return tell(fixed.approval);
    if (/\b(repete|redis|redire|pas entendu|pas compris|plus lentement)\b/.test(q)) return last;
    if (/\b(garantie|constructeur)\b/.test(q)) return tell(fixed.warranty);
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
      return tell(machine);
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
    if (/^(attends?|stop|pause|pardon|arrete)$/.test(q)) return tell(fixed.pause);
    return tell(fixed.unknown);
  }
  // Enumerate the same answers used at runtime for the offline voice renderer.
  const lines = () => [
    greeting,
    machine,
    facts.history,
    facts.stock,
    facts.plate,
    facts.contract,
    facts.next,
    facts.schedule,
    facts.inspection,
    ...Object.values(details),
    ...Object.values(fixed),
  ];
  return { greeting, answer, lines };
}
