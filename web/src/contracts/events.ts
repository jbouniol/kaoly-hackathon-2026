import { z } from 'zod';
import { jobIdSchema, sourceSchema } from './snapshot';
export const queueSchema = z.enum(['field', 'contracts', 'collections', 'parts']);
export type Queue = z.infer<typeof queueSchema>;
export const factsSchema = z.strictObject({
  intent: z.enum(['check', 'report', 'quote', 'part', 'eta', 'unknown']),
  minutes: z.number().int().min(1).max(1440).nullable(),
  chargeGrams: z.number().int().min(0).max(1000000).nullable(),
  parts: z
    .array(
      z.strictObject({
        ref: z.string().max(60),
        quantity: z.number().positive().max(1000),
        state: z.enum(['needed', 'installed', 'unknown']),
      }),
    )
    .max(20),
  completed: z.boolean().nullable(),
  leakTestDone: z.boolean().nullable(),
  evidence: z
    .array(z.strictObject({ field: z.string().max(60), excerpt: z.string().max(320) }))
    .max(24),
});
export type Facts = z.infer<typeof factsSchema>;
export function emptyFacts(): Facts {
  return {
    intent: 'unknown',
    minutes: null,
    chargeGrams: null,
    parts: [],
    completed: null,
    leakTestDone: null,
    evidence: [],
  };
}
export const evidenceSchema = z.strictObject({
  kind: z.enum(['observed', 'inferred', 'declared', 'scenario']),
  sources: z.array(sourceSchema),
});
export type Evidence = z.infer<typeof evidenceSchema>;
export const actionSchema = z.strictObject({
  id: z.string(),
  caseId: z.string(),
  queue: queueSchema,
  kind: z.string(),
  title: z.string(),
  status: z.enum(['draft', 'blocked', 'pending', 'approved', 'rejected', 'applied_internal']),
  amountCents: z.number().int().nullable(),
  basis: z.enum(['HT', 'TTC']).nullable(),
  reasons: z.array(z.string()),
  evidence: z.array(evidenceSchema),
  version: z.number().int().positive(),
});
export type Action = z.infer<typeof actionSchema>;
export const candidateSchema = z.strictObject({
  id: z.string(),
  queue: queueSchema,
  entityRef: z.string(),
  category: z.string(),
  title: z.string(),
  detail: z.string(),
  amountCents: z.number().int().nullable(),
  basis: z.enum(['HT', 'TTC']).nullable(),
  dueDate: z.iso.date().nullable(),
  blockers: z.array(z.string()),
  sources: z.array(sourceSchema),
});
export type Candidate = z.infer<typeof candidateSchema>;
export const reviewSchema = z.strictObject({
  actionId: z.string(),
  expectedVersion: z.number().int(),
  policyVersion: z.number().int(),
  decision: z.enum(['approve', 'reject', 'hold']),
  reason: z.string().trim().min(1).max(500),
});
export type Review = z.infer<typeof reviewSchema>;
export const caseSchema = z.strictObject({
  id: z.string(),
  jobId: jobIdSchema,
  note: z.string().max(2000),
  facts: factsSchema,
  createdAt: z.string(),
  actions: z.array(actionSchema),
});
export type CaseFile = z.infer<typeof caseSchema>;
export const auditSchema = z.strictObject({
  id: z.string(),
  caseId: z.string(),
  at: z.string(),
  role: z.string(),
  label: z.string(),
  reason: z.string(),
  sources: z.array(sourceSchema),
  decision: reviewSchema.shape.decision.optional(),
  amountCents: z.number().int().nullable().optional(),
  actionId: z.string().optional(),
  replayEligible: z.boolean().optional(),
});
export type AuditEvent = z.infer<typeof auditSchema>;
