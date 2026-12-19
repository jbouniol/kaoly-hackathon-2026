import type { CallLocale, CallReply } from '@/contracts/call';
import type { Job, Part } from '@/contracts/snapshot';
import { emptyFacts } from '@/contracts/events';
import { coverage } from './coverage';
import { fluidAction } from './fluids';
import { assetTypeLabel, SCHEDULE_START, shortDate, TIER_LABELS } from './common';

const ACCENT_RE = /[àâäçéèêëîïôùûüœæ]/;
const PROPER_NOUNS_RE = /\b(?:brévane|vénissieux|glacéo|lycée)\b/giu;
const FR_WORDS = new Set([
  'bonjour',
  'salut',
  'coucou',
  'merci',
  'oui',
  'non',
  'ou',
  'est',
  'sont',
  'et',
  'le',
  'la',
  'les',
  'un',
  'une',
  'des',
  'du',
  'de',
  'au',
  'aux',
  'ce',
  'cet',
  'cette',
  'ces',
  'mon',
  'ma',
  'mes',
  'ton',
  'ta',
  'tes',
  'notre',
  'votre',
  'quel',
  'quelle',
  'quels',
  'quelles',
  'quoi',
  'qui',
  'quand',
  'pourquoi',
  'comment',
  'combien',
  'je',
  'tu',
  'il',
  'elle',
  'on',
  'nous',
  'vous',
  'ils',
  'elles',
  'ne',
  'pas',
  'plus',
  'sur',
  'dans',
  'avec',
  'pour',
  'sans',
  'avant',
  'apres',
  'chez',
  'etre',
  'avoir',
  'faire',
  'aller',
  'voir',
  'piece',
  'pieces',
  'carte',
  'plaque',
  'contrat',
  'retour',
  'magasin',
  'creneau',
  'horaire',
  'heure',
  'heures',
  'fluide',
  'etancheite',
  'controle',
  'garantie',
  'verifier',
  'verifie',
  'verifions',
  'commencer',
  'commence',
  'repete',
  'redis',
  'redire',
  'attends',
  'attend',
  'arrete',
  'pardon',
  'precision',
  'precisions',
  'explique',
  'developpe',
  'suite',
  'ensuite',
  'panne',
  'doublon',
  'deja',
  'dernier',
  'derniere',
  'precedent',
  'precedente',
  'passage',
  'livraison',
  'disponible',
  'dispo',
  'commander',
  'commande',
  'annule',
  'annuler',
  'facture',
  'facturer',
  'tarif',
  'prix',
  'montant',
  'client',
  'bureau',
  'modele',
  'equipement',
  'marque',
  'appareil',
  'reference',
  'dangereux',
  'fumee',
  'incendie',
  'fuite',
  'electrique',
  'demonter',
  'ouvrir',
  'brancher',
  'recharger',
  'pression',
  'vanne',
  'kilogrammes',
  'veux',
  'peux',
  'faut',
  'dois',
  'sil',
  'te',
  'plait',
  'c',
  'l',
  'n',
  'qu',
  'j',
  'y',
  'formule',
  'couvre',
  'couvert',
  'couverte',
  'couverture',
  'remplace',
  'remplacee',
  'pose',
  'posee',
  'entendu',
  'compris',
  'lentement',
  'repartir',
  'prochaine',
  'etape',
  'indication',
  'indications',
  'jour',
  'arrivee',
  'rendez',
  'par',
  'que',
  'dit',
  'tres',
  'bien',
]);
const EN_WORDS = new Set([
  'hello',
  'hi',
  'hey',
  'thanks',
  'thank',
  'yes',
  'no',
  'please',
  'where',
  'what',
  'which',
  'who',
  'when',
  'why',
  'how',
  'is',
  'are',
  'was',
  'were',
  'be',
  'been',
  'do',
  'does',
  'did',
  'have',
  'has',
  'had',
  'can',
  'could',
  'will',
  'would',
  'should',
  'shall',
  'may',
  'might',
  'the',
  'a',
  'an',
  'this',
  'that',
  'these',
  'those',
  'my',
  'your',
  'our',
  'their',
  'his',
  'her',
  'it',
  'its',
  'i',
  'you',
  'we',
  'they',
  'he',
  'she',
  'not',
  'don',
  'doesn',
  'didn',
  'won',
  'wouldn',
  'shouldn',
  'isn',
  'aren',
  'more',
  'in',
  'at',
  'with',
  'for',
  'without',
  'before',
  'after',
  'from',
  'to',
  'of',
  'about',
  'by',
  'part',
  'parts',
  'board',
  'card',
  'plate',
  'nameplate',
  'rating',
  'contract',
  'return',
  'revisit',
  'warehouse',
  'store',
  'slot',
  'timing',
  'time',
  'hour',
  'hours',
  'schedule',
  'scheduled',
  'arrival',
  'fluid',
  'refrigerant',
  'gas',
  'weight',
  'leak',
  'test',
  'check',
  'inspection',
  'warranty',
  'guarantee',
  'verify',
  'start',
  'begin',
  'first',
  'next',
  'repeat',
  'again',
  'slower',
  'wait',
  'hold',
  'stop',
  'sorry',
  'explain',
  'elaborate',
  'clarify',
  'fault',
  'duplicate',
  'already',
  'last',
  'previous',
  'prior',
  'visit',
  'delivery',
  'available',
  'order',
  'cancel',
  'invoice',
  'bill',
  'price',
  'cost',
  'rate',
  'fee',
  'quote',
  'customer',
  'office',
  'dispatch',
  'model',
  'unit',
  'equipment',
  'brand',
  'appliance',
  'unsafe',
  'safe',
  'smoke',
  'fire',
  'electric',
  'wiring',
  'dismantle',
  'open',
  'plug',
  'recharge',
  'pressure',
  'valve',
  'kilograms',
  'need',
  'want',
  'going',
  'tell',
  'me',
  'show',
  'give',
  'plan',
  'covered',
  'covers',
  'coverage',
  'replaced',
  'changed',
  'fixed',
  'repaired',
  'installed',
  'leave',
  'leaving',
  'back',
  'go',
  'read',
  'see',
  'still',
  'waiting',
  'ok',
  'okay',
  'sure',
]);

