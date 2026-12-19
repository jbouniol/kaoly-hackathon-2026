import { emptyFacts, type Facts } from '@/contracts/events';

const words = [
  'zero',
  'une',
  'deux',
  'trois',
  'quatre',
  'cinq',
  'six',
  'sept',
  'huit',
  'neuf',
  'dix',
  'onze',
  'douze',
];
function quantity(value: string) {
  return /^\d+$/.test(value) ? Number(value) : words.indexOf(value);
}

function minutesIn(value: string): number | null {
  const minutes = /^([a-z]+|\d{1,4})\s*(?:minutes?|min|mn)$/.exec(value);
  if (minutes) return quantity(minutes[1]);
  const hours =
    /^([a-z]+|\d{1,2})\s*(?:heures?|h)(?:\s*(?:et )?([a-z]+|\d{1,2})\s*(?:minutes?|min|mn)|\s*(\d{2}))?$/.exec(
      value,
    );
  if (!hours) return null;
  const extra = quantity(hours[2] ?? hours[3] ?? '0');
  if (extra < 0 || extra >= 60) return null;
  return 60 * quantity(hours[1]) + extra;
}

// Only a whole work-duration clause is admissible, never just a time-shaped substring.
const workPrefix =
  /^(?:j'ai travaille|nous avons travaille|duree(?: d'intervention| de l'intervention| du depannage| de travail)?|temps (?:de travail|d'intervention|(?:passe )?sur (?:place|site))|(?:intervention|depannage) (?:de|a dure))(?: sur (?:place|site))?(?:\s*:\s*|\s+)/;
const onSite = / sur (?:place|site)$/;
const timeUnit = /(?:^|[^a-z])(?:h|heures?|minutes?|min|mn|secondes?|jours?)(?![a-z])/;
const uncertain =
  /[?~≈]|\b(?:environ|vers|presque|approximati(?:f|ve|vement)|a peu pres|a confirmer|a verifier|incertain(?:e)?|peut etre|peut-etre|je crois|je pense|de memoire|estimee?|prevue?|probablement|entre|ou|plus|moins|maximum|minimum|sauf|demain|rdv|rendez[- ]vous|trajets?|route|deplacements?|transport|aller|retour|attente)\b/;

const negation = /\b(?:pas|non|jamais|aucune?|ni)\b/;
// Only unambiguously unrelated, complete denials may stand next to a duration.
const partDenial =
  /^(?:je n'ai pas (?:remplace|change|pose) (?:la|de) (?:carte|piece)|(?:aucune|pas de) (?:carte|piece)(?: (?:remplacee|changee|posee))?)$/;
const testDenial =
  /^(?:je n'ai pas (?:fait|effectue|realise) (?:de|le)|aucun|pas de) controle(?: d'etancheite)?(?: (?:fait|effectue|realise))?$/;

function normalize(text: string) {
  return text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replaceAll('’', "'")
    .replace(/\s+/g, ' ')
    .trim();
}

export function localDuration(text: string): Facts | null {
  const note = normalize(text);
  if (uncertain.test(note) || /\d\s*:\s*\d|\d\s*[,.]\s*\d+\s*(?:h|min|mn)/.test(note)) return null;
  const clauses = text
    .split(/[;!\n]|[,.](?!\d)/)
    .map((excerpt) => ({ excerpt, clause: normalize(excerpt) }));
  for (const { clause } of clauses) {
    if (!negation.test(clause)) continue;
    if (!clause.split(' et ').every((part) => partDenial.test(part) || testDenial.test(part)))
      return null;
  }
  const timed = clauses.filter(({ clause }) => timeUnit.test(clause));
  if (timed.length !== 1) return null;
  const { clause } = timed[0];
  const excerpt = timed[0].excerpt.trim();
  if (excerpt.length > 320) return null;
  if (!workPrefix.test(clause) && !onSite.test(clause)) return null;
  const duration = clause.replace(workPrefix, '').replace(onSite, '');
  // A location does not distinguish a clock reading from elapsed time.
  if (/^\d+\s*h/.test(duration) && !/\b(?:travaille|duree|temps|a dure)\b/.test(clause))
    return null;
  const minutes = minutesIn(duration);
  if (minutes === null || minutes < 1 || minutes > 1440) return null;
  return { ...emptyFacts(), minutes, evidence: [{ field: 'minutes', excerpt }] };
}
