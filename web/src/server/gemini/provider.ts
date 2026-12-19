import 'server-only';
import { createHash } from 'node:crypto';
import type { GoogleGenAIInteraction } from '@google/genai';
import type { Usage } from '@/contracts/http';
import { estimateCostUsd } from '@/rules/pricing';
import { recordOutcome } from '@/server/metrics';

export const extractionTimeoutMs = 17_000;

export async function client(apiVersion: 'v1' | 'v1beta', timeout = 10_000) {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) throw new Error('Service unavailable.');
  const { GoogleGenAI } = await import('@google/genai');
  return new GoogleGenAI({
    apiKey,
    httpOptions: { apiVersion, timeout, retryOptions: { attempts: 1 } },
  });
}

export const requestOptions = { timeout_ms: 10_000, retries: { strategy: 'none' } } as const;

export function digest12(text: string): string {
  return createHash('sha256').update(text).digest('hex').slice(0, 12);
}

export function serverUsage(
  id: string,
  model: string,
  result: GoogleGenAIInteraction,
  seconds: number | null = null,
  extra: Partial<Usage> = {},
): Usage {
  const resolvedModel = result.model || model;
  const inputTokens = result.usage?.total_input_tokens ?? null;
  const outputTokens = result.usage?.total_output_tokens ?? null;
  const usageMeta = result.usage as
    | {
        cached_tokens?: number;
        cached_content_token_count?: number;
        total_cached_tokens?: number;
      }
    | undefined;
  const cachedTokens =
    usageMeta?.cached_content_token_count ??
    usageMeta?.cached_tokens ??
    usageMeta?.total_cached_tokens ??
    extra.cachedTokens ??
    null;
  return {
    ...extra,
    id,
    provider: 'google',
    model: resolvedModel,
    origin: 'server',
    inputTokens,
    outputTokens,
    cachedTokens,
    seconds,
    costUsd: estimateCostUsd({
      model: resolvedModel,
      inputTokens,
      outputTokens,
      cachedTokens,
      seconds,
    }),
    at: new Date().toISOString(),
  };
}

// Never surface upstream error objects: they may contain audio, text or credentials.
export async function attempt<T>(
  operation: 'extract' | 'transcribe' | 'voice' | 'chat' | 'summarize' | 'catalog',
  work: () => Promise<T>,
) {
  const start = performance.now();
  try {
    const value = await work();
    recordOutcome(`provider.${operation}`, 200, start);
    return value;
  } catch (error) {
    const upstream = error instanceof Error && 'status' in error ? error.status : null;
    const timeout = error instanceof Error && /timeout|abort/i.test(error.name);
    const hasResponse =
      typeof upstream === 'number' &&
      Number.isInteger(upstream) &&
      upstream >= 400 &&
      upstream < 600;
    const status = hasResponse ? upstream : timeout ? 504 : 503;
    // Match only known option names. The diagnostic itself may echo user input.
    const option =
      status === 400 && error instanceof Error
        ? [
            'thinking',
            'minimal',
            'max_output_tokens',
            'response_format',
            'schema',
            'v1beta',
            'api version',
            'billing',
            'region',
            'model',
          ].find((key) => error.message.toLowerCase().includes(key))
        : undefined;
    console.warn('simply.provider.failure', {
      operation,
      status,
      hasResponse,
      ...(option ? { option } : {}),
      durationMs: Math.round(performance.now() - start),
    });
    recordOutcome(`provider.${operation}`, status, start);
    return null;
  }
}
