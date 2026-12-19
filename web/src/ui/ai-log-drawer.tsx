'use client';

import { useState } from 'react';
import type { Usage, UsageOperation } from '@/contracts/http';
import { Check, Circle, Copy, Download, MessageSquareText, PhoneCall, X } from 'lucide-react';
import { Dialog as Primitive } from 'radix-ui';
import { useConversations, type ConversationRecord } from '@/client/conversations';
import { downloadJson } from '@/client/observation';
import { formatMicroEuro } from '@/rules/pricing';
import { Button } from './primitives/button';
import { Disclosure } from './primitives/controls';
import styles from './ai-log-drawer.module.css';

type DrawerTab = 'conversations' | 'activity';

const OPERATION_LABELS: Record<UsageOperation, string> = {
  extract: 'Note extraction',
  voice: 'Voice call',
  transcribe: 'Voice transcription',
  chat: 'Instant reply',
  summarize: 'Summary',
  email_preview: 'Email draft',
};

const ASSISTANT_LABELS: Record<UsageOperation, string> = {
  extract: 'Field assistant',
  voice: 'Voice companion',
  transcribe: 'Speech-to-text',
  chat: 'Field assistant',
  summarize: 'Briefing summary',
  email_preview: 'Email draft',
};

const MODE_LABELS: Record<ConversationRecord['mode'], string> = {
  live: 'Voice call',
  guided: 'Guided voice',
  text: 'Text chat',
};

const timeFormat = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Paris',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});

const shortTimeFormat = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Paris',
  hour: '2-digit',
  minute: '2-digit',
});

const intFormat = new Intl.NumberFormat('en-GB');

function formatLatency(ms: number): string {
  return ms >= 1000 ? `${(ms / 1000).toFixed(2)} s` : `${Math.round(ms)} ms`;
}

function formatDuration(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return mins > 0 ? `${mins}m ${secs.toString().padStart(2, '0')}s` : `${secs}s`;
}

function formatTime(iso?: string, withSeconds = true): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return (withSeconds ? timeFormat : shortTimeFormat).format(date);
}

function engineLabel(run: Usage): string {
  if (run.status === 'fallback') return 'Rule engine';
  const raw = (run.model ?? '').toLowerCase();
  if (raw.includes('rule') || raw.includes('deterministic') || raw.includes('local')) {
    return 'Rule engine';
  }
  if (run.operation) return ASSISTANT_LABELS[run.operation];
  return 'Assistant';
}

function formatTranscriptText(entry: ConversationRecord): string {
  const lines = [
    `${entry.clientName} — ${entry.equipment} · ${entry.branch}`,
    `${MODE_LABELS[entry.mode]} · ${formatTime(entry.at, false)}`,
  ];
  if (entry.headline) lines.push('', entry.headline);
  if (entry.turns.length > 0) {
    lines.push(
      '',
      ...entry.turns.map(
        (turn) => `${turn.speaker === 'user' ? 'You' : 'Companion'}: ${turn.text}`,
      ),
    );
  }
  if (entry.nextActions && entry.nextActions.length > 0) {
    lines.push('', 'To do next:', ...entry.nextActions.map((item) => `- ${item}`));
  }
  return lines.join('\n');
}

function ConversationCard({ entry }: { entry: ConversationRecord }) {
  const [copied, setCopied] = useState(false);
  const isVoice = entry.mode === 'live' || entry.mode === 'guided';
  const Icon = isVoice ? PhoneCall : MessageSquareText;
  const turnLabel = `${entry.turns.length} ${entry.turns.length === 1 ? 'message' : 'messages'}`;

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(formatTranscriptText(entry));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard optional in insecure contexts.
    }
  }

  return (
    <li className={styles.convo}>
      <div className={styles.convoHeader}>
        <span className={styles.convoIcon} aria-hidden>
          <Icon size={16} />
        </span>
        <div className={styles.convoHead}>
          <strong className={styles.convoTitle}>{entry.clientName}</strong>
          <p className={styles.convoMeta}>
            {entry.equipment} · {entry.branch}
          </p>
        </div>
        <span className={styles.runTime}>{formatTime(entry.at, false)}</span>
      </div>

      <div className={styles.convoTags}>
        <span className={styles.engine}>{MODE_LABELS[entry.mode]}</span>
        {typeof entry.durationSec === 'number' && <span>{formatDuration(entry.durationSec)}</span>}
        <span>{turnLabel}</span>
      </div>

      {entry.headline && <p className={styles.convoHeadline}>{entry.headline}</p>}

      {entry.nextActions && entry.nextActions.length > 0 && (
        <ul className={styles.nextList}>
          {entry.nextActions.slice(0, 4).map((item) => (
            <li key={item}>
              <Circle size={12} className="text-copper" aria-hidden />
              <span>{item}</span>
            </li>
          ))}
        </ul>
      )}

      <div className={styles.convoActions}>
        <div className={styles.threadWrap}>
          {entry.turns.length > 0 ? (
            <Disclosure summary={`Show transcript (${entry.turns.length})`}>
              <ol className={styles.thread}>
                {entry.turns.map((turn, index) => (
                  <li
                    key={`${turn.speaker}-${index}`}
                    className={turn.speaker === 'user' ? styles.turnUser : styles.turnGuide}
                  >
                    <span className={styles.turnSpeaker}>
                      {turn.speaker === 'user' ? 'You' : 'Companion'}
                    </span>
                    <p>{turn.text}</p>
                  </li>
                ))}
              </ol>
            </Disclosure>
          ) : (
            <span className={styles.runTime}>No transcript captured</span>
          )}
        </div>
        <Button type="button" variant="plain" className={styles.copyBtn} onClick={handleCopy}>
          {copied ? <Check size={14} aria-hidden /> : <Copy size={14} aria-hidden />}
          {copied ? 'Copied' : 'Copy'}
        </Button>
      </div>
    </li>
  );
}

