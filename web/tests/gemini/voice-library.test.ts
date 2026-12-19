import { readFileSync, statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { voiceClip, spokenText } from '@/client/voice-library';
import { jobSchema, catalogSchema } from '@/contracts/snapshot';
import { createGuide } from '@/rules/companion';
import library from '../../generated/voice-fr.json';

const read = (name: string) => JSON.parse(readFileSync(`generated/v1/${name}.json`, 'utf8'));
const jobs = jobSchema.array().parse(read('jobs'));
const { parts } = catalogSchema.parse(read('catalog'));

describe('French voice library', () => {
  it('preserves actual quantities while verbalizing dates, time and technical units', () => {
    expect(spokenText('01/12/2026, de 08:00 à 15:30')).toBe(
      'premier décembre 2026, de 8 heures à 15 heures 30',
    );
    expect(spokenText('9,53 kilos de R404A')).toBe('9 kilos et 530 grammes de R 404 A');
    expect(spokenText('0,05 kilo de R134a')).toBe('50 grammes de R 134 A');
    expect(spokenText('1,005 kilo')).toBe('1 kilo et 5 grammes');
    expect(spokenText('Machine à glaçons. Modèle : KAL-MÀ767.')).toBe(
      'Machine à glaçons. Je te laisse la référence à l’écran.',
    );
  });
  it('does not turn a private note, bogus property or a stale number into a recorded fact', () => {
    for (const text of [
      '__proto__',
      'toString',
      'Ceci est une note libre',
      'À Lyon, il en reste 978.',
    ])
      expect(voiceClip(text)).toBeNull();
  });
  it('covers the actual guide on every scheduled job and checks the MP3 paths', () => {
    const expected = new Set<string>();
    for (const job of jobs) {
      const guide = createGuide(job, job.expectedPart ? parts[job.expectedPart] : undefined);
      for (const line of guide.lines()) expected.add(spokenText(line));
      for (const question of [
        'Où est la pièce ?',
        'Tu peux préciser ?',
        'Quand ?',
        'Quel contrat ?',
        'La charge ?',
        'Répète',
      ]) {
        expect(voiceClip(guide.answer(question))).not.toBeNull();
      }
    }
    expect(Object.keys(library).sort()).toEqual([...expected].sort());
    for (const line of expected) {
      const url = voiceClip(line);
      expect(url).toMatch(/^\/audio\/guide\/[a-f0-9]{20}\.mp3$/);
      expect(statSync(`public${url}`).size).toBeGreaterThan(2200);
    }
  });
});
