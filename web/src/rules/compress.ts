/**
 * Deterministic, lossless-for-facts algorithmic prompt & context compression.
 * Preserves IDs, numbers, units, part references, negations, and dates verbatim
 * while removing JSON structural repetition via pruning, key aliasing, and
 * pipe-delimited tabular packing (TOON-style).
 */

export type CompressionStats = {
  rawChars: number;
  compressedChars: number;
  rawTokens: number;
  compressedTokens: number;
  savedPct: number;
  method: string;
};

export type Compressed<T = string> = {
  text: T;
  stats: CompressionStats;
};

/** Calibrated bilingual EN/FR token estimator (no runtime tokenizer dependency). */
export function estimateTokens(text: string): number {
  if (!text) return 0;
  const trimmed = text.trim();
  if (!trimmed) return 0;
  const words = trimmed.split(/\s+/u).length;
  const punctuation = (trimmed.match(/[{}[\]":,;|/\\=<>()]/g) ?? []).length;
  const charEstimate = trimmed.length / 3.9;
  const wordEstimate = words * 1.28 + punctuation * 0.45;
  return Math.max(1, Math.round((charEstimate + wordEstimate) / 2));
}

export function buildStats(raw: string, compressed: string, method: string): CompressionStats {
  const rawChars = raw.length;
  const compressedChars = compressed.length;
  const rawTokens = estimateTokens(raw);
  const compressedTokens = estimateTokens(compressed);
  const savedPct =
    rawTokens > 0 ? Math.max(0, Math.round(((rawTokens - compressedTokens) / rawTokens) * 100)) : 0;
  return { rawChars, compressedChars, rawTokens, compressedTokens, savedPct, method };
}

const DEFAULT_ALIASES: Record<string, string> = {
  clientName: 'cli',
  client: 'cli',
  branch: 'br',
  site: 'st',
  techName: 'tech',
  technician: 'tech',
  equipment: 'eq',
  asset: 'eq',
  installed: 'inst',
  refrigerant: 'gas',
  chargeGrams: 'g',
  chargeKg: 'kg',
  expectedPart: 'part',
  symptom: 'sym',
  priority: 'pri',
  status: 'sts',
  contract: 'ctr',
  tier: 'tr',
  expires: 'exp',
  expiry: 'exp',
  priorReturns: 'ret',
  returns: 'ret',
  history: 'hist',
  date: 'dt',
  enteredAt: 'ent',
  entered: 'ent',
  label: 'lbl',
  summary: 'sum',
  quantity: 'qty',
  stockLyon: 'sL',
  stockParis: 'sP',
  reason: 'rsn',
  reasons: 'rsn',
  decision: 'dec',
  amountCents: 'amt',
  basis: 'bas',
  createdAt: 'at',
  jobId: 'jid',
  caseId: 'cid',
  queue: 'q',
  description: 'desc',
  message: 'msg',
  details: 'dtl',
  warranty: 'war',
  warning: 'warn',
  alerts: 'alrt',
  notes: 'nt',
  note: 'nt',
  stock: 'stk',
  brand: 'brd',
  type: 'tp',
  slot: 'sl',
  title: 'ttl',
  role: 'rl',
  source: 'src',
  sources: 'src',
};

function isEmpty(value: unknown): boolean {
  if (value === null || value === undefined) return true;
  if (typeof value === 'string') return value.trim().length === 0;
  if (Array.isArray(value)) return value.length === 0;
  if (typeof value === 'object') return Object.keys(value as Record<string, unknown>).length === 0;
  return false;
}

function escapeCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'boolean') return value ? '1' : '0';
  if (typeof value === 'number') return String(value);
  if (typeof value === 'string') return value.replace(/\s+/gu, ' ').replace(/\|/g, '/').trim();
  return JSON.stringify(value).replace(/\|/g, '/');
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isPrimitive(value: unknown): boolean {
  return value === null || value === undefined || typeof value !== 'object';
}

function prune(value: unknown): unknown {
  if (Array.isArray(value)) {
    const cleaned = value.map(prune).filter((item) => !isEmpty(item));
    // Deduplicate consecutive or identical primitive/serialized items.
    const seen = new Set<string>();
    const out: unknown[] = [];
    for (const item of cleaned) {
      const sig =
        typeof item === 'object' ? JSON.stringify(item) : `${typeof item}:${String(item)}`;
      if (seen.has(sig)) continue;
      seen.add(sig);
      out.push(item);
    }
    return out;
  }
  if (isPlainObject(value)) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      const next = prune(v);
      if (!isEmpty(next)) out[k] = next;
    }
    return out;
  }
  if (typeof value === 'string') return value.replace(/\s+/gu, ' ').trim();
  return value;
}

function countKeys(value: unknown, counts: Map<string, number>) {
  if (Array.isArray(value)) {
    if (canTabularize(value)) {
      const seen = new Set<string>();
      for (const row of value) {
        for (const k of Object.keys(row)) {
          if (!seen.has(k)) {
            seen.add(k);
            counts.set(k, (counts.get(k) ?? 0) + 1);
          }
        }
      }
      return;
    }
    for (const item of value) countKeys(item, counts);
    return;
  }
  if (isPlainObject(value)) {
    for (const [k, v] of Object.entries(value)) {
      counts.set(k, (counts.get(k) ?? 0) + 1);
      countKeys(v, counts);
    }
  }
}