export function AiLogDrawer(props: {
  usage: Usage[];
  trigger?: React.ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}): React.JSX.Element {
  const { usage, trigger, open, onOpenChange } = props;
  const conversations = useConversations();
  const [tab, setTab] = useState<DrawerTab>('conversations');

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

  const canExport = conversations.length > 0 || usage.length > 0;

  function handleExport() {
    downloadJson('brevane-simply-history.json', {
      exportedAt: new Date().toISOString(),
      totals: {
        conversations: conversations.length,
        runs: usage.length,
        avgSavedPct: avgSaved,
        estimatedCostUsd: totalUsd,
        avgLatencyMs: avgLatency === null ? null : Math.round(avgLatency),
      },
      conversations,
      activity: ordered.map(({ model: _model, ...rest }) => ({
        ...rest,
        engine: engineLabel({ ...rest, model: _model }),
      })),
    });
  }

  return (
    <Primitive.Root open={open} onOpenChange={onOpenChange}>
      {trigger && <Primitive.Trigger asChild>{trigger}</Primitive.Trigger>}
      <Primitive.Portal>
        <Primitive.Overlay className={styles.overlay}>
          <Primitive.Content className={styles.sheet}>
            <div className={styles.top}>
              <Primitive.Title>History &amp; activity</Primitive.Title>
              <Primitive.Close asChild>
                <Button type="button" variant="plain" aria-label="Close">
                  <X size={20} aria-hidden />
                </Button>
              </Primitive.Close>
            </div>
            <Primitive.Description className="sr-only">
              Session conversation history, recaps, context compression, response speed, and
              estimated usage cost.
            </Primitive.Description>

            <div className={styles.tabs} role="tablist" aria-label="History views">
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'conversations'}
                className={styles.tab}
                onClick={() => setTab('conversations')}
              >
                Conversations
                <span className={styles.tabCount}>{intFormat.format(conversations.length)}</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'activity'}
                className={styles.tab}
                onClick={() => setTab('activity')}
              >
                Activity
                <span className={styles.tabCount}>{intFormat.format(usage.length)}</span>
              </button>
            </div>

            {tab === 'activity' && (
              <div className={styles.summaryBand}>
                <div className={styles.kpis}>
                  <div className={styles.kpi}>
                    <span className={styles.kpiLabel}>Runs</span>
                    <strong className={styles.kpiValue}>{intFormat.format(usage.length)}</strong>
                  </div>
                  <div className={styles.kpi}>
                    <span className={styles.kpiLabel}>Context saved</span>
                    <strong className={styles.kpiValue}>
                      {avgSaved === null ? '—' : `avg −${avgSaved}%`}
                    </strong>
                  </div>
                  <div className={styles.kpi}>
                    <span className={styles.kpiLabel}>Est. cost</span>
                    <strong className={styles.kpiValue}>
                      {usage.length === 0 ? '€0.00' : formatMicroEuro(totalUsd)}
                    </strong>
                  </div>
                  <div className={styles.kpi}>
                    <span className={styles.kpiLabel}>Avg speed</span>
                    <strong className={styles.kpiValue}>
                      {avgLatency === null ? '—' : formatLatency(avgLatency)}
                    </strong>
                  </div>
                </div>
                <p className={styles.caption}>
                  Context is trimmed automatically before each request. Usage cost estimates are
                  informational and separate from the service agreement fee.
                </p>
              </div>
            )}

            <div className={styles.body}>
              {tab === 'conversations' ? (
                conversations.length === 0 ? (
                  <p className={styles.empty}>
                    No conversations yet. Open Call companion or Ask in text on any work order —
                    every exchange and recap is saved here for this session.
                  </p>
                ) : (
                  <ol className={styles.list}>
                    {conversations.map((entry) => (
                      <ConversationCard key={entry.id} entry={entry} />
                    ))}
                  </ol>
                )
              ) : ordered.length === 0 ? (
                <p className={styles.empty}>
                  No activity recorded yet in this session. Call companion, ask in text, extract a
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
                    const opLabel = run.operation ? OPERATION_LABELS[run.operation] : 'Request';
                    const badge = engineLabel(run);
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
                            {badge !== opLabel && <span className={styles.engine}>{badge}</span>}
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
                              {intFormat.format(run.outputTokens ?? 0)} out tokens
                              {run.cachedTokens
                                ? ` (${intFormat.format(run.cachedTokens)} cached)`
                                : ''}
                            </span>
                          )}
                          {run.seconds ? <span>{Math.round(run.seconds)} s audio</span> : null}
                          <span>{formatMicroEuro(run.costUsd)}</span>
                        </div>

                        {digest && (
                          <p
                            className={styles.hash}
                            title={
                              run.inputHash
                                ? `Input fingerprint: sha256:${run.inputHash}`
                                : undefined
                            }
                          >
                            Ref {digest.slice(0, 12)}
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
                disabled={!canExport}
              >
                <Download size={16} aria-hidden />
                Export history (JSON)
              </Button>
            </div>
          </Primitive.Content>
        </Primitive.Overlay>
      </Primitive.Portal>
    </Primitive.Root>
  );
}
