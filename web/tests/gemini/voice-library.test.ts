import { readFileSync, readdirSync, statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { voiceClip, spokenText } from '@/client/voice-library';
import type { CallLocale } from '@/contracts/call';
import { jobSchema, catalogSchema } from '@/contracts/snapshot';
import { createGuide } from '@/rules/companion';
import libraryEn from '../../generated/voice-en.json';
import libraryFr from '../../generated/voice-fr.json';

const read = (name: string) => JSON.parse(readFileSync(`generated/v1/${name}.json`, 'utf8'));
const jobs = jobSchema.array().parse(read('jobs'));
const { parts } = catalogSchema.parse(read('catalog'));
const libraries: Record<CallLocale, Record<string, string>> = { en: libraryEn, fr: libraryFr };

describe('Bilingual voice library', () => {
  it('reads English day-first dates and 24-hour time slots naturally', () => {
    expect(spokenText('04/12/2026, from 08:00 to 10:30', 'en')).toBe(
      '4 December 2026, from 8 AM to 10 30 AM',
    );
    expect(spokenText('00:00 / 12:00 / 14:00 / 23:45', 'en')).toBe(
      '12 AM or 12 PM or 2 PM or 11 45 PM',
    );
    expect(spokenText('31/02/2026, 24:60', 'en')).toBe('31/02/2026, 24:60');
    expect(spokenText('Ice maker. Model: KAL-M.767.', 'en')).toBe(
      'Ice maker. I left the reference on screen.',
    );
  });

  it('reads French dates and times cleanly for existing French clips', () => {
    expect(spokenText('Le 01/12/2026, entre 08:00 et 10:30', 'fr')).toBe(
      'Le premier décembre 2026, entre 8 heures et 10 heures 30',
    );
    expect(spokenText('Machine à glaçons. Modèle : KAL-M767.', 'fr')).toBe(
      'Machine à glaçons. Je te laisse la référence à l’écran.',
    );
    expect(spokenText('9,53 kilos de R404A', 'fr')).toBe('9 kilos et 530 grammes de R 404 A');
  });

  it.each([
    ['9.53 kilos of R404A', '9 kilos and 530 grams of R 404 A'],
    ['0.05 kilo of R134a', '50 grams of R 134 A'],
    ['1.005 kilos of R290', '1 kilo and 5 grams of R 290'],
    ['1.001 kilos', '1 kilo and 1 gram'],
    ['0.001 kilo', '1 gram'],
    ['0.000 kilos', '0 kilos'],
    ['1.0 kilo', '1 kilo'],
    ['1 kilo', '1 kilo'],
  ])('preserves quantities when reading %s', (written, spoken) => {
    expect(spokenText(written, 'en')).toBe(spoken);
    expect(spokenText(spoken, 'en')).toBe(spoken);
  });

  it('does not turn a private note, bogus property or stale number into a recorded fact', () => {
    for (const locale of ['en', 'fr'] as const) {
      for (const text of ['__proto__', 'toString', 'This is a private note', 'Lyon has 978 left.'])
        expect(voiceClip(text, locale)).toBeNull();
    }
  });

  it('covers the actual guide on every scheduled job in both EN and FR', () => {
    const allReferenced = new Set<string>();
    const samples: Record<CallLocale, string[]> = {
      en: [
        'Where is the part?',
        'Can you explain?',
        'When is the visit?',
        'Which contract?',
        'What is the charge?',
        'Repeat that.',
      ],
      fr: [
        'Où est la pièce ?',
        'Tu peux expliquer ?',
        'Quand est le passage ?',
        'Quel contrat ?',
        'Quelle est la charge ?',
        'Répète.',
      ],
    };
    for (const locale of ['en', 'fr'] as const) {
      const expected = new Set<string>();
      for (const job of jobs) {
        const guide = createGuide(
          job,
          job.expectedPart ? parts[job.expectedPart] : undefined,
          locale,
        );
        for (const line of guide.lines(locale)) expected.add(spokenText(line, locale));
        for (const question of samples[locale]) {
          const reply = guide.reply(question);
          expect(reply.locale).toBe(locale);
          expect(voiceClip(reply.text, locale)).not.toBeNull();
        }
      }
      expect(Object.keys(libraries[locale]).sort()).toEqual([...expected].sort());
      for (const line of expected) {
        const url = voiceClip(line, locale);
        expect(url).toMatch(/^\/audio\/guide\/[a-f0-9]{20}\.mp3$/);
        expect(statSync(`public${url}`).size).toBeGreaterThan(2200);
      }
      for (const name of Object.values(libraries[locale])) allReferenced.add(`${name}.mp3`);
    }
    const files = readdirSync('public/audio/guide').filter((file) => file.endsWith('.mp3'));
    expect(new Set(files)).toEqual(allReferenced);
  });
});
