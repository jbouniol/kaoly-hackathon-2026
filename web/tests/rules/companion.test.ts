import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { jobSchema, catalogSchema } from '@/contracts/snapshot';
import { briefing, createGuide, companionQuestions } from '@/rules/companion';
import { findPriorReturn } from '@/rules/dispatch';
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
    expect(guide.answer('Why?')).toContain('23/11/2026');
    const stock = guide.answer('Wait, where is the board?');
    expect(stock).toContain('Lyon was out of stock');
    expect(stock).toContain('Paris had 3');
    const detail = guide.answer('Can you give me more details?');
    expect(detail).toContain('delivery');
    expect(guide.answer('Repeat')).toBe(detail);
    expect(guide.answer('What about coverage?')).toContain('Comfort contract ended on 28/02/2025');
    expect(guide.answer('Can you clarify?')).toContain('coverage');
    expect(guide.answer('What does the rating plate say?')).toContain('charge is missing');
    expect(guide.answer('Explain')).toContain('kilograms');
    expect(guide.answer('What time is the return visit scheduled?')).toContain('15:30');
  });
  it('never mistakes an offer for an inspection or approves an operation', () => {
    const guide = createGuide(yasmine);
    expect(guide.answer('What charge is listed?')).toContain('9.53');
    expect(guide.answer('Is a leak test scheduled?')).toContain('No test is recorded');
    expect(guide.answer('Cancel the visit')).toContain('cannot approve');
    expect(guide.answer('How do I open the electrical box?')).toContain('technical lead');
    expect(guide.answer('Give me a secret code')).toContain('do not have that information');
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
        expect(guide.answer(q)).not.toMatch(/do not have that information|undefined|NaN/);
    }
    expect(briefing(yasmine, board).stock).not.toContain(board.label);
  });
  it('switches automatically between English and French while keeping the active topic', () => {
    const guide = createGuide(dylan, board);
    const en = guide.reply('Where is the board?');
    expect(en.locale).toBe('en');
    expect(en.text).toContain('Paris had 3');
    const frDetail = guide.reply('Plus de détails');
    expect(frDetail.locale).toBe('fr');
    expect(frDetail.text).toContain('livraison');
    const frContract = guide.reply('Quel contrat couvre la machine ?');
    expect(frContract.locale).toBe('fr');
    expect(frContract.text).toContain('28/02/2025');
    const enRepeat = guide.reply('Repeat please');
    expect(enRepeat.locale).toBe('en');
    expect(enRepeat.text).toContain('Comfort contract ended on 28/02/2025');
    const tie = guide.reply('stock');
    expect(tie.locale).toBe('en');
    expect(companionQuestions(dylan, 'fr')[0]).toBe('Pourquoi vérifier le retour ?');
    expect(companionQuestions(dylan, 'en')[0]).toBe('Why check the return?');
  });
  it('allows French leak test questions without blocking and aligns history when no prior return exists', () => {
    const guide = createGuide(yasmine, undefined, 'fr');
    expect(guide.answer('Est-ce que le contrôle de fuite est prévu ?')).toContain('contrôle');
    expect(guide.answer('Faut-il faire un test de fuite ?')).toContain('contrôle');
    expect(guide.answer("Quel est le contrôle d'étanchéité ?")).toContain('contrôle');
    expect(guide.answer('Il y a une fuite active sur la machine')).toContain('sécurité');
    expect(guide.answer("Quel est l'historique ?")).toContain('pas de remplacement confirmé');
    expect(findPriorReturn(dylan)).toBeDefined();
    expect(findPriorReturn(yasmine)).toBeUndefined();
  });
});
