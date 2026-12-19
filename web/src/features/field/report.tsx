import { useRef, useState } from 'react';
import { ArrowRight, ChevronLeft, Loader2, PenLine, RotateCcw } from 'lucide-react';
import { useWorkbench } from '@/client/session';
import type { Extraction, IngestInput } from '@/contracts/http';
import { emptyFacts, type Facts } from '@/contracts/events';
import { assetTypeLabel } from '@/rules/common';
import { Button } from '@/ui/primitives/button';
import { Dialog } from '@/ui/primitives/dialog';
import { Capture } from './capture';
import { localDuration } from './duration';
import { FactsEditor, makeDraft, type Draft } from './facts';
import { pieceName } from './labels';
import styles from './work-order.module.css';

const SAMPLE_NOTES = [
  {
    label: 'Dylan · check board',
    text: 'Check the control board before leaving. The 23 November return already replaced the same board on this Kalda ice maker; confirm with dispatch before moving the part.',
  },
  {
    label: 'Yasmine · 61 min R404A (no part, no leak test)',
    text: 'Visit completed on the R404A unit. I worked 61 minutes on site. I did not replace any part and did not run a leak test.',
  },
] as const;

export function readingNotice({ facts, usage }: Extraction): string | null {
  if (usage === null) return 'Remote reading unavailable. Complete the work order manually.';
  const recognized =
    facts.intent !== 'unknown' ||
    facts.minutes !== null ||
    facts.chargeGrams !== null ||
    facts.completed !== null ||
    facts.leakTestDone !== null ||
    facts.parts.length > 0;
  return recognized ? null : 'No information recognized. Complete the work order manually.';
}

export function suggestedReading(text: string, remote?: Extraction) {
  const notice = remote && readingNotice(remote);
  if (remote && !notice) return { facts: remote.facts, notice: null };
  const facts = localDuration(text);
  if (facts) {
    const status = remote?.usage ? 'No facts confirmed remotely.' : 'Remote reading unavailable.';
    return { facts, notice: `${status} Duration detected on this device: please confirm.` };
  }
  return notice ? { facts: emptyFacts(), notice } : null;
}

