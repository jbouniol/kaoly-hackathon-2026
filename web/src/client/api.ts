import type { Result } from '@/contracts/http';

export class RequestError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export async function request<T>(
  path: string,
  body?: unknown,
  method = body === undefined ? 'GET' : 'POST',
): Promise<Result<T>> {
  const headers = new Headers({ Accept: 'application/json' });
  if (body !== undefined) {
    headers.set('Content-Type', 'application/json');
    headers.set('Idempotency-Key', crypto.randomUUID());
  }
  const response = await fetch(path, {
    method,
    headers,
    cache: 'no-store',
    credentials: 'same-origin',
    signal: AbortSignal.timeout(20_000),
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = await response.json().catch(() => null);
  if (!response.ok || !json || !('data' in json)) {
    const fallback =
      response.status === 409
        ? 'Ce dossier a changé. Relisez-le avant de valider.'
        : 'Service indisponible. Votre saisie est conservée.';
    throw new RequestError(json?.error?.message ?? fallback, response.status);
  }
  return json;
}
