import { z } from 'zod';
export const sourceSchema = z.strictObject({
  table: z.string(),
  id: z.string(),
  field: z.string().optional(),
  row: z.number().int().positive().optional(),
});
export type Source = z.infer<typeof sourceSchema>;
export const branchSchema = z.enum(['Gennevilliers', 'Vénissieux']);
export type Branch = z.infer<typeof branchSchema>;
export const jobIdSchema = z.string().regex(/^PLAN-2026-\d{4}$/);
export type JobId = z.infer<typeof jobIdSchema>;
const visitSchema = z.strictObject({
  id: z.string(),
  date: z.iso.date(),
  symptom: z.string(),
  outcome: z.string(),
  partRefs: z.array(z.string()),
  minutes: z.number().int().nullable(),
  sources: z.array(sourceSchema),
});
export const jobSchema = z.strictObject({
  id: jobIdSchema,
  branch: branchSchema,
  date: z.iso.date(),
  slot: z.string(),
  priority: z.enum(['P1', 'P2', 'P3']),
  status: z.enum(['en_cours', 'planifiee', 'en_attente_piece']),
  type: z.enum(['depannage', 'revisite', 'preventive']),
  clientRef: z.string(),
  clientName: z.string(),
  techId: z.string(),
  techName: z.string(),
  asset: z.strictObject({
    id: z.string(),
    type: z.string(),
    brand: z.string(),
    model: z.string(),
    installed: z.iso.date().nullable(),
    gas: z.string().nullable(),
    chargeGrams: z.number().int().nullable(),
    lastCheck: z.iso.date().nullable(),
    contractId: z.string().nullable(),
  }),
  contract: z
    .strictObject({
      id: z.string(),
      tier: z.enum(['Essentiel', 'Confort', 'Premium']),
      start: z.iso.date(),
      end: z.iso.date().nullable(),
      status: z.enum(['actif', 'échu non renouvelé', 'résilié']),
      annualCents: z.number().int(),
      clientRef: z.string(),
    })
    .nullable(),
  parentVisitId: z.string().nullable(),
  parentVisit: visitSchema.nullable(),
  expectedPart: z.string().nullable(),
  priorReturns: z.array(visitSchema),
  roster: z.string().nullable(),
  sources: z.array(sourceSchema),
});
export type Job = z.infer<typeof jobSchema>;
export const partSchema = z.strictObject({
  ref: z.string(),
  label: z.string(),
  family: z.string(),
  brand: z.string(),
  buyCents: z.number().int(),
  sellCents: z.number().int(),
  stock: z.strictObject({ Gennevilliers: z.number().int(), Vénissieux: z.number().int() }),
  vans: z.record(z.string(), z.strictObject({ qty: z.number().int(), target: z.number().int() })),
  uses: z.number().int(),
});
export type Part = z.infer<typeof partSchema>;
export const catalogSchema = z.strictObject({
  parts: z.record(z.string(), partSchema),
  claims: z.array(z.strictObject({ visitId: z.string(), ref: z.string(), assetId: z.string() })),
});
export type Catalog = z.infer<typeof catalogSchema>;
export const manifestSchema = z.strictObject({
  schemaVersion: z.literal(1),
  snapshotId: z.string(),
  profile: z.enum(['launch', 'full']),
  sourceHashes: z.record(z.string(), z.string()),
  rowCounts: z.record(z.string(), z.number().int()),
  financeCutoff: z.iso.date(),
  scheduleAsOf: z.string(),
  rulesVersion: z.string(),
  capabilities: z.array(z.string()),
  warnings: z.array(z.string()),
});
export type Manifest = z.infer<typeof manifestSchema>;
export const metricSchema = z.strictObject({
  key: z.string(),
  value: z.number(),
  unit: z.string(),
  from: z.iso.date(),
  to: z.iso.date(),
  numerator: z.number().nullable(),
  denominator: z.number().nullable(),
  formula: z.string(),
  sources: z.array(sourceSchema),
  evidenceKind: z.enum(['observed', 'inferred', 'scenario']),
});
export type Metric = z.infer<typeof metricSchema>;
export const groupSchema = z.strictObject({
  siret: z.string(),
  members: z.array(z.strictObject({ id: z.string(), name: z.string(), branch: branchSchema })),
});
export type Group = z.infer<typeof groupSchema>;
export const crosswalkSchema = z.object({
  groups: z.array(groupSchema),
  technicians: z.array(z.unknown()),
  matches: z.array(z.unknown()),
});
export const historySchema = z.strictObject({
  id: z.string(),
  type: z.string(),
  brand: z.string(),
  symptom: z.string(),
  resolution: z.string(),
  partRefs: z.array(z.string()),
  date: z.iso.date(),
  sources: z.array(sourceSchema),
});
export type HistoryItem = z.infer<typeof historySchema>;

export const billingSchema = z.strictObject({
  id: z.string(),
  date: z.iso.date(),
  branch: branchSchema,
  type: z.enum(['depannage', 'revisite', 'controle_etancheite']),
  status: z.enum(['terminee', 'client_absent', 'annulee']),
  minutes: z.number().int().nullable(),
  clientRef: z.string(),
  assetId: z.string().nullable(),
  contractId: z.string().nullable(),
  contract: jobSchema.shape.contract,
  parts: z.array(z.strictObject({ ref: z.string(), quantity: z.number().positive() })),
  reportDate: z.iso.date().nullable(),
  match: z.enum(['linked', 'proposed', 'ambiguous', 'unmatched']),
  sources: z.array(sourceSchema),
});
export type BillingVisit = z.infer<typeof billingSchema>;
