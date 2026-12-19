'use client';

import { useEffect, useRef, useState } from 'react';
import { Check, CircleCheck, Copy, Info, Mail, Pencil, RefreshCw, Send, X } from 'lucide-react';
import { Dialog as Primitive } from 'radix-ui';
import type { SummarizeInput, SummaryDraft } from '@/contracts/http';
import { useWorkbench } from '@/client/session';
import { assetTypeLabel, shortDate } from '@/rules/common';
import { Button } from './primitives/button';
import styles from './summary-email.module.css';

type Audience = SummarizeInput['audience'];

type SummaryBodyProps = {
  scope: 'job' | 'executive' | 'call';
  jobId?: string;
  defaultAudience: Audience;
  transcript?: { speaker: 'user' | 'guide'; text: string }[];
};

const AUDIENCES: { id: Audience; label: string; email: string }[] = [
  { id: 'dispatch', label: 'Dispatch', email: 'dispatch@brevane-demo.invalid' },
  { id: 'finance', label: 'Finance (CFO)', email: 'cfo@brevane-demo.invalid' },
  { id: 'ceo', label: 'CEO', email: 'ceo@brevane-demo.invalid' },
  {
    id: 'safeguard',
    label: 'Me Claire Dorval (Safeguard)',
    email: 'safeguard@brevane-demo.invalid',
  },
];

const DEFAULT_EMAILS = new Set(AUDIENCES.map((item) => item.email));

function defaultRecipient(audience: Audience): string {
  return AUDIENCES.find((item) => item.id === audience)?.email ?? AUDIENCES[0].email;
}

function audienceLabel(audience: Audience): string {
  return AUDIENCES.find((item) => item.id === audience)?.label ?? 'Dispatch';
}

