import { z } from 'zod';
import { actionSchema, auditSchema, caseSchema, factsSchema } from './events';
import { jobIdSchema } from './snapshot';
import { policySchema, type StorageMode } from './policy';
export const inputSchema = z.strictObject({
  jobId: jobIdSchema,
  inputKind: z.enum(['text', 'preset', 'voice', 'manual']),
  text: z.string().trim().min(1).max(2000),
  confirmedFacts: factsSchema.optional(),
  stage: z.enum(['extract', 'confirm']),
});
export type IngestInput = z.infer<typeof inputSchema>;
export const usageSchema = z.strictObject({
  id: z.string(),
  provider: z.string(),
  model: z.string(),
  inputTokens: z.number().nullable(),
  outputTokens: z.number().nullable(),
  seconds: z.number().nullable(),
  costUsd: z.number().nullable(),
  origin: z.enum(['server', 'client']),
});
export type Usage = z.infer<typeof usageSchema>;
export const stateSchema = z.strictObject({
  cases: z.array(caseSchema),
  events: z.array(auditSchema),
  actions: z.array(actionSchema),
  policy: policySchema,
  usage: z.array(usageSchema),
});
export type WorkspaceState = z.infer<typeof stateSchema>;
export type Capabilities = {
  extract: boolean;
  voice: boolean;
  transcribe: boolean;
  pair: boolean;
  liveInternal: boolean;
};
export type Meta = {
  requestId: string;
  snapshotId: string;
  storage: StorageMode;
  mode: z.infer<typeof policySchema>['mode'];
  capabilities: Capabilities;
};
export type Result<T> = { data: T; meta: Meta };
export type Extraction = { facts: z.infer<typeof factsSchema>; usage: Usage | null };
export type Confirmed = { record: z.infer<typeof caseSchema>; event: z.infer<typeof auditSchema> };
