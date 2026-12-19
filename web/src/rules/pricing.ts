/**
 * Transparent reference rates (USD per 1M tokens) for Gemini API telemetry estimates.
 * Estimates are informational only and separate from the Brévane Simply service fee.
 */

export const EUR_PER_USD = 0.92;

type ModelRate = {
  inputPer1M: number;
  outputPer1M: number;
  cachedPer1M?: number;
  audioInputPerMin?: number;
  audioOutputPerMin?: number;
};

const RATES: Record<string, ModelRate> = {
  'gemini-helium': { inputPer1M: 1.5, outputPer1M: 7.5, cachedPer1M: 0.075 },
  'gemini-4-hydrogen': { inputPer1M: 1.5, outputPer1M: 7.5, cachedPer1M: 0.075 },
  'gemini-4-live': {
    inputPer1M: 3.0,
    outputPer1M: 12.0,
    audioInputPerMin: 0.005,
    audioOutputPerMin: 0.018,
  },
  'gemini-transcribe-1': {
    inputPer1M: 1.25,
    outputPer1M: 7.5,
    audioInputPerMin: 0.0032,
  },
};

export function estimateCostUsd(params: {
  model: string;
  inputTokens: number | null;
  outputTokens: number | null;
  cachedTokens?: number | null;
  seconds?: number | null;
}): number | null {
  if (
    params.model === 'rules' ||
    params.model === 'deterministic' ||
    params.model === 'email-preview'
  ) {
    return 0;
  }
  const rate = RATES[params.model];
  if (!rate) return null;
  const cached = Math.max(0, params.cachedTokens ?? 0);
  if (params.inputTokens !== null || params.outputTokens !== null) {
    const billableIn = Math.max(0, (params.inputTokens ?? 0) - cached);
    const out = Math.max(0, params.outputTokens ?? 0);
    const inCost = (billableIn / 1_000_000) * rate.inputPer1M;
    const cacheCost = (cached / 1_000_000) * (rate.cachedPer1M ?? rate.inputPer1M);
    const outCost = (out / 1_000_000) * rate.outputPer1M;
    return Number((inCost + cacheCost + outCost).toFixed(6));
  }
  if (params.seconds && params.seconds > 0 && rate.audioInputPerMin) {
    const mins = params.seconds / 60;
    const outMins = rate.audioOutputPerMin ? mins * 0.45 : 0;
    return Number(
      (mins * rate.audioInputPerMin + outMins * (rate.audioOutputPerMin ?? 0)).toFixed(6),
    );
  }
  return null;
}

export function formatMicroEuro(usd: number | null): string {
  if (usd === null) return '—';
  const eur = usd * EUR_PER_USD;
  if (eur === 0) return '€0.00';
  if (eur < 0.01) return `€${eur.toFixed(4)}`;
  if (eur < 1) return `€${eur.toFixed(3)}`;
  return `€${eur.toFixed(2)}`;
}
