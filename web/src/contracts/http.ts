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

export const usageOperationSchema = z.enum([
  'extract',
  'transcribe',
  'voice',
  'chat',
  'summarize',
  'email_preview',
]);
export type UsageOperation = z.infer<typeof usageOperationSchema>;

export const usageSchema = z.strictObject({
  id: z.string(),
  provider: z.string(),
  model: z.string(),
  inputTokens: z.number().nullable(),
  outputTokens: z.number().nullable(),
  seconds: z.number().nullable(),
  costUsd: z.number().nullable(),
  origin: z.enum(['server', 'client']),
  operation: usageOperationSchema.optional(),
  at: z.string().optional(),
  jobId: z.string().nullable().optional(),
  latencyMs: z.number().nullable().optional(),
  status: z.enum(['ok', 'fallback', 'error']).optional(),
  rawChars: z.number().nullable().optional(),
  compressedChars: z.number().nullable().optional(),
  savedPct: z.number().nullable().optional(),
  compressionMethod: z.string().nullable().optional(),
  cachedTokens: z.number().nullable().optional(),
  inputHash: z.string().nullable().optional(),
  summary: z.string().nullable().optional(),
});
export type Usage = z.infer<typeof usageSchema>;

export const chatTurnSchema = z.strictObject({
  speaker: z.enum(['user', 'guide']),
  text: z.string().trim().min(1).max(800),
});

export const chatInputSchema = z.strictObject({
  jobId: jobIdSchema,
  question: z.string().trim().min(1).max(500),
  locale: z.enum(['en', 'fr']).optional(),
  history: z.array(chatTurnSchema).max(12).optional(),
});
export type ChatInput = z.infer<typeof chatInputSchema>;

export type ChatReply = {
  text: string;
  locale: 'en' | 'fr';
  source: 'model' | 'rules';
  latencyMs: number;
  usage: Usage | null;
};

export const summarizeInputSchema = z.strictObject({
  scope: z.enum(['job', 'executive', 'call']),
  jobId: jobIdSchema.optional(),
  audience: z.enum(['dispatch', 'finance', 'ceo', 'safeguard']).default('dispatch'),
  transcript: z.array(chatTurnSchema).max(40).optional(),
  customNote: z.string().trim().max(1000).optional(),
  recordDispatch: z
    .strictObject({
      recipient: z.string().trim().min(3).max(120),
      subject: z.string().trim().min(1).max(200),
    })
    .optional(),
});
export type SummarizeInput = z.infer<typeof summarizeInputSchema>;

export type SummaryDraft = {
  subject: string;
  audience: SummarizeInput['audience'];
  headline: string;
  bullets: string[];
  nextActions: string[];
  risks: string[];
  plainText: string;
  source: 'model' | 'deterministic';
  generatedAt: string;
  usage: Usage | null;
  dispatchId?: string;
};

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
