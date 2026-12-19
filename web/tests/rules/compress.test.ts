import { describe, expect, it } from 'vitest';
import { compressRecord, compressText, compressTurns, estimateTokens } from '@/rules/compress';
import { estimateCostUsd, formatMicroEuro } from '@/rules/pricing';

describe('Prompt & context compression', () => {
  it('estimates tokens for empty, whitespace, prose and JSON punctuation', () => {
    expect(estimateTokens('')).toBe(0);
    expect(estimateTokens('   \n\t  ')).toBe(0);
    expect(estimateTokens('R404A')).toBeGreaterThanOrEqual(1);
    const plain = estimateTokens('Refrigerated cabinet Kalda charge 1.28 kg');
    const json = estimateTokens(
      '{"equipment":"Refrigerated cabinet","brand":"Kalda","charge":"1.28 kg"}',
    );
    expect(json).toBeGreaterThan(plain);
  });

  it('saves > 20% tokens on a realistic work order with repeated rows while preserving facts', () => {
    const record = {
      jobId: 'PLAN-2026-0001',
      branch: 'Vénissieux',
      equipment: 'Armoire réfrigérée',
      brand: 'Kalda',
      refrigerant: 'R404A',
      chargeGrams: 1280,
      contract: { tier: 'Confort', status: 'actif', expires: '2027-06-30' },
      notes: '   ',
      warning: null,
      alerts: [],
      summary: 'Board was not installed; leak test not performed.',
      history: [
        {
          date: '2026-10-12',
          symptom: 'No cooling',
          status: 'done',
          quantity: 1,
          stockLyon: 0,
          stockParis: 3,
        },
        {
          date: '2026-11-04',
          symptom: 'Error E4',
          status: 'pending',
          quantity: 1,
          stockLyon: 0,
          stockParis: 3,
        },
        {
          date: '2026-11-23',
          symptom: 'Error E4',
          status: 'done',
          quantity: 2,
          stockLyon: 1,
          stockParis: 2,
        },
        {
          date: '2026-11-23',
          symptom: 'Error E4',
          status: 'done',
          quantity: 2,
          stockLyon: 1,
          stockParis: 2,
        },
        {
          date: '2026-11-29',
          symptom: 'Fan noise',
          status: 'blocked',
          quantity: 1,
          stockLyon: 0,
          stockParis: 1,
        },
      ],
    };
    const compressed = compressRecord(record);
    expect(compressed.stats.savedPct).toBeGreaterThan(20);
    expect(compressed.stats.method).toMatch(/^prune\+(?:alias\+)?tabular$/);
    for (const token of [
      'PLAN-2026-0001',
      'Vénissieux',
      'Kalda',
      'R404A',
      '1280',
      '2027-06-30',
      '2026-10-12',
      '2026-11-23',
      'Error E4',
      'not installed',
      'not performed',
    ]) {
      expect(compressed.text).toContain(token);
    }
    // Duplicate history row (2026-11-23 Error E4) is deduplicated from 5 rows down to 4.
    expect(compressed.text).toContain('[4]{');
    expect(compressed.text).not.toContain('warning');
    expect(compressed.text).not.toContain('alerts');
  });

  it('strips EN/FR filler phrases, normalizes whitespace and deduplicates lines', () => {
    const raw = [
      'Please note that   the charge is 1.28 kg of R404A...',
      'Veuillez noter que le contrôle est non effectué.',
      'Please note that the charge is 1.28 kg of R404A.',
      '   ',
      'In order to check safely, call the lead.',
    ].join('\n');
    const compressed = compressText(raw);
    expect(compressed.stats.method).toBe('whitespace+dedupe');
    expect(compressed.text).not.toMatch(/please note that|veuillez noter que|in order to/i);
    expect(compressed.text).toContain('1.28 kg of R404A');
    expect(compressed.text).toContain('non effectué');
    expect(compressed.text.split('\n')).toHaveLength(3);
  });

  it('compresses older conversation turns while keeping recent turns verbatim', () => {
    expect(compressTurns([])).toEqual({
      text: '',
      stats: {
        rawChars: 2,
        compressedChars: 0,
        rawTokens: 1,
        compressedTokens: 0,
        savedPct: 100,
        method: 'window',
      },
    });
    const turns = Array.from({ length: 6 }, (_, i) => ({
      speaker: i % 2 === 0 ? 'user' : 'guide',
      text: `Turn ${i + 1}: checking unit reference REF-${100 + i} and status`,
    }));
    const compressed = compressTurns(turns, 2);
    expect(compressed.stats.method).toBe('sliding-window');
    expect(compressed.text).toContain('prev[4]:');
    expect(compressed.text).toContain('U: Turn 5: checking unit reference REF-104 and status');
    expect(compressed.text).toContain('A: Turn 6: checking unit reference REF-105 and status');
  });
});

describe('Pricing & cost formatting', () => {
  it('estimates USD cost for known models, cached tokens, audio seconds and local engines', () => {
    expect(estimateCostUsd({ model: 'rules', inputTokens: 100, outputTokens: 50 })).toBe(0);
    expect(estimateCostUsd({ model: 'deterministic', inputTokens: null, outputTokens: null })).toBe(
      0,
    );
    expect(estimateCostUsd({ model: 'email-preview', inputTokens: 0, outputTokens: 0 })).toBe(0);
    expect(
      estimateCostUsd({ model: 'unknown-model', inputTokens: 1000, outputTokens: 500 }),
    ).toBeNull();
    // 1M uncached input ($1.5) + 0 output
    expect(
      estimateCostUsd({ model: 'gemini-helium', inputTokens: 1_000_000, outputTokens: 0 }),
    ).toBe(1.5);
    // 1M input where 800k cached ($0.075/1M) + 200k uncached ($1.5/1M) = 0.06 + 0.30 = 0.36
    expect(
      estimateCostUsd({
        model: 'gemini-helium',
        inputTokens: 1_000_000,
        outputTokens: 0,
        cachedTokens: 800_000,
      }),
    ).toBe(0.36);
    // Audio-only fallback when tokens are null: 60s = 1 min of gemini-4-live (0.005 + 0.45 * 0.018 = 0.0131)
    expect(
      estimateCostUsd({
        model: 'gemini-4-live',
        inputTokens: null,
        outputTokens: null,
        seconds: 60,
      }),
    ).toBe(0.0131);
  });

  it('formats micro-euro estimates cleanly', () => {
    expect(formatMicroEuro(null)).toBe('—');
    expect(formatMicroEuro(0)).toBe('€0.00');
    expect(formatMicroEuro(0.001)).toBe('€0.0009');
    expect(formatMicroEuro(0.1)).toBe('€0.092');
    expect(formatMicroEuro(2)).toBe('€1.84');
  });
});