const normalize = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

export function detectCallLocale(text: string, fallback: CallLocale = 'en'): CallLocale {
  const cleaned = text.replace(PROPER_NOUNS_RE, ' ');
  if (ACCENT_RE.test(cleaned.toLowerCase())) return 'fr';
  const tokens = normalize(cleaned).split(' ').filter(Boolean);
  let fr = 0;
  let en = 0;
  for (const token of tokens) {
    if (token === 'a' && tokens.length === 1) continue;
    const isFr = FR_WORDS.has(token);
    const isEn = EN_WORDS.has(token);
    if (isFr && !isEn) fr++;
    else if (isEn && !isFr) en++;
  }
  if (fr > en) return 'fr';
  if (en > fr) return 'en';
  return fallback;
}

export function companionQuestions(job: Job, locale: CallLocale = 'en') {
  if (locale === 'fr') {
    return [
      job.priorReturns.length ? 'Pourquoi vérifier le retour ?' : 'Par quoi commencer ?',
      job.expectedPart
        ? 'Où est la pièce ?'
        : job.asset.gas
          ? 'Que dit la plaque ?'
          : 'Quel est le créneau ?',
      'Quel contrat couvre la machine ?',
    ];
  }
  return [
    job.priorReturns.length ? 'Why check the return?' : 'Where should I start?',
    job.expectedPart
      ? 'Where is the part?'
      : job.asset.gas
        ? 'What is on the rating plate?'
        : 'What is the time slot?',
    'Which contract covers this unit?',
  ];
}

function frenchBlockedReason(job: Job) {
  const { asset, clientRef, contract, date, sources } = job;
  if (sources.some((s) => s.table === 'parc/parc_equipements.csv' && s.field === 'client_ref')) {
    return 'Le parc et le bon désignent deux clients différents pour cette machine.';
  }
  if (!/^EQ-\d+$/.test(asset.id) || !clientRef.trim()) {
    return 'Identifier la machine et son client dans le parc.';
  }
  if (!contract || !asset.contractId || contract.id !== asset.contractId) {
    return 'Vérifier le contrat rattaché à cette machine dans le parc.';
  }
  if (contract.clientRef !== clientRef) {
    return 'Le contrat de cette machine désigne un autre client.';
  }
  const { start, end, status } = contract;
  if ((end && end < start) || (!end && status !== 'actif')) {
    return 'Vérifier les dates du contrat avant de facturer.';
  }
  if (date >= SCHEDULE_START && end && date <= end && status !== 'actif') {
    return `Contrat signalé ${status} malgré une fin au ${shortDate(end)}. Vérifier la couverture.`;
  }
  if (end && date > end && status === 'actif') {
    return `Contrat indiqué actif malgré une fin au ${shortDate(end)}. Vérifier le renouvellement.`;
  }
  return 'Vérifier le contrat rattaché à cette machine dans le parc.';
}

