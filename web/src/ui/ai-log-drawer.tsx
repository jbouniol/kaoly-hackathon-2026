'use client';

import type { Usage, UsageOperation } from '@/contracts/http';
import { Download, X } from 'lucide-react';
import { Dialog as Primitive } from 'radix-ui';
import { downloadJson } from '@/client/observation';
import { formatMicroEuro } from '@/rules/pricing';
import { Button } from './primitives/button';
import styles from './ai-log-drawer.module.css';

const OPERATION_LABELS: Record<UsageOperation, string> = {
  extract: 'Extract',
  voice: 'Live voice',
  transcribe: 'Transcribe',
  chat: 'Instant reply',
  summarize: 'Summary',
  email_preview: 'Email preview',
};

const timeFormat = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Paris',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});

const intFormat = new Intl.NumberFormat('en-GB');

function formatLatency(ms: number): string {
  return ms >= 1000 ? `${(ms / 1000).toFixed(2)} s` : `${Math.round(ms)} ms`;
}

function formatTime(iso?: string): string {
  if (!iso) return '—';
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '—' : timeFormat.format(date);
}

export function AiLogDrawer(props: {
  usage: Usage[];
  trigger?: React.ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}): React.JSX.Element {
  const { usage, trigger, open, onOpenChange } = props;

  const savedValues = usage
    .map((entry) => entry.savedPct)
    .filter((value): value is number => typeof value === 'number' && Number.isFinite(value));
  const avgSaved = savedValues.length
    ? Math.round(savedValues.reduce((sum, val) => sum + val, 0) / savedValues.length)
    : null;

  const costValues = usage
    .map((entry) => entry.costUsd)
    .filter((value): value is number => typeof value === 'number' && Number.isFinite(value));
  const totalUsd = costValues.length ? costValues.reduce((sum, val) => sum + val, 0) : null;

  const latencyValues = usage
    .map((entry) => entry.latencyMs)
    .filter((value): value is number => typeof value === 'number' && Number.isFinite(value));
  const avgLatency = latencyValues.length
    ? latencyValues.reduce((sum, val) => sum + val, 0) / latencyValues.length
    : null;

  const ordered = [...usage].sort((a, b) => {
    const ta = a.at ? Date.parse(a.at) : 0;
    const tb = b.at ? Date.parse(b.at) : 0;
    return tb - ta;
  });

  function handleExport() {
    downloadJson('brevane-simply-ai-log.json', {
      exportedAt: new Date().toISOString(),
      totals: {
        runs: usage.length,
        avgSavedPct: avgSaved,
        estimatedCostUsd: totalUsd,
        avgLatencyMs: avgLatency === null ? null : Math.round(avgLatency),
      },
      runs: ordered,
    });
  }

  return (
    <Primitive.Root open={open} onOpenChange={onOpenChange}>
      {trigger && <Primitive.Trigger asChild>{trigger}</Primitive.Trigger>}
      <Primitive.Portal>
        <Primitive.Overlay className={styles.overlay}>
          <Primitive.Content className={styles.sheet}>
            <div className={styles.top}>
              <Primitive.Title>AI activity &amp; token efficiency</Primitive.Title>
              <Primitive.Close asChild>
                <Button type="button" variant="plain" aria-label="Close">
                  <X size={20} aria-hidden />
                </Button>
              </Primitive.Close>
            </div>
            <Primitive.Description className="sr-only">
              Chronological log of AI requests, payload compression, latency, and estimated API cost
              in this session.
            </Primitive.Description>

            <div className={styles.summaryBand}>
              <div className={styles.kpis}>
                <div className={styles.kpi}>
                  <span className={styles.kpiLabel}>AI runs</span>
                  <strong className={styles.kpiValue}>{intFormat.format(usage.length)}</strong>
                </div>
                <div className={styles.kpi}>
                  <span className={styles.kpiLabel}>Tokens saved</span>
                  <strong className={styles.kpiValue}>
                    {avgSaved === null ? '—' : `avg −${avgSaved}%`}
                  </strong>
                </div>
                <div className={styles.kpi}>
                  <span className={styles.kpiLabel}>Est. API cost</span>
                  <strong className={styles.kpiValue}>
                    {usage.length === 0 ? '€0.00' : formatMicroEuro(totalUsd)}
                  </strong>
                </div>
                <div className={styles.kpi}>
                  <span className={styles.kpiLabel}>Avg latency</span>
                  <strong className={styles.kpiValue}>
                    {avgLatency === null ? '—' : formatLatency(avgLatency)}
                  </strong>
                </div>
              </div>
              <p className={styles.caption}>
                Algorithmic compression (prune + alias + tabular, sliding window, and video
                frame-diff) reduces context size before each call. API cost estimates are separate
                from the service fee.
              </p>
            </div>

            <div className={styles.body}>
              {ordered.length === 0 ? (
                <p className={styles.empty}>
                  No AI runs logged yet in this session. Call companion, ask in text, extract a
                  note, or generate a summary.
                </p>
              ) : (
                <ol className={styles.list}>
                  {ordered.map((run) => {
                    const status = run.status ?? 'ok';
                    const dotClass =
                      status === 'error'
                        ? styles.dotError
                        : status === 'fallback'
                          ? styles.dotFallback
                          : styles.dotOk;
                    const opLabel = run.operation ? OPERATION_LABELS[run.operation] : 'AI run';
                    const hasChars =
                      typeof run.rawChars === 'number' && typeof run.compressedChars === 'number';
                    const hasTokens =
                      typeof run.inputTokens === 'number' || typeof run.outputTokens === 'number';
                    const digest = run.inputHash ? run.inputHash.slice(0, 16) : null;
                    return (
                      <li key={run.id} className={styles.run}>
                        <div className={styles.runHeader}>
                          <span className={styles.runTitle}>
                            <span
                              className={`${styles.dot} ${dotClass}`}
                              aria-label={`Status: ${status}`}
                            />
                            {opLabel}
                            <span className={styles.model}>{run.model}</span>
                          </span>
                          <span className={styles.runTime}>
                            {formatTime(run.at)}
                            {typeof run.latencyMs === 'number'
                              ? ` · ${formatLatency(run.latencyMs)}`
                              : ''}
                          </span>
                        </div>

                        <div className={styles.metrics}>
                          {hasChars && (
                            <span>
                              {intFormat.format(run.rawChars!)} →{' '}
                              {intFormat.format(run.compressedChars!)} chars
                            </span>
                          )}
                          {typeof run.savedPct === 'number' && (
                            <span className={styles.saved}>−{Math.round(run.savedPct)}%</span>
                          )}
                          {hasTokens && (
                            <span>
                              {intFormat.format(run.inputTokens ?? 0)} in /{' '}
                              {intFormat.format(run.outputTokens ?? 0)} out
                              {run.cachedTokens
                                ? ` (${intFormat.format(run.cachedTokens)} cached)`
                                : ''}
                            </span>
                          )}
                          {run.seconds ? <span>{Math.round(run.seconds)} s audio</span> : null}
                          <span>{formatMicroEuro(run.costUsd)}</span>
                        </div>

                        {digest && (
                          <p className={styles.hash} title={run.inputHash ?? undefined}>
                            sha256:{digest}…
                          </p>
                        )}
                        {run.summary && <p className={styles.summaryText}>{run.summary}</p>}
                      </li>
                    );
                  })}
                </ol>
              )}
            </div>

            <div className={styles.footer}>
              <Button
                type="button"
                variant="secondary"
                onClick={handleExport}
                disabled={usage.length === 0}
              >
                <Download size={16} aria-hidden />
                Export AI log (JSON)
              </Button>
            </div>
          </Primitive.Content>
        </Primitive.Overlay>
      </Primitive.Portal>
    </Primitive.Root>
  );
}
