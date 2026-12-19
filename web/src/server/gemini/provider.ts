import 'server-only';
import type { GoogleGenAIInteraction } from '@google/genai';
import type { Usage } from '@/contracts/http';
import { recordOutcome } from '@/server/metrics';

export const extractionTimeoutMs = 17_000;

export async function client(apiVersion: 'v1' | 'v1beta', timeout = 10_000) {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) throw new Error('Service indisponible.');
  const { GoogleGenAI } = await import('@google/genai');
  return new GoogleGenAI({
    apiKey,
    httpOptions: { apiVersion, timeout, retryOptions: { attempts: 1 } },
  });
}

export const requestOptions = { timeout_ms: 10_000, retries: { strategy: 'none' } } as const;

export function serverUsage(
  id: string,
  model: string,
  result: GoogleGenAIInteraction,
  seconds: number | null = null,
): Usage {
  return {
    id,
    provider: 'google',
    model: result.model || model,
    origin: 'server',
    inputTokens: result.usage?.total_input_tokens ?? null,
    outputTokens: result.usage?.total_output_tokens ?? null,
    seconds,
    costUsd: null,
  };
}

// Never surface upstream error objects: they may contain audio, text or credentials.
export async function attempt<T>(
  operation: 'extract' | 'transcribe' | 'voice' | 'catalog',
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
