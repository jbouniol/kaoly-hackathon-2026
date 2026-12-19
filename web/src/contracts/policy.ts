import { z } from 'zod';
export const policySchema = z.strictObject({
  version: z.number().int().positive(),
  mode: z.enum(['shadow', 'live_internal']),
  autoCents: z.number().int().min(0).max(50000),
  financeCents: z.number().int().min(50000).max(200000),
  quoteCents: z.number().int().min(0).max(2000000),
});
export type Policy = z.infer<typeof policySchema>;
export type Mode = Policy['mode'];
export type StorageMode = 'browser' | 'postgres';
export const initialPolicy: Policy = {
  version: 1,
  mode: 'shadow',
  autoCents: 50000,
  financeCents: 200000,
  quoteCents: 2000000,
};