type ReportProps = {
  another: boolean;
  calling: boolean;
  capturing: boolean;
  onBusy: (busy: boolean) => void;
  onDirty: (dirty: boolean) => void;
};
export function Report({ another, calling, capturing, onBusy, onDirty }: ReportProps) {
  const { job, parts, extract, confirm, capabilities, storage, ready, recordUsage } =
    useWorkbench();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [kind, setKind] = useState<IngestInput['inputKind']>('text');
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [reading, setReading] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const request = useRef(0);
  const [incomplete, setIncomplete] = useState(false);
  const hasMic = capabilities.voice || capabilities.transcribe;
  const showVoice = hasMic && !another && (!text || capturing);
  const part = parts.find((part) => part.ref === job.expectedPart);
  const check = job.priorReturns.length > 0;
  const examples = [
    ...(job.expectedPart ? [`Check the ${pieceName(part).toLowerCase()} before leaving.`] : []),
    ...(job.asset.gas
      ? [
          job.asset.chargeGrams === null
            ? 'Read the charge from the rating plate.'
            : 'Prepare a separate leak test.',
        ]
      : []),
    'Job completed, no part replaced.',
  ];
  function cancel() {
    request.current++;
    setReading(false);
  }
  function manual(overrideText?: string, overrideKind?: IngestInput['inputKind']) {
    const noteText = overrideText ?? text;
    const noteKind = overrideKind ?? kind;
    setNotice(null);
    setDraft(
      makeDraft({
        ...emptyFacts(),
        intent:
          noteKind === 'preset' && noteText === examples.at(-1)
            ? 'report'
            : check
              ? 'check'
              : 'unknown',
      }),
    );
  }
  function review(remote?: Extraction, overrideText?: string) {
    const suggestion = suggestedReading(overrideText ?? text, remote);
    if (!suggestion) return false;
    setNotice(suggestion.notice);
    setDraft(makeDraft(suggestion.facts));
    return true;
  }
  async function read(overrideText?: string, overrideKind?: IngestInput['inputKind']) {
    const noteText = overrideText ?? text;
    const noteKind = overrideKind ?? kind;
    setError(null);
    if (!capabilities.extract) {
      if (!review(undefined, noteText)) manual(noteText, noteKind);
      return;
    }
    const id = ++request.current;
    setReading(true);
    try {
      const result = await extract({
        jobId: job.id,
        inputKind: noteKind,
        text: noteText,
        stage: 'extract',
      });
      if (id === request.current) review(result, noteText);
    } catch {
      if (id === request.current && !review(undefined, noteText))
        setError('Could not extract facts automatically. Enter the details manually or try again.');
    } finally {
      if (id === request.current) setReading(false);
    }
  }
  async function save(confirmedFacts: Facts) {
    if (saving) return;
    setSaving(true);
    setError(null);
    try {
      await confirm({ jobId: job.id, inputKind: kind, stage: 'confirm', text, confirmedFacts });
      setOpen(false);
      setText('');
      onDirty(false);
      setKind('text');
      setIncomplete(false);
      setDraft(null);
    } catch {
      setError('Decision not saved. Your entry has been kept.');
    } finally {
      setSaving(false);
    }
  }
  function edit(value: string, next: IngestInput['inputKind']) {
    setText(value);
    onDirty(!!value.trim());
    // Editing a transcript must not turn it into a persistent text note.
    setKind(kind === 'voice' && next === 'text' && value.trim() ? 'voice' : next);
    if (next !== 'voice') setIncomplete(false);
    setError(null);
  }
  function clearNote() {
    cancel();
    setText('');
    setKind('text');
    setDraft(null);
    setError(null);
    setNotice(null);
    setIncomplete(false);
    onDirty(false);
  }
  function handleDictationDone(finalText: string) {
    const clean = finalText.trim();
    if (!clean) return;
    setText(clean);
    setKind('voice');
    setDraft(null);
    setError(null);
    setNotice(null);
    onDirty(true);
    setOpen(true);
    void read(clean, 'voice');
  }
  const valid = text.trim().length > 0 && text.length <= 2000;
  const action = text
    ? kind === 'voice'
      ? 'Review & confirm dictation'
      : 'Resume my note'
    : another
      ? 'New work order'
      : 'Type work order';
  const microphone = (
    <Capture
      blocked={calling}
      paired={!another}
      jobId={job.id}
      voice={!capabilities.transcribe && capabilities.voice}
      transcribe={capabilities.transcribe}
      openCapture={async (options) => {
        const { openCapture } = await import('@/client/live-audio');
        return openCapture({
          ...options,
          silent: true,
          onUsage: recordUsage,
          onError(message) {
            if (!options.signal.aborted && /incomplete dictation/i.test(message))
              setIncomplete(true);
            options.onError(message);
          },
        });
      }}
      onBusy={onBusy}
      onText={(transcript) => edit(transcript, 'voice')}
      onDone={handleDictationDone}
    />
  );
  const warning = incomplete && (
    <p role="alert" className="font-semibold text-copper">
      Incomplete dictation. Check the end of your note.
    </p>
  );
  const hasSavedDraft = Boolean(text.trim()) && !capturing && !open;
  return (
    <div className={showVoice ? styles.reportChoices : styles.report}>
      {showVoice && microphone}
      {!open && warning}
      {hasSavedDraft && (
        <div className={styles.draftBanner}>
          <div className="min-w-0 flex-1">
            <span className="bs-label text-copper">
              {kind === 'voice' ? 'Dictated note ready' : 'Draft note'}
            </span>
            <p className="mt-1 max-h-24 overflow-y-auto font-serif text-sm">{text}</p>
          </div>
          <Button type="button" variant="plain" className={styles.clearDraft} onClick={clearNote}>
            <RotateCcw size={15} aria-hidden />
            Discard
          </Button>
        </div>
      )}
      <Dialog
        title={draft ? 'Check work order' : reading ? 'Reading your dictation…' : action}
        description={`${job.clientName} · ${assetTypeLabel(job.asset.type)} ${job.asset.brand}`}
        open={open}
        locked={saving}
        onOpenChange={(value) => {
          if (!value) cancel();
          setOpen(value);
        }}
        trigger={
          <Button
            variant={hasSavedDraft ? 'primary' : 'secondary'}
            className={styles.write}
            disabled={!ready || capturing || calling}
          >
            <PenLine size={20} aria-hidden />
            {showVoice ? 'Type work order' : action}
          </Button>
        }
      >
        {warning}
        {!draft ? (
          <div className="grid gap-4">
            {another && hasMic && !reading && (!text || capturing) && microphone}
            <label className="font-semibold">
              My note
              <textarea
                className="bs-input mt-1 block resize-y font-normal"
                rows={4}
                value={text}
                maxLength={2000}
                onChange={(event) => edit(event.target.value, 'text')}
                disabled={reading || capturing}
                placeholder="What I found, what I did, or what needs checking…"
              />
            </label>
            {text.length > 1800 && (
              <p className={text.length > 2000 ? 'text-danger' : 'text-sm text-muted'}>
                {text.length} / 2,000 characters
                {text.length > 2000 ? ' · Shorten the note to continue.' : ''}
              </p>
            )}
            {!text.trim() ? (
              <div className="grid gap-4">
                <fieldset className="grid gap-2" disabled={reading || capturing}>
                  <legend className="text-sm font-semibold text-muted">Quick templates</legend>
                  <div className="flex flex-wrap gap-2">
                    {SAMPLE_NOTES.map((sample) => (
                      <Button
                        key={sample.label}
                        type="button"
                        variant="secondary"
                        className="min-h-10 px-3 py-1.5 text-left text-sm"
                        onClick={() => edit(sample.text, 'preset')}
                      >
                        {sample.label}
                      </Button>
                    ))}
                  </div>
                </fieldset>
                <fieldset className="grid" disabled={reading || capturing}>
                  <legend className="mb-2 text-sm font-semibold text-muted">
                    Examples to edit
                  </legend>
                  {examples.map((example) => (
                    <button
                      type="button"
                      key={example}
                      className="flex min-h-12 items-center justify-between gap-2 border-t border-line py-2 text-left hover:bg-carbon"
                      onClick={() => edit(example, 'preset')}
                    >
                      {example}
                      <ArrowRight aria-hidden size={18} />
                    </button>
                  ))}
                </fieldset>
              </div>
            ) : (
              kind === 'preset' && (
                <p className="text-sm text-copper">Example — review before confirming.</p>
              )
            )}
            {error && (
              <p role="alert" className="text-danger">
                {error}
              </p>
            )}
            {reading ? (
              <div className="flex items-center justify-between rounded border border-line bg-carbon px-3 py-2.5">
                <p role="status" className="inline-flex items-center gap-2 font-medium">
                  <Loader2 size={17} aria-hidden className="animate-spin text-copper" />
                  Extracting facts from your note…
                </p>
                <Button variant="secondary" onClick={cancel}>
                  Cancel
                </Button>
              </div>
            ) : (
              <>
                <Button disabled={!valid || capturing} onClick={() => void read()}>
                  {error
                    ? 'Try again'
                    : capabilities.extract
                      ? 'Review my note'
                      : 'Complete work order'}
                  <ArrowRight size={19} aria-hidden />
                </Button>
                {capabilities.extract && valid && !capturing && (
                  <Button
                    variant="plain"
                    onClick={() => {
                      setError(null);
                      manual();
                    }}
                  >
                    Enter details manually
                  </Button>
                )}
                {valid && !capturing && (
                  <Button variant="plain" onClick={clearNote}>
                    <RotateCcw size={15} aria-hidden />
                    Clear &amp; start over
                  </Button>
                )}
              </>
            )}
          </div>
        ) : (
          <>
            {notice && (
              <p role="alert" className="mb-3 font-semibold text-copper">
                {notice}
              </p>
            )}
            <p className="whitespace-pre-line border-l-2 border-copper pl-3">{text}</p>
            <Button
              variant="plain"
              className="mb-2"
              disabled={saving}
              onClick={() => {
                setDraft(null);
                setError(null);
              }}
            >
              <ChevronLeft aria-hidden size={18} />
              Edit my note
            </Button>
            <p className="mb-3 text-sm text-muted">
              Saved {storage === 'postgres' ? 'to the shared workspace' : 'on this device'} only.
              Nothing is sent or billed.
            </p>
            {kind === 'voice' && (
              <p className="mb-3 text-sm text-muted">
                Only the confirmed fields will be kept, not the dictated text.
              </p>
            )}
            <FactsEditor
              draft={draft}
              onChange={setDraft}
              knownChargeGrams={job.asset.chargeGrams}
              expectedPart={job.expectedPart}
              pending={saving}
              parts={parts}
              error={error}
              onConfirm={save}
            />
          </>
        )}
      </Dialog>
    </div>
  );
}
