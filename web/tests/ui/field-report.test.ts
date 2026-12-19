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

describe('On-device duration fallback', () => {
  it.each([
    ['J’ai travaillé une heure et une minute sur place', 61],
    ['Durée : 1 h 16', 76],
    ['Intervention de 75 minutes', 75],
    ['Durée d’intervention : 0h34', 34],
    ['61 min sur place', 61],
    ['Temps passé sur place : 65 min', 65],
    ['Durée de l’intervention : 1 heure et 2 minutes', 62],
    ['Temps de travail : 1\u202fh\u00a005', 65],
    ['Durée : 24 heures', 1440],
  ] as const)('suggests only minutes and quotes the exact clause: %s', (excerpt, minutes) => {
    const text = `Carte remplacée. ${excerpt}. Contrôle effectué, intervention terminée.`;
    const proposal = suggestedReading(text, { facts: emptyFacts(), usage: null });
    expect(proposal).toEqual({
      notice: 'Relecture distante indisponible. Durée repérée sur cet appareil : à confirmer.',
      facts: { ...emptyFacts(), minutes, evidence: [{ field: 'minutes', excerpt }] },
    });
    expect(suggestedReading(text)).toEqual(proposal);
    expect(suggestedReading(text, { facts: emptyFacts(), usage })?.notice).toBe(
      'Aucun fait confirmé à distance. Durée repérée sur cet appareil : à confirmer.',
    );
  });

  it.each([
    [
      'Intervention terminée. J’ai travaillé une heure et une minute sur place. Je n’ai pas remplacé la carte et je n’ai pas effectué de contrôle d’étanchéité.',
      'J’ai travaillé une heure et une minute sur place',
      61,
    ],
    [
      'Aucune pièce remplacée ; Durée : 1 h 16, pas de contrôle d’étanchéité.',
      'Durée : 1 h 16',
      76,
    ],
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
    expect(suggestedReading('Durée : 1 h 16', { facts, usage })).toEqual({ facts, notice: null });
    expect(suggestedReading('Vérifier la carte')).toBeNull();
  });

  it.each([
    'Rendez-vous à 15 h 30.',
    'Intervention de 15 h 30.',
    '15h30 sur place',
    'Intervention de 15 h 30 sur site',
    '15 heures 30 sur place.',
    'Intervention de 9h à 10h.',
    'Intervention de 75 minutes demain.',
    'Intervention prévue. Durée : 45 minutes.',
    'Trajet : 1h16.',
    'Durée : 1 h 16, déplacement compris.',
    'Intervention de 75 minutes, dont 15 minutes de route.',
    '1 heure et une minute.',
    'Je n’ai pas travaillé une heure et une minute sur place.',
    'Durée : 75 minutes. Ce n’est pas le temps sur place.',
    'Durée : 75 minutes. Je n’ai pas remplacé la carte et je ne suis pas sûr du temps.',
    'Durée : 75 minutes. Aucun contrôle effectué. Durée : 40 minutes.',
    'Aucune pièce remplacée. Durée : 75 minutes, trajet compris.',
    'Durée : environ 1 h 16.',
    'Intervention de 75 minutes, à peu près.',
    'Durée de travail : 1 h 16, je crois.',
    'Durée : 10 minutes, à vérifier.',
    'Durée : 1,5 h.',
    'J’ai travaillé 1.5 h sur place.',
    'Durée : 1 h 75.',
    'Durée : 25 heures.',
    'Durée : 0 min.',
    'Durée : 75 minutes ? ',
    'Durée : 1 h 16. Contrôle de 10 minutes.',
    'J’ai travaillé 16 minutes ou 21 minutes sur place.',
    'Durée : 1 heure et demie.',
    'Durée : 1 h + 5 min.',
  ])('leaves manual entry untouched for an unsafe note: %s', (text) => {
    expect(suggestedReading(text)).toBeNull();
    const fallback = suggestedReading(text, { facts: emptyFacts(), usage });
    expect(fallback?.facts).toEqual(emptyFacts());
    expect(fallback?.notice).toContain('à la main');
  });
});