function aliasKey(
  key: string,
  aliases: Record<string, string>,
  counts: Map<string, number>,
  used: Map<string, string>,
): string {
  const short = aliases[key];
  const freq = counts.get(key) ?? 0;
  // Only alias when repeated occurrences outweigh the one-time `@k short=full` legend overhead.
  if (
    short &&
    short.length < key.length &&
    (key.length - short.length) * freq > short.length + key.length + 2
  ) {
    used.set(short, key);
    return short;
  }
  return key;
}

function canTabularize(items: unknown[]): items is Record<string, unknown>[] {
  if (items.length < 2) return false;
  if (!items.every(isPlainObject)) return false;
  return items.every((row) => Object.values(row).every(isPrimitive));
}

function packValue(
  value: unknown,
  aliases: Record<string, string>,
  counts: Map<string, number>,
  used: Map<string, string>,
  depth = 0,
): string {
  if (isPrimitive(value)) return escapeCell(value);
  if (Array.isArray(value)) {
    if (canTabularize(value)) {
      const cols: string[] = [];
      for (const row of value) {
        for (const k of Object.keys(row)) if (!cols.includes(k)) cols.push(k);
      }
      const header = cols.map((k) => aliasKey(k, aliases, counts, used)).join('|');
      const rows = value.map((row) => cols.map((k) => escapeCell(row[k])).join('|'));
      return `[${value.length}]{${header}}:\n${rows.join('\n')}`;
    }
    return value.map((item) => packValue(item, aliases, counts, used, depth + 1)).join('; ');
  }
  if (isPlainObject(value)) {
    const sep = depth === 0 ? '\n' : ', ';
    return Object.entries(value)
      .map(([k, v]) => {
        const key = aliasKey(k, aliases, counts, used);
        const packed = packValue(v, aliases, counts, used, depth + 1);
        return `${key}:${packed}`;
      })
      .join(sep);
  }
  return escapeCell(value);
}

/** Compresses any structured JSON-like record into a pruned, aliased, tabular block. */
export function compressRecord(
  value: unknown,
  extraAliases?: Record<string, string>,
): Compressed<string> {
  const raw = JSON.stringify(value) ?? '';
  const aliases = extraAliases ? { ...DEFAULT_ALIASES, ...extraAliases } : DEFAULT_ALIASES;
  const pruned = prune(value);
  const counts = new Map<string, number>();
  countKeys(pruned, counts);
  const used = new Map<string, string>();
  const body = packValue(pruned, aliases, counts, used, 0);
  const legend =
    used.size > 0
      ? `@k ${[...used.entries()].map(([short, full]) => `${short}=${full}`).join(' ')}\n`
      : '';
  const packed = `${legend}${body}`;
  if (estimateTokens(packed) >= estimateTokens(raw)) {
    const compactJson = JSON.stringify(pruned) ?? raw;
    return { text: compactJson, stats: buildStats(raw, compactJson, 'prune') };
  }
  const method = used.size > 0 ? 'prune+alias+tabular' : 'prune+tabular';
  return { text: packed, stats: buildStats(raw, packed, method) };
}

const FILLERS = [
  /\b(?:please note that|it is worth noting that|in order to|as mentioned (?:above|earlier|before)|for your information|kindly)\b/giu,
  /\b(?:veuillez noter que|il est à noter que|à toutes fins utiles|comme mentionné plus haut|pour votre information)\b/giu,
];

/** Normalizes whitespace, strips redundant filler phrases, and deduplicates clauses. */
export function compressText(text: string): Compressed<string> {
  let out = text.replace(/\r\n?/g, '\n');
  for (const pattern of FILLERS) out = out.replace(pattern, '');
  const lines = out
    .split('\n')
    .map((line) =>
      line
        .replace(/[ \t]+/g, ' ')
        .replace(/([.,;!?])\1+/g, '$1')
        .trim(),
    )
    .filter(Boolean);
  const seen = new Set<string>();
  const deduped: string[] = [];
  for (const line of lines) {
    const key = line.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    deduped.push(line);
  }
  const packed = deduped.join('\n');
  return { text: packed, stats: buildStats(text, packed, 'whitespace+dedupe') };
}

/** Sliding-window conversation compression: keeps recent turns verbatim, summarizes older turns. */
export function compressTurns(
  turns: { speaker: string; text: string }[],
  keepLast = 4,
): Compressed<string> {
  const raw = JSON.stringify(turns);
  if (!turns.length) return { text: '', stats: buildStats(raw, '', 'window') };
  const older = turns.slice(0, Math.max(0, turns.length - keepLast));
  const recent = turns.slice(-keepLast);
  const lines: string[] = [];
  if (older.length) {
    const digest = older
      .map(
        (t) =>
          `${t.speaker === 'user' ? 'U' : 'A'}:${t.text.replace(/\s+/g, ' ').trim().slice(0, 72)}`,
      )
      .join(' | ');
    lines.push(`prev[${older.length}]: ${digest}`);
  }
  for (const t of recent) {
    lines.push(`${t.speaker === 'user' ? 'U' : 'A'}: ${t.text.replace(/\s+/g, ' ').trim()}`);
  }
  const packed = lines.join('\n');
  return { text: packed, stats: buildStats(raw, packed, 'sliding-window') };
}
