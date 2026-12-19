import 'server-only';
import { z } from 'zod';
import {
  manifestSchema,
  jobSchema,
  catalogSchema,
  metricSchema,
  crosswalkSchema,
  historySchema,
} from '@/contracts/snapshot';
import { candidateSchema } from '@/contracts/events';
import derived from '../../derived/summary.json';
import info from '../../generated/v1/manifest.json';
import schedule from '../../generated/v1/jobs.json';
import stock from '../../generated/v1/catalog.json';
import queues from '../../generated/v1/queues.json';
import measures from '../../generated/v1/metrics.json';
import crosswalk from '../../generated/v1/crosswalk.json';

export const manifest = manifestSchema.parse(info);
export const jobs = z.array(jobSchema).nonempty().parse(schedule);
export const catalog = catalogSchema.parse(stock);
export const candidates = z.array(candidateSchema).parse(queues);
if (manifest.snapshotId !== derived.snapshotId || manifest.rulesVersion !== derived.rulesVersion) {
  throw new Error('Stale billing summary. Regenerate with pnpm run data:derive.');
}
export const metrics = z.array(metricSchema).parse([...measures, ...derived.metrics]);
export const { groups } = crosswalkSchema.parse(crosswalk);
export async function loadHistory() {
  const history = await import('../../generated/v1/history.json');
  return z.array(historySchema).parse(history.default);
}
