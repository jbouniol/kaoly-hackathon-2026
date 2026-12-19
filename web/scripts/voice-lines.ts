import { readFileSync } from 'node:fs';
import { createGuide } from '../src/rules/companion';
import { spokenText } from '../src/client/voice-library';
import { jobSchema, catalogSchema } from '../src/contracts/snapshot';

const snapshot = (table: string) => JSON.parse(readFileSync(`generated/v1/${table}.json`, 'utf8'));
const { parts } = catalogSchema.parse(snapshot('catalog'));
const jobs = jobSchema.array().parse(snapshot('jobs'));
const lines = new Set<string>();
for (const job of jobs) {
  const guide = createGuide(job, job.expectedPart ? parts[job.expectedPart] : undefined);
  for (const line of guide.lines()) lines.add(spokenText(line));
}
process.stdout.write(JSON.stringify(Array.from(lines)));
