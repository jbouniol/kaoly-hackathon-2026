import { readFileSync } from 'node:fs';
import type { CallLocale } from '../src/contracts/call';
import { createGuide } from '../src/rules/companion';
import { spokenText } from '../src/client/voice-library';
import { jobSchema, catalogSchema } from '../src/contracts/snapshot';

const snapshot = (table: string) => JSON.parse(readFileSync(`generated/v1/${table}.json`, 'utf8'));
const { parts } = catalogSchema.parse(snapshot('catalog'));
const jobs = jobSchema.array().parse(snapshot('jobs'));
const output: Record<CallLocale, string[]> = { en: [], fr: [] };
for (const locale of ['en', 'fr'] as const) {
  const lines = new Set<string>();
  for (const job of jobs) {
    const guide = createGuide(job, job.expectedPart ? parts[job.expectedPart] : undefined, locale);
    for (const line of guide.lines(locale)) lines.add(spokenText(line, locale));
  }
  output[locale] = Array.from(lines);
}
process.stdout.write(JSON.stringify(output));
