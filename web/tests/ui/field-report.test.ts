import { describe, expect, it } from 'vitest';
import { emptyFacts, type Facts } from '@/contracts/events';
import type { Usage } from '@/contracts/http';
import { readingNotice, suggestedReading } from '@/features/field/report';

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
      'Remote reading unavailable. Complete the work order manually.',
    );
  });

  it('does not treat an excerpt alone as a recognized fact', () => {
    const facts = { ...emptyFacts(), evidence: [{ field: 'intent', excerpt: 'to review' }] };
    expect(readingNotice({ facts, usage })).toBe(
      'No information recognized. Complete the work order manually.',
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

describe('On-device duration fallback', () => {
  it.each([
    ['I worked one hour and one minute on site', 61],
    ['Duration: 1 h 16', 76],
    ['Duration: 1h01', 61],
    ['Duration 1h15', 75],
    ['Visit of 75 minutes', 75],
    ['75 min on site', 75],
    ['Work duration: 0h34', 34],
    ['61 minutes on site', 61],
    ['Time spent on site: 65 min', 65],
    ['Visit duration: 1 hour and 2 minutes', 62],
    ['Worked 1 hour 15', 75],
    ['Spent 45 mins', 45],
    ['Work time: 1\u202fh\u00a005', 65],
    ['Duration: 24 hours', 1440],
  ] as const)('suggests only minutes and quotes the exact clause: %s', (excerpt, minutes) => {
    const text = `Board replaced. ${excerpt}. Leak test done, visit completed.`;
    const proposal = suggestedReading(text, { facts: emptyFacts(), usage: null });
    expect(proposal).toEqual({
      notice: 'Remote reading unavailable. Duration detected on this device: please confirm.',
      facts: { ...emptyFacts(), minutes, evidence: [{ field: 'minutes', excerpt }] },
    });
    expect(suggestedReading(text)).toEqual(proposal);
    expect(suggestedReading(text, { facts: emptyFacts(), usage })?.notice).toBe(
      'No facts confirmed remotely. Duration detected on this device: please confirm.',
    );
  });

  it.each([
    [
      'Visit completed. I worked one hour and one minute on site. I did not replace the board and did not run a leak test.',
      'I worked one hour and one minute on site',
      61,
    ],
    ['No part replaced; Duration: 1 h 16, no leak test.', 'Duration: 1 h 16', 76],
  ] as const)(
    'keeps independent work time and makes no other claim: %s',
    (text, excerpt, minutes) => {
      expect(suggestedReading(text)?.facts).toEqual({
        ...emptyFacts(),
        minutes,
        evidence: [{ field: 'minutes', excerpt }],
      });
    },
  );

  it('never supplements a productive remote reading or forces a manual entry', () => {
    const facts = { ...emptyFacts(), completed: false };
    expect(suggestedReading('Duration: 1 h 16', { facts, usage })).toEqual({ facts, notice: null });
    expect(suggestedReading('Check the board')).toBeNull();
  });

  it.each([
    'Appointment at 3:30.',
    'Visit at 3:30.',
    '15:30 on site',
    '15h30 on site',
    'Visit of 15 h 30.',
    'Visit of 15 h 30 on site',
    '15 hours 30 on site.',
    'Visit from 9h to 10h.',
    'Duration: 30-45 min.',
    'Visit of 75 minutes tomorrow.',
    'Planned visit. Duration: 45 minutes.',
    'Travel: 1h16.',
    'Duration: 1 h 16, travel included.',
    'Visit of 75 minutes, including 15 minutes driving.',
    '1 hour and one minute.',
    'I did not work one hour and one minute on site.',
    'Duration: 75 minutes. That is not the time on site.',
    'Duration: 75 minutes. I did not replace the board and I am not sure of the time.',
    'Duration: 75 minutes. No leak test done. Duration: 40 minutes.',
    'No part replaced. Duration: 75 minutes, travel included.',
    'Duration: about 1 h 16.',
    'Duration: around 45 min.',
    'Visit of 75 minutes, roughly.',
    'Work duration: 1 h 16, I think.',
    'Duration: 10 minutes, to verify.',
    'Duration: 1,5 h.',
    'I worked 1.5 h on site.',
    'Duration: 1.5 hours.',
    'Duration: 1 h 75.',
    'Duration: 25 hours.',
    'Duration: 0 min.',
    'Duration: 75 minutes ? ',
    'Duration: 1 h 16. 10 minute leak test.',
    'I worked 16 minutes or 21 minutes on site.',
    'Duration: 1 hour and a half.',
    'Duration: 1 h + 5 min.',
  ])('leaves manual entry untouched for an unsafe note: %s', (text) => {
    expect(suggestedReading(text)).toBeNull();
    const fallback = suggestedReading(text, { facts: emptyFacts(), usage });
    expect(fallback?.facts).toEqual(emptyFacts());
    expect(fallback?.notice).toContain('manually');
  });
});
