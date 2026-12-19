import { describe, expect, it } from 'vitest';
import { emptyFacts, type Facts } from '@/contracts/events';
import type { Usage } from '@/contracts/http';
import { readingNotice } from '@/features/field/report';

const usage: Usage = {
  id: 'reading',
  provider: 'test',
  model: 'test',
  inputTokens: null,
  outputTokens: null,
  seconds: null,
  costUsd: null,
  origin: 'server',
};

describe('Field report reading', () => {
  it('explains a silent fallback and directs the technician to manual entry', () => {
    expect(readingNotice({ facts: emptyFacts(), usage: null })).toBe(
      'Lecture indisponible. Complétez le bon à la main.',
    );
  });

  it('does not treat an excerpt alone as a recognized fact', () => {
    const facts = { ...emptyFacts(), evidence: [{ field: 'intent', excerpt: 'à revoir' }] };
    expect(readingNotice({ facts, usage })).toBe(
      'Aucune information reconnue. Complétez le bon à la main.',
    );
  });

  it.each<Partial<Facts>>([
    { intent: 'check' },
    { minutes: 61 },
    { chargeGrams: 0 },
    { completed: false },
    { leakTestDone: false },
    { parts: [{ ref: 'REGUL-KAL-100', quantity: 1, state: 'needed' }] },
  ])('accepts a partial reading without a warning: %j', (fields) => {
    expect(readingNotice({ facts: { ...emptyFacts(), ...fields }, usage })).toBeNull();
  });
});
