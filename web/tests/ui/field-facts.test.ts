import { expect, it } from 'vitest';
import { emptyFacts, factsSchema } from '@/contracts/events';
import { editDraft, makeDraft, validateDraft } from '@/features/field/facts';

const catalog = new Map([['FILTR-UNI-100', 'Filtre déshydrateur']]);

it('preserves unknown facts and explicit negative answers without defaulting a service', () => {
  const blank = makeDraft(emptyFacts());
  expect(validateDraft(blank, catalog)).toEqual(emptyFacts());
  const corrected = editDraft(blank, 'leakTestDone', false);
  expect(validateDraft(corrected, catalog)).toEqual({ ...emptyFacts(), leakTestDone: false });
});

it('invalidates only the corrected field’s excerpts and never silently restores them', () => {
  const duration = { field: 'minutes', excerpt: '61 minutes' };
  const charge = { field: 'chargeGrams', excerpt: '9.53 kg' };
  const initial = makeDraft({
    ...emptyFacts(),
    minutes: 61,
    chargeGrams: 9530,
    evidence: [duration, charge],
  });
  expect(initial.kilograms).toBe('9.53');
  const corrected = editDraft(initial, 'kilograms', '1,001');
  expect(validateDraft(corrected, catalog)).toMatchObject({
    chargeGrams: 1001,
    evidence: [duration],
  });
  expect(editDraft(corrected, 'kilograms', '9.53').evidence).toEqual([duration]);
  expect(initial.evidence).toEqual([duration, charge]);
});

it.each([
  { kilograms: '0', chargeGrams: 0 },
  { kilograms: '0,001', chargeGrams: 1 },
  { kilograms: '9.53', chargeGrams: 9530 },
  { kilograms: '1\u202f000', chargeGrams: 1000000 },
])('converts $kilograms kg to integer grams', ({ kilograms, chargeGrams }) => {
  const draft = editDraft(makeDraft(emptyFacts()), 'kilograms', kilograms);
  expect(factsSchema.parse(validateDraft(draft, catalog)).chargeGrams).toBe(chargeGrams);
});

it.each(['-1', '1,0001', '1e2', '1000,001', '2,4,6'])('rejects invalid charge %s', (value) => {
  expect(
    validateDraft(editDraft(makeDraft(emptyFacts()), 'kilograms', value), catalog),
  ).toMatchObject({ name: 'charge' });
});

it.each(['0', '1,5', '1441', '1h20'])('rejects invalid duration %s', (value) => {
  expect(
    validateDraft(editDraft(makeDraft(emptyFacts()), 'minutes', value), catalog),
  ).toMatchObject({ name: 'minutes' });
});

it('requires an identified part and a positive quantity before confirmation', () => {
  const item = { ref: 'FILTR-UNI-100', quantity: '1,5', state: 'unknown' } as const;
  const draft = editDraft(makeDraft(emptyFacts()), 'parts', [item]);
  expect(validateDraft(draft, new Map())).toMatchObject({ name: 'part-0' });
  const amended = editDraft(draft, 'parts', [{ ...item, quantity: '0' }]);
  expect(validateDraft(amended, catalog)).toMatchObject({ name: 'quantity-0' });
  expect(factsSchema.parse(validateDraft(draft, catalog)).parts).toEqual([
    { ...item, quantity: 1.5 },
  ]);
});
