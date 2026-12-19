import { emptyFacts, type Facts } from '@/contracts/events';

const words = [
  'zero',
  'one',
  'two',
  'three',
  'four',
  'five',
  'six',
  'seven',
  'eight',
  'nine',
  'ten',
  'eleven',
  'twelve',
];
function quantity(value: string) {
  return /^\d+$/.test(value) ? Number(value) : words.indexOf(value);
}

function minutesIn(value: string): number | null {
  const minutes = /^([a-z]+|\d{1,4})\s*(?:minutes?|mins?|mn)$/.exec(value);
  if (minutes) return quantity(minutes[1]);
  const hours =
    /^([a-z]+|\d{1,2})\s*(?:hours?|hrs?|h)(?:\s*(?:and\s+)?([a-z]+|\d{1,2})\s*(?:minutes?|mins?|mn)|\s*(\d{2}))?$/.exec(
      value,
    );
  if (!hours) return null;
  const whole = quantity(hours[1]);
  const extra = quantity(hours[2] ?? hours[3] ?? '0');
  if (whole < 0 || extra < 0 || extra >= 60) return null;
  return 60 * whole + extra;
}

// Only a whole work-duration clause is admissible, never just a time-shaped substring.
const workPrefix =
  /^(?:(?:(?:i|we) )?(?:worked|spent)|(?:(?:work|visit|job|repair|service|site) )?duration|(?:(?:work|working|visit|job|repair|service) )?time(?: spent)?|(?:time )?spent on (?:site|location)|(?:the )?(?:visit|job|repair|service|work) (?:took|lasted)|(?:visit|job|repair|service) (?:of|for))(?: (?:on (?:site|location)|for))?(?:\s*:\s*|\s+)/;
const onSite = / on (?:site|location)$/;
const timeUnit = /(?:^|[^a-z])(?:h|hrs?|hours?|minutes?|mins?|mn|seconds?|secs?|days?)(?![a-z])/;
const uncertain =
  /[?~≈]|\b(?:about|around|roughly|approx(?:imate(?:ly)?)?|nearly|almost|close to|or so|to confirm|to verify|to check|tbc|tbd|uncertain|unsure|maybe|perhaps|possibly|i think|i believe|i guess|from memory|estimated?|planned|scheduled|expected|probably|likely|between|or|more|less|over|under|at least|at most|plus|minus|maximum|minimum|except|tomorrow|appointment|appt|travel(?:l?ing)?|drive|driving|road|commute|transit|transport|round trip|outbound|return trip|wait(?:ing)?|delay)\b|\bat\s+\d|\d\s*(?:am|pm)\b|\b[ap]\.m\./;

const negation =
  /\b(?:not|no|never|neither|nor|none|nothing|didn't|don't|haven't|wasn't|weren't|isn't|aren't|can't|couldn't|won't|wouldn't|without)\b/;
// Only unambiguously unrelated, complete denials may stand next to a duration.
const partDenial =
  /^(?:(?:(?:i|we) )?(?:did not|didn't|have not|haven't) (?:replace|change|install|fit|swap) (?:the|a|any) (?:control )?(?:board|part)s?|(?:no|without(?: any)?) (?:control )?(?:board|part)s?(?: (?:was |were )?(?:replaced|changed|installed|fitted|swapped))?)$/;
const testDenial =
  /^(?:(?:(?:i|we) )?(?:did not|didn't|have not|haven't) (?:run|do|perform|carry out|complete) (?:the|a|any)|no|without(?: any)?) (?:leak|tightness) tests?(?: (?:was |were )?(?:run|done|performed|carried out|completed))?$/;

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
  if (
    uncertain.test(note) ||
    /\d\s*:\s*\d|\d\s*[,.]\s*\d+\s*(?:hours?|hrs?|h|minutes?|mins?|mn)/.test(note)
  )
    return null;
  const clauses = text
    .split(/[;!\n]|[,.](?!\d)/)
    .map((excerpt) => ({ excerpt, clause: normalize(excerpt) }));
  for (const { clause } of clauses) {
    if (!negation.test(clause)) continue;
    if (
      !clause
        .replace(/^and\s+/, '')
        .split(' and ')
        .every((part) => partDenial.test(part) || testDenial.test(part))
    )
      return null;
  }
  const timed = clauses.filter(({ clause }) => timeUnit.test(clause));
  if (timed.length !== 1) return null;
  const { clause } = timed[0];
  const excerpt = timed[0].excerpt.trim();
  if (excerpt.length > 320) return null;
  if (!workPrefix.test(clause) && !onSite.test(clause)) return null;
  const duration = clause.replace(workPrefix, '').replace(onSite, '');
  // A location or bare visit label does not distinguish a clock reading from elapsed time.
  if (/^\d+\s*h/.test(duration) && !/\b(?:worked|spent|duration|time|took|lasted)\b/.test(clause))
    return null;
  const minutes = minutesIn(duration);
  if (minutes === null || minutes < 1 || minutes > 1440) return null;
  return { ...emptyFacts(), minutes, evidence: [{ field: 'minutes', excerpt }] };
}