function SummaryEmailBody({ scope, jobId, defaultAudience, transcript }: SummaryBodyProps) {
  const { summarize, job, jobs = [], cases = [], events = [] } = useWorkbench();

  const [audience, setAudience] = useState<Audience>(defaultAudience);
  const [recipient, setRecipient] = useState(() => defaultRecipient(defaultAudience));
  const [draft, setDraft] = useState<SummaryDraft | null>(null);
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [editing, setEditing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [dispatchRef, setDispatchRef] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requestSeq = useRef(0);

  function buildFallback(targetAudience: Audience): SummaryDraft {
    const activeJob = (jobId ? jobs.find((item) => item.id === jobId) : undefined) ?? job;
    const decisionsCount = events.filter((event) => Boolean(event.decision)).length;
    const now = new Date().toISOString();

    if (scope === 'executive') {
      const headline = `Brévane Simply safeguard update for ${audienceLabel(targetAudience)}`;
      const bullets = [
        `${cases.length} confirmed field ${cases.length === 1 ? 'case' : 'cases'} logged in this session.`,
        `${decisionsCount} human ${decisionsCount === 1 ? 'decision' : 'decisions'} recorded in the audit trail.`,
        'All proposed billing, warranty, and compliance actions remain gated by approval thresholds.',
      ];
      const nextActions = [
        'Review open approval items in Operations before closing the weekly billing window.',
        'Export the timestamped audit log for safeguard reporting.',
      ];
      const risks = [
        'Unbilled Lyon visits risk the 6-week accounting cutoff if left unreviewed.',
        'Synthetic sandbox preview: verify figures against live accounting before external dispatch.',
      ];
      const plainText = [
        'Hello,',
        '',
        headline,
        '',
        'Key points:',
        ...bullets.map((line) => `- ${line}`),
        '',
        'Next actions:',
        ...nextActions.map((line) => `- ${line}`),
        '',
        'Risks to watch:',
        ...risks.map((line) => `- ${line}`),
        '',
        'Best regards,',
        'Brévane Simply',
      ].join('\n');
      return {
        subject: `[Brévane Simply] ${audienceLabel(targetAudience)} summary`,
        audience: targetAudience,
        headline,
        bullets,
        nextActions,
        risks,
        plainText,
        source: 'deterministic',
        generatedAt: now,
        usage: null,
      };
    }

    const client = activeJob?.clientName ?? 'Scheduled customer';
    const tech = activeJob?.techName ?? 'Assigned technician';
    const branch =
      activeJob?.branch === 'Vénissieux' ? 'Lyon (Vénissieux)' : 'Paris (Gennevilliers)';
    const equipment = activeJob
      ? `${assetTypeLabel(activeJob.asset.type)} ${activeJob.asset.brand} ${activeJob.asset.model}`.trim()
      : 'Refrigeration equipment';
    const headline =
      scope === 'call'
        ? `Voice companion recap for ${client} (${tech})`
        : `Work order brief for ${client} — ${shortDate(activeJob?.date ?? '2026-12-01')}`;

    const transcriptSnippets =
      transcript && transcript.length > 0
        ? transcript
            .slice(-4)
            .map((turn) => `${turn.speaker === 'user' ? 'Technician' : 'Companion'}: ${turn.text}`)
        : [];

    const bullets = [
      `Site: ${client} · Branch: ${branch} · Technician: ${tech}.`,
      `Equipment: ${equipment}${activeJob?.asset.gas ? ` (${activeJob.asset.gas})` : ''}.`,
      activeJob?.contract
        ? `Contract: ${activeJob.contract.tier} (${activeJob.contract.status}).`
        : 'Contract: Out of contract (standard 2026 rates apply).',
      ...transcriptSnippets,
    ];
    const nextActions = [
      'Confirm technician facts on site before issuing any invoice or quote draft.',
      'Validate approval thresholds in Operations if any out-of-contract charge applies.',
    ];
    const risks =
      activeJob?.contract?.status === 'échu non renouvelé'
        ? ['Maintenance contract is expired and awaiting explicit renewal.']
        : ['Confirm nameplate refrigerant charge and prior visit history before closing.'];
    const plainText = [
      'Hello,',
      '',
      headline,
      '',
      'Key points:',
      ...bullets.map((line) => `- ${line}`),
      '',
      'Next actions:',
      ...nextActions.map((line) => `- ${line}`),
      '',
      'Risks:',
      ...risks.map((line) => `- ${line}`),
      '',
      'Best regards,',
      'Brévane Simply',
    ].join('\n');

    return {
      subject: `[Brévane Simply] ${scope === 'call' ? 'Call recap' : 'Work order'} · ${client}`,
      audience: targetAudience,
      headline,
      bullets,
      nextActions,
      risks,
      plainText,
      source: 'deterministic',
      generatedAt: now,
      usage: null,
    };
  }

  async function runGenerate(targetAudience: Audience, seq: number) {
    try {
      const result = summarize
        ? await summarize({
            scope,
            jobId,
            audience: targetAudience,
            transcript: transcript?.slice(-40),
          })
        : buildFallback(targetAudience);
      if (seq !== requestSeq.current) return;
      setDraft(result);
      setSubject(result.subject);
      setMessage(result.plainText);
    } catch {
      if (seq !== requestSeq.current) return;
      const fallback = buildFallback(targetAudience);
      setDraft(fallback);
      setSubject(fallback.subject);
      setMessage(fallback.plainText);
      setError('Live summary unavailable — showing deterministic rules draft.');
    } finally {
      if (seq === requestSeq.current) setLoading(false);
    }
  }

  function triggerGenerate(targetAudience: Audience) {
    const seq = ++requestSeq.current;
    setLoading(true);
    setError(null);
    setDispatchRef(null);
    void runGenerate(targetAudience, seq);
  }

  useEffect(() => {
    const seq = ++requestSeq.current;
    void runGenerate(defaultAudience, seq);
    return () => {
      requestSeq.current += 1;
    };
    // Run once on modal open; explicit changes go through triggerGenerate.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function handleAudienceChange(next: Audience) {
    setAudience(next);
    if (DEFAULT_EMAILS.has(recipient.trim()) || !recipient.trim()) {
      setRecipient(defaultRecipient(next));
    }
    triggerGenerate(next);
  }

  async function handleSendSandbox() {
    const cleanRecipient = recipient.trim();
    const cleanSubject = subject.trim();
    if (sending) return;
    if (cleanRecipient.length < 3 || cleanRecipient.length > 120) {
      setError('Enter a recipient between 3 and 120 characters.');
      return;
    }
    if (cleanSubject.length < 1 || cleanSubject.length > 200) {
      setError('Enter a subject between 1 and 200 characters.');
      return;
    }
    setSending(true);
    setError(null);
    try {
      const result = summarize
        ? await summarize({
            scope,
            jobId,
            audience,
            recordDispatch: { recipient: cleanRecipient, subject: cleanSubject },
          })
        : null;
      const ref = result?.dispatchId ?? `SBX-${Date.now().toString(36).slice(-6).toUpperCase()}`;
      setDispatchRef(ref);
    } catch {
      setError('Could not log the sandbox dispatch right now. Check the connection and try again.');
    } finally {
      setSending(false);
    }
  }

  async function handleCopy() {
    const payload = `To: ${recipient}\nSubject: ${subject}\n\n${message}`;
    try {
      await navigator.clipboard.writeText(payload);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setError('Could not copy automatically. Select the message in edit view.');
    }
  }

  const mailtoHref = `mailto:${encodeURIComponent(recipient.trim())}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(message)}`;
  const savedPct =
    typeof draft?.usage?.savedPct === 'number' ? Math.round(draft.usage.savedPct) : null;

  return (
    <>
      <div className={styles.audienceGroup} role="group" aria-label="Target audience">
        {AUDIENCES.map((item) => (
          <button
            key={item.id}
            type="button"
            aria-pressed={audience === item.id}
            className={styles.audienceBtn}
            onClick={() => handleAudienceChange(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>

      <div className={styles.metaBar}>
        <div className={styles.metaLeft}>
          {draft && !loading && (
            <span className={styles.sourceBadge}>
              {draft.source === 'model' ? 'Source: Gemini' : 'Source: Deterministic rules'}
            </span>
          )}
          {savedPct !== null && !loading && (
            <span className={styles.savedBadge}>−{savedPct}% context</span>
          )}
        </div>
        <div className={styles.metaActions}>
          <Button
            type="button"
            variant="secondary"
            className={styles.smallBtn}
            disabled={loading || !draft}
            onClick={() => setEditing((prev) => !prev)}
          >
            <Pencil size={14} aria-hidden />
            {editing ? 'Preview' : 'Edit text'}
          </Button>
          <Button
            type="button"
            variant="plain"
            className={styles.smallBtn}
            disabled={loading}
            onClick={() => triggerGenerate(audience)}
          >
            <RefreshCw size={14} aria-hidden className={loading ? styles.spin : undefined} />
            Regenerate summary
          </Button>
        </div>
      </div>

      {error && (
        <p role="status" className="mb-3 text-sm text-copper">
          {error}
        </p>
      )}

      <div className={styles.fields}>
        <label className={styles.fieldLabel}>
          Recipient (sandbox)
          <input
            type="email"
            minLength={3}
            maxLength={120}
            className={`bs-input ${styles.fieldInput}`}
            value={recipient}
            onChange={(event) => setRecipient(event.target.value)}
          />
        </label>
      </div>

      {loading ? (
        <div className={styles.loadingBox} role="status" aria-busy="true">
          <span className="bs-skeleton h-5 w-3/4" />
          <span className="bs-skeleton h-4 w-full" />
          <span className="bs-skeleton h-4 w-5/6" />
          <span className="bs-skeleton h-4 w-2/3" />
          <span className="text-xs text-muted">Preparing briefing…</span>
        </div>
      ) : editing ? (
        <div className={styles.fields}>
          <label className={styles.fieldLabel}>
            Subject
            <input
              type="text"
              minLength={1}
              maxLength={200}
              className={`bs-input ${styles.fieldInput}`}
              value={subject}
              onChange={(event) => setSubject(event.target.value)}
            />
          </label>
          <label className={styles.fieldLabel}>
            Message
            <textarea
              rows={9}
              className={`bs-input ${styles.textarea}`}
              value={message}
              onChange={(event) => setMessage(event.target.value)}
            />
          </label>
        </div>
      ) : draft ? (
        <div className={styles.preview}>
          <div>
            <p className={styles.sectionTitle}>Subject</p>
            <p className="font-semibold">{subject}</p>
          </div>
          <p className={styles.headline}>{draft.headline}</p>
          {draft.bullets.length > 0 && (
            <div>
              <p className={styles.sectionTitle}>Key points</p>
              <ul className={styles.bullets}>
                {draft.bullets.map((line, index) => (
                  <li key={index}>{line}</li>
                ))}
              </ul>
            </div>
          )}
          {draft.nextActions.length > 0 && (
            <div>
              <p className={styles.sectionTitle}>Next actions</p>
              <ul className={styles.bullets}>
                {draft.nextActions.map((line, index) => (
                  <li key={index}>{line}</li>
                ))}
              </ul>
            </div>
          )}
          {draft.risks.length > 0 && (
            <div>
              <p className={`${styles.sectionTitle} ${styles.risksTitle}`}>Risks</p>
              <ul className={styles.bullets}>
                {draft.risks.map((line, index) => (
                  <li key={index}>{line}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      ) : null}

      <div className={styles.notice} role="note">
        <Info size={16} aria-hidden className="mt-0.5 shrink-0 text-copper" />
        <span>
          Sandbox preview — Brévane data is synthetic. No external email is sent automatically.
        </span>
      </div>

      {dispatchRef && (
        <div className={`${styles.receipt} bs-stamp`} role="status">
          <CircleCheck size={18} aria-hidden />
          <span>Sandbox dispatch logged · Ref {dispatchRef}</span>
        </div>
      )}

      <div className={styles.actions}>
        <Button
          type="button"
          className={styles.sendBtn}
          disabled={loading || sending || !subject.trim() || !recipient.trim()}
          aria-busy={sending || undefined}
          onClick={() => void handleSendSandbox()}
        >
          <Send size={16} aria-hidden />
          {sending ? 'Logging…' : 'Send email (sandbox)'}
        </Button>
        <a href={mailtoHref} className="bs-button bs-secondary">
          <Mail size={16} aria-hidden />
          Open in mail app
        </a>
        <Button
          type="button"
          variant="secondary"
          disabled={loading || !message}
          onClick={() => void handleCopy()}
        >
          {copied ? <Check size={16} aria-hidden /> : <Copy size={16} aria-hidden />}
          {copied ? 'Copied' : 'Copy email'}
        </Button>
      </div>
    </>
  );
}

export function SummaryEmailModal(props: {
  scope: 'job' | 'executive' | 'call';
  jobId?: string;
  defaultAudience?: 'dispatch' | 'finance' | 'ceo' | 'safeguard';
  transcript?: { speaker: 'user' | 'guide'; text: string }[];
  trigger: React.ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}): React.JSX.Element {
  const {
    scope,
    jobId,
    defaultAudience = 'dispatch',
    transcript,
    trigger,
    open: controlledOpen,
    onOpenChange,
  } = props;

  const [internalOpen, setInternalOpen] = useState(false);
  const isOpen = controlledOpen ?? internalOpen;

  function handleOpenChange(next: boolean) {
    if (controlledOpen === undefined) setInternalOpen(next);
    onOpenChange?.(next);
  }

  return (
    <Primitive.Root open={isOpen} onOpenChange={handleOpenChange}>
      <Primitive.Trigger asChild>{trigger}</Primitive.Trigger>
      {isOpen && (
        <Primitive.Portal>
          <Primitive.Overlay className="bs-overlay">
            <Primitive.Content className={`bs-dialog ${styles.dialog}`}>
              <div className="bs-dialog-top">
                <Primitive.Title>Summary &amp; email preview</Primitive.Title>
                <Primitive.Close asChild>
                  <Button type="button" variant="plain" aria-label="Close">
                    <X size={20} aria-hidden />
                  </Button>
                </Primitive.Close>
              </div>
              <Primitive.Description className="mb-3 text-sm text-muted">
                Tailor a briefing for the right stakeholder, inspect the generated text, or record a
                sandbox dispatch.
              </Primitive.Description>
              <SummaryEmailBody
                scope={scope}
                jobId={jobId}
                defaultAudience={defaultAudience}
                transcript={transcript}
              />
            </Primitive.Content>
          </Primitive.Overlay>
        </Primitive.Portal>
      )}
    </Primitive.Root>
  );
}