function briefingFr(job: Job, part?: Part) {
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
  let contract = cover.blocked
    ? frenchBlockedReason(job)
    : 'Je ne vois pas de contrat pour cette machine. La visite est hors contrat.';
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

// No names, private notes, identifiers or contact details enter the voice context.
export function briefing(job: Job, part?: Part, locale: CallLocale = 'en') {
  if (locale === 'fr') return briefingFr(job, part);
  const prior = job.priorReturns.find(
    (r) => job.expectedPart && r.date < job.date && r.partRefs.includes(job.expectedPart),
  );
  const requested = part?.ref === job.expectedPart ? part : undefined;
  const cover = coverage(job);
  const inspection = fluidAction(job, emptyFacts(), cover);
  const { asset } = job;
  const unit = `${assetTypeLabel(asset.type)} ${asset.brand}`;
  const history = prior
    ? `A technician replaced this part on ${shortDate(prior.date)}. Let us check whether this is the same fault.`
    : 'I see no confirmed replacement for this fault on the work order.';
  const schedule = `The visit is set for ${shortDate(job.date)}, between ${job.slot.replace('-', ' and ')}. ${job.status === 'en_attente_piece' ? 'We are still waiting for the part.' : 'I have no more precise arrival time.'}`;
  const stock = requested
    ? requested.stock.Vénissieux === 0
      ? requested.stock.Gennevilliers === 0
        ? 'At the last count, both Lyon and Paris were out of stock.'
        : `Lyon was out of stock at the last count. Paris had ${requested.stock.Gennevilliers}.`
      : `At the last count, Lyon had ${requested.stock.Vénissieux} and Paris had ${requested.stock.Gennevilliers}.`
    : 'I do not have a confirmed part number. Can you check with the warehouse?';
  const plate = !asset.gas
    ? 'The work order does not list the refrigerant. Can you see it on the rating plate?'
    : asset.chargeGrams === null
      ? `The refrigerant is ${asset.gas}. The charge is missing. Can you read the weight on the rating plate?`
      : `The work order lists ${(asset.chargeGrams / 1000).toLocaleString('en-GB')} ${asset.chargeGrams <= 1000 ? 'kilo' : 'kilos'} of ${asset.gas}. Does that match the rating plate?`;
  const next = prior
    ? 'Before heading back, ask dispatch if another visit is needed.'
    : cover.blocked
      ? 'Ask the office to check whether the contract covers this unit.'
      : job.status === 'en_attente_piece'
        ? 'Before you leave, call the warehouse to check that the part has arrived.'
        : 'Start by matching the model on the rating plate to the work order.';
  let contract = cover.reason;
  if (!cover.blocked) {
    if (cover.tier) contract = `The ${TIER_LABELS[cover.tier]} plan covers this unit.`;
    else if (!job.contract) contract = 'I see no contract for this unit. The visit is not covered.';
    else if (job.contract.end && job.contract.end < job.date)
      contract = `The ${TIER_LABELS[job.contract.tier]} contract ended on ${shortDate(job.contract.end)}. It no longer covers this visit.`;
  }
  let check = 'I cannot confirm the last leak test. Please check the register.';
  if (inspection?.kind === 'fluid_offer')
    check = 'Offer the leak test separately. No test is recorded for this visit.';
  else if (inspection?.kind === 'fluid_included')
    check = 'The contract covers the leak test. It still needs to be scheduled.';
  else if (inspection?.kind === 'fluid_review')
    check = asset.chargeGrams === null ? plate : 'Ask the office for the last leak test report.';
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
type SlotKey =
  | Topic
  | 'inspection'
  | 'machine'
  | 'greeting'
  | `detail:${Topic}`
  | `fixed:${keyof (typeof FIXED)['en']}`;

const FIXED = {
  en: {
    caution: 'I cannot guide you on that. Stay safe and call the technical lead.',
    approval: 'I cannot approve that. Check with the office first.',
    warranty: 'For warranty coverage, we need to check the part and the installation date.',
    pause: 'Yes, I am listening.',
    unknown: 'I do not have that information. Should we check the work order, stock, or contract?',
  },
  fr: {
    caution: 'Là, je ne peux pas te guider. Mets-toi en sécurité et appelle le référent technique.',
    approval: 'Je ne peux pas valider ça. Il faut le vérifier avec le bureau.',
    warranty: 'Pour la garantie, il faut vérifier la pièce et la date de mise en service.',
    pause: 'Oui, je t’écoute.',
    unknown: 'Je n’ai pas cette information. On regarde ensemble le bon, le stock ou le contrat ?',
  },
} as const;

function buildPack(job: Job, part: Part | undefined, locale: CallLocale) {
  const facts = briefing(job, part, locale);
  const details: Record<Topic, string> =
    locale === 'fr'
      ? {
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
        }
      : {
          next: facts.prior ? facts.history : facts.plate,
          history: job.parentVisit
            ? `Compare the diagnosis from ${shortDate(job.parentVisit.date)} with the return visit report. Dispatch can confirm whether you need to go back.`
            : 'Check with dispatch before heading back.',
          plate:
            job.asset.gas && job.asset.chargeGrams === null
              ? 'Look next to the refrigerant name. We need the total charge in kilograms.'
              : facts.inspection,
          stock: job.expectedPart
            ? 'Call the warehouse before you leave. Stock on hand does not guarantee delivery.'
            : 'Ask the warehouse to confirm the part number before ordering.',
          contract:
            'Check the unit and the visit date for coverage. The customer name alone is not enough.',
          schedule:
            job.status === 'en_attente_piece'
              ? 'Wait until the part arrives before promising the customer a time.'
              : 'I can see the booked time slot, but not the location of the technician.',
          unit: 'The model is on your screen. Compare it with the rating plate without taking the unit apart.',
        };
  const greeting =
    locale === 'fr'
      ? facts.prior
        ? `Salut ! Pour la machine ${job.asset.brand}, j’ai un doute. On dirait que la pièce a déjà été changée. On vérifie ?`
        : job.status === 'en_attente_piece'
          ? 'Salut ! On attend encore une pièce. Tu veux qu’on regarde le stock ?'
          : 'Salut ! J’ai le bon sous les yeux. Tu veux vérifier quoi en premier ?'
      : facts.prior
        ? `Hi! The part on this ${job.asset.brand} unit may already have been replaced. Shall we check?`
        : job.status === 'en_attente_piece'
          ? 'Hi! We are still waiting for a part. Shall we check stock?'
          : 'Hi! I have the work order here. What would you like to check first?';
  const machine =
    locale === 'fr'
      ? `${facts.unit}. Modèle : ${facts.model}.`
      : `${facts.unit}. Model: ${facts.model}.`;
  const fixed = FIXED[locale];
  const resolve = (slot: SlotKey): string => {
    if (slot === 'greeting') return greeting;
    if (slot === 'machine') return machine;
    if (slot === 'inspection') return facts.inspection;
    if (slot.startsWith('detail:')) return details[slot.slice(7) as Topic];
    if (slot.startsWith('fixed:')) return fixed[slot.slice(6) as keyof typeof fixed];
    return facts[slot as Topic];
  };
  return {
    facts,
    greeting,
    resolve,
    lines: () => [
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
    ],
  };
}

function matchFr(
  q: string,
  job: Job,
  hasPrior: boolean,
  topic: Topic,
): { slot: SlotKey | 'repeat'; topic?: Topic } {
  // A leak inspection or tightness test request is not an active-leak emergency.
  const qSafe = q.replace(
    /\b(?:controle\w*|test\w*|verification|bilan|rapport)\s+(?:de|d|des)\s+fuites?\b/g,
    'controle',
  );
  if (
    /\b(danger|fumee|incendie|fuites?|electri\w*|shunt\w*|demonter|ouvrir|brancher|recharger|pression|vanne|court circuit)\b/.test(
      qSafe,
    )
  )
    return { slot: 'fixed:caution' };
  if (
    /\b(annul(?:e|er)|factur(?:e|er)|envoie|valid(?:e|er)|reserv(?:e|er)|commande (?:la|le|un|une)|tarif|montant|prix)\b/.test(
      q,
    )
  )
    return { slot: 'fixed:approval' };
  if (/\b(repete|redis|redire|pas entendu|pas compris|plus lentement)\b/.test(q))
    return { slot: 'repeat' };
  if (/\b(garantie|constructeur)\b/.test(q)) return { slot: 'fixed:warranty' };
  if (/\b(contrat|couvert\w*|couvre|formule|prise en charge)\b/.test(q))
    return { slot: 'contract', topic: 'contract' };
  if (/\b(date|quand|jour)\b/.test(q) && /\b(remplac\w*|pose\w*|repar\w*)\b/.test(q))
    return { slot: 'history', topic: 'history' };
  if (/\b(quand|horaire|heure|creneau)\b/.test(q)) return { slot: 'schedule', topic: 'schedule' };
  if (/\b(historique|remplac\w*|doublon|precedent\w*|deja|dernier passage|retour)\b/.test(qSafe))
    return { slot: 'history', topic: 'history' };
  if (
    /\b(stock|pieces?|carte|magasin|livr\w*|paris|lyon|disponib\w*|commander)\b/.test(qSafe) ||
    (job.expectedPart && /\b(elle est ou|ou est elle|ou la trouver)\b/.test(qSafe))
  )
    return { slot: 'stock', topic: 'stock' };
  if (/\b(plaque|charge|fluide|gaz|kilos?|kilogrammes?|kg|etancheite|controle\w*)\b/.test(qSafe)) {
    if (/\b(etancheite|controle\w*)\b/.test(qSafe) && job.asset.chargeGrams !== null)
      return { slot: 'inspection', topic: 'plate' };
    return { slot: 'plate', topic: 'plate' };
  }
  if (/\b(planning|arrivee|rendez vous|passage)\b/.test(q))
    return { slot: 'schedule', topic: 'schedule' };
  if (/\b(modele|machine|equipement|marque|appareil|reference)\b/.test(q))
    return { slot: 'machine', topic: 'unit' };
  if (/\b(commencer|faire|commence|premier|depart|priorite|repartir|prochaine etape)\b/.test(q))
    return { slot: 'next', topic: 'next' };
  if (
    /\b(plus|precision\w*|precis\w*|indication\w*|detail\w*|developpe|explique|pourquoi|ensuite|comment|continue|et apres)\b/.test(
      q,
    )
  ) {
    if (topic === 'next') {
      const next: Topic = hasPrior ? 'history' : job.expectedPart ? 'stock' : 'plate';
      return { slot: next, topic: next };
    }
    return { slot: `detail:${topic}` };
  }
  if (/^(attends?|stop|pause|pardon|arrete)$/.test(q)) return { slot: 'fixed:pause' };
  return { slot: 'fixed:unknown' };
}

function matchEn(
  q: string,
  job: Job,
  hasPrior: boolean,
  topic: Topic,
): { slot: SlotKey | 'repeat'; topic?: Topic } {
  // An inspection record is not a request for help handling an active leak.
  if (
    /\b(danger\w*|unsafe|safe|safety|hazard\w*|emergency|smoke|fire|burning|sparks?|electric\w*|wiring|live wire|voltage|shock|bypass|short circuit|dismantle|disassemble|take apart|open|disconnect|connect|recharge|refill|pressure|valves?|leaking|leaks|leak(?! (?:test|check|inspection|report|record)))\b/.test(
      q,
    )
  )
    return { slot: 'fixed:caution' };
  if (
    /\b(cancel\w*|approve\w*|approval|authori[sz]e|confirm the order|send|invoice\w*|bill|billing|reserve|book|order (?:the|a|this|it)|purchase|buy|price\w*|pricing|quote\w*|cost\w*|fee\w*|rate|pay|charge (?:the |a )?customer|how much (?:is it|do we charge|should i charge|does it))\b/.test(
      q,
    )
  )
    return { slot: 'fixed:approval' };
  if (
    /\b(repeat|say (?:that|it) again|come again|didn t (?:hear|catch|understand)|missed that|more slowly|slower|slow down)\b/.test(
      q,
    )
  )
    return { slot: 'repeat' };
  if (/\b(warrant\w*|guarantee\w*|manufacturer claim)\b/.test(q)) return { slot: 'fixed:warranty' };
  if (/\b(contracts?|cover\w*|plan|subscription|included)\b/.test(q))
    return { slot: 'contract', topic: 'contract' };
  if (
    /\b(date|when|day|time)\b/.test(q) &&
    /\b(replaced|replacement|installed|repaired|changed|fitted|last visit|previous visit)\b/.test(q)
  )
    return { slot: 'history', topic: 'history' };
  if (
    /\b(leak (?:test|check|inspection|report|record)\w*|inspection\w*|leakage test)\b/.test(q) &&
    job.asset.chargeGrams !== null
  )
    return { slot: 'inspection', topic: 'plate' };
  if (
    /\b(plate|nameplate|charge|fluid|refrigerant|gas|weight|kilos?|kilograms?|kg|leak (?:test|check|inspection)\w*|inspection\w*)\b/.test(
      q,
    )
  )
    return { slot: 'plate', topic: 'plate' };
  if (
    /\b(when|time|slot|timing|hours?|schedule\w*|planning|arriv\w*|appointment|eta|e t a|due|booking)\b/.test(
      q,
    )
  )
    return { slot: 'schedule', topic: 'schedule' };
  if (
    /\b(history|replaced|changed|installed|fixed|repaired|duplicate|previous|prior|already|last visit|return|revisit|go back|went back)\b/.test(
      q,
    )
  )
    return { slot: 'history', topic: 'history' };
  if (
    /\b(stock|parts?|board|card|warehouse|store\w*|deliver\w*|paris|lyon|availab\w*|spare\w*|component)\b/.test(
      q,
    ) ||
    (job.expectedPart && /\b(where (?:is it|s it|can i find it))\b/.test(q))
  )
    return { slot: 'stock', topic: 'stock' };
  if (/\b(model|machine|equipment|brand|unit|appliance|make|manufacturer)\b/.test(q))
    return { slot: 'machine', topic: 'unit' };
  if (
    /\b(start\w*|begin|first|next|priority|before leaving|what should i do|what do i do)\b/.test(q)
  )
    return { slot: 'next', topic: 'next' };
  if (/\b(more|details?|elaborate|clarify|explain|why|how|continue|go on|tell me more)\b/.test(q)) {
    if (topic === 'next') {
      const next: Topic = hasPrior ? 'history' : job.expectedPart ? 'stock' : 'plate';
      return { slot: next, topic: next };
    }
    return { slot: `detail:${topic}` };
  }
  if (
    /^(?:please )?(?:wait|stop|pause|hold on|hang on|one moment|one second|listen)(?: please)?$/.test(
      q,
    )
  )
    return { slot: 'fixed:pause' };
  return { slot: 'fixed:unknown' };
}

export function createGuide(job: Job, part?: Part, initialLocale: CallLocale = 'en') {
  const packs: Record<CallLocale, ReturnType<typeof buildPack>> = {
    en: buildPack(job, part, 'en'),
    fr: buildPack(job, part, 'fr'),
  };
  let currentLocale: CallLocale = initialLocale;
  let topic: Topic = 'next';
  let lastSlot: SlotKey = 'greeting';

  function reply(question: string): CallReply {
    const q = normalize(question);
    const detected = detectCallLocale(question, currentLocale);
    const hasPrior = packs[detected].facts.prior;
    const match =
      detected === 'fr' ? matchFr(q, job, hasPrior, topic) : matchEn(q, job, hasPrior, topic);
    currentLocale = detected;
    if (match.slot === 'repeat') {
      return { text: packs[currentLocale].resolve(lastSlot), locale: currentLocale };
    }
    if (match.topic) topic = match.topic;
    lastSlot = match.slot;
    return { text: packs[currentLocale].resolve(match.slot), locale: currentLocale };
  }

  return {
    greeting: packs[initialLocale].greeting,
    answer: (question: string) => reply(question).text,
    reply,
    locale: () => currentLocale,
    setLocale: (next: CallLocale) => {
      currentLocale = next;
    },
    // Enumerate the same answers used at runtime for the offline voice renderer.
    lines: (locale: CallLocale = 'en') => packs[locale].lines(),
  };
}
