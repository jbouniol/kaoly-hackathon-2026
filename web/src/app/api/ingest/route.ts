import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { auditSchema, caseSchema, emptyFacts } from '@/contracts/events';
import { inputSchema, type Confirmed } from '@/contracts/http';
import { evaluate } from '@/rules';
import { quota } from '@/server/limits';
import { body, getJob, route } from '@/server/session';
import { catalog } from '@/server/snapshot';
import { hash, recordUsageSafe, rpc } from '@/server/store';

export const maxDuration = 30;

const confirmedSchema = z.strictObject({ record: caseSchema, event: auditSchema });

export const POST = route('ingest', async (ctx) => {
  const input = await body(ctx.request, inputSchema);
  const job = getJob(input.jobId);
  if (input.stage === 'extract') {
    if (!ctx.meta.capabilities.extract) return { facts: emptyFacts(), usage: null };
    await quota(ctx, 'extract');
    const { extract } = await import('@/server/gemini/extract');
    const result = await extract(input.text, job, ctx.meta.requestId, ctx.request.signal);
    if (result.usage) await recordUsageSafe(ctx, result.usage);
    return result;
  }
  const digest = hash(JSON.stringify(input));
  const local = ctx.meta.storage === 'browser';
  const caseId = local ? hash(`${ctx.key}:${digest}`) : randomUUID();
  const now = new Date().toISOString();
  const declared = input.confirmedFacts ?? emptyFacts();
  const voice = input.inputKind === 'voice';
  // Keep only the accepted fields of a voice note, never its transcript.
  const facts = {
    ...declared,
    evidence: voice
      ? []
      : declared.evidence.filter(
          (item) => item.excerpt.trim() && input.text.includes(item.excerpt),
        ),
  };
  const actions = evaluate(job, facts, catalog, caseId, ctx.state.policy);
  const review = actions.find((action) => action.queue === 'field' && action.status === 'pending');
  const confirmed: Confirmed = {
    record: {
      id: caseId,
      jobId: job.id,
      note: voice ? 'The technician dictated and confirmed this work order.' : input.text,
      facts,
      createdAt: now,
      actions,
    },
    event: {
      id: local ? `note:${caseId}` : randomUUID(),
      caseId,
      at: now,
      role: 'Technician',
      label: local ? 'Work order saved on this device' : 'Work order submitted for review',
      reason: review?.title ?? 'Work order needs review.',
      sources: job.sources,
    },
  };
  if (local) return confirmed;
  return rpc(
    ctx,
    'confirm',
    { ...confirmed, policyVersion: ctx.state.policy.version, digest },
    confirmedSchema,
  );
});
