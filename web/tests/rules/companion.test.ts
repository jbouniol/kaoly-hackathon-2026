import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { jobSchema, catalogSchema } from '@/contracts/snapshot';
import { briefing, createGuide, companionQuestions } from '@/rules/companion';
const read = (name: string) => JSON.parse(readFileSync(`generated/v1/${name}.json`, 'utf-8'));
const jobs = jobSchema.array().parse(read('jobs'));
const { parts } = catalogSchema.parse(read('catalog'));
const dylan = jobs.find((j) => j.id === 'PLAN-2026-0001')!;
const board = parts[dylan.expectedPart!];
const yasmine = jobs.find((j) => j.id === 'PLAN-2026-0157')!;

describe('In-call job guide', () => {
  it('uses the current question after an interruption, not the previous topic', () => {
    const guide = createGuide(dylan, board);
    expect(guide.greeting).toContain('Kalda');
    expect(guide.answer('Pourquoi ?')).toContain('23/11/2026');
    const stock = guide.answer('Attends, elle est où la carte ?');
    expect(stock).toContain('À Lyon, il n’y en a plus');
    expect(stock).toContain('3 à Paris');
    const detail = guide.answer('Tu peux me donner plus d’indications ?');
    expect(detail).toContain('livraison');
    expect(guide.answer('Répète')).toBe(detail);
    expect(guide.answer('Et la prise en charge ?')).toContain('Confort a pris fin le 28/02/2025');
    expect(guide.answer('Tu peux préciser ?')).toContain('couverture');
    expect(guide.answer('Que dit la plaque ?')).toContain('charge manque');
    expect(guide.answer('Explique')).toContain('kilogrammes');
    expect(guide.answer('Retour prévu à quelle heure ?')).toContain('15:30');
  });
  it('never mistakes an offer for an inspection or approves an operation', () => {
    const guide = createGuide(yasmine);
    expect(guide.answer('Quelle charge est indiquée ?')).toContain('9,53');
    expect(guide.answer('Un contrôle est prévu ?')).toContain('Aucun contrôle enregistré');
    expect(guide.answer('Annule la visite')).toContain('pas valider');
    expect(guide.answer('Comment ouvrir le boîtier électrique ?')).toContain('référent technique');
    expect(guide.answer('Donne un code secret')).toContain('pas cette information');
  });
  it('isolates the context and validates suggested questions across the full schedule', () => {
    for (const job of jobs) {
      const part = job.expectedPart ? parts[job.expectedPart] : undefined;
      const context = JSON.stringify(briefing(job, part));
      for (const value of [
        job.techName,
        job.clientName,
        job.id,
        job.techId,
        job.asset.id,
        job.clientRef,
      ])
        expect(context).not.toContain(value);
      const guide = createGuide(job, part);
      const questions = companionQuestions(job);
      expect(questions).toHaveLength(3);
      for (const q of questions)
        expect(guide.answer(q)).not.toMatch(/pas cette information|undefined|NaN/);
    }
    expect(briefing(yasmine, board).stock).not.toContain(board.label);
  });
});
