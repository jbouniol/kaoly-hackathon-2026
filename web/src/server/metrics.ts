import 'server-only';
import { metric } from '@vercel/functions';

export function recordOutcome(operation: string, status: number, started: number) {
  const tags = { operation, outcome: `${status}` };
  metric('simply.outcome', 1, tags);
  metric('simply.duration_ms', performance.now() - started, tags);
}
