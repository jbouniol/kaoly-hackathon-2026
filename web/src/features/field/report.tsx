import { useRef, useState } from 'react';
import { ChevronLeft, PenLine, ArrowRight } from 'lucide-react';
import { useWorkbench } from '@/client/session';
import type { Extraction, IngestInput } from '@/contracts/http';
import { emptyFacts, type Facts } from '@/contracts/events';
import { Button } from '@/ui/primitives/button';
import { Dialog } from '@/ui/primitives/dialog';
import { Capture } from './capture';
import { localDuration } from './duration';
import { FactsEditor, makeDraft, type Draft } from './facts';
import { pieceName } from './labels';
import styles from './work-order.module.css';

export function readingNotice({ facts, usage }: Extraction): string | null {
  if (usage === null) return 'Lecture indisponible. Complétez le bon à la main.';
  const recognized =
    facts.intent !== 'unknown' ||
    facts.minutes !== null ||
    facts.chargeGrams !== null ||
    facts.completed !== null ||
    facts.leakTestDone !== null ||
    facts.parts.length > 0;
  return recognized ? null : 'Aucune information reconnue. Complétez le bon à la main.';
}

export function suggestedReading(text: string, remote?: Extraction) {
  const notice = remote && readingNotice(remote);
  if (remote && !notice) return { facts: remote.facts, notice: null };
  const facts = localDuration(text);
  if (facts) {
    const status = remote?.usage
      ? 'Aucun fait confirmé à distance.'
      : 'Relecture distante indisponible.';
    return { facts, notice: `${status} Durée repérée sur cet appareil : à confirmer.` };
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
    ...(job.expectedPart ? [`Vérifier la ${pieceName(part).toLowerCase()} avant le départ.`] : []),
    ...(job.asset.gas
      ? [
          job.asset.chargeGrams === null
            ? 'Relever la charge sur la plaque.'
            : 'Préparer un contrôle d’étanchéité séparé.',
        ]
      : []),
    'Intervention terminée, sans pièce remplacée.',
  ];
  function cancel() {
    request.current++;
    setReading(false);
  }
  function manual() {
    setNotice(null);
    setDraft(
      makeDraft({
        ...emptyFacts(),
        intent:
          kind === 'preset' && text === examples.at(-1) ? 'report' : check ? 'check' : 'unknown',
      }),
    );
  }
  function review(remote?: Extraction) {
    const suggestion = suggestedReading(text, remote);
    if (!suggestion) return false;
    setNotice(suggestion.notice);
    setDraft(makeDraft(suggestion.facts));
    return true;
  }
  async function read() {
    setError(null);
    if (!capabilities.extract) {
      if (!review()) manual();
      return;
    }
    const id = ++request.current;
    setReading(true);
    try {
      const result = await extract({ jobId: job.id, inputKind: kind, text, stage: 'extract' });
      if (id === request.current) review(result);
    } catch {
      if (id === request.current && !review())
        setError('Lecture indisponible. Complétez les informations à la main ou réessayez.');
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
      setError('Décision non enregistrée. Votre saisie est conservée.');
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
  const valid = text.trim().length > 0 && text.length <= 2000;
  const action = text
    ? kind === 'voice'
      ? 'Relire ma dictée'
      : 'Reprendre ma note'
    : another
      ? 'Nouveau bon'
      : 'Saisir mon bon';
  const microphone = (
    <Capture
      blocked={calling}
      paired={!another}
      jobId={job.id}
      voice={capabilities.voice}
      transcribe={capabilities.transcribe}
      openCapture={async (options) => {
        const { openCapture } = await import('@/client/live-audio');
        return openCapture({
          ...options,
          onUsage: recordUsage,
          onError(message) {
            if (!options.signal.aborted && /dictée incomplète/i.test(message)) setIncomplete(true);
            options.onError(message);
          },
        });
      }}
      onBusy={onBusy}
      onText={(transcript) => edit(transcript, 'voice')}
    />
  );
  const warning = incomplete && (
    <p role="alert" className="font-semibold text-copper">
      Dictée incomplète. Vérifiez la fin de votre note.
    </p>
  );
  return (
    <div className={showVoice ? styles.reportChoices : styles.report}>
      {showVoice && microphone}
      {!open && warning}
      {kind === 'voice' && text && !open && (
        <p className="max-h-28 overflow-y-auto border-l-2 border-copper pl-3 font-serif">{text}</p>
      )}
      <Dialog
        title={draft ? 'Vérifier mon bon' : action}
        description={`${job.clientName} · ${job.asset.type} ${job.asset.brand}`}
        open={open}
        locked={saving}
        onOpenChange={(value) => {
          if (!value) cancel();
          setOpen(value);
        }}
        trigger={
          <Button
            variant="secondary"
            className={styles.write}
            disabled={!ready || capturing || calling}
          >
            <PenLine size={20} aria-hidden />
            {showVoice ? 'Essayer sans micro' : action}
          </Button>
        }
      >
        {warning}
        {!draft ? (
          <div className="grid gap-4">
            {another && hasMic && !reading && (!text || capturing) && microphone}
            <label className="font-semibold">
              Ma note
              <textarea
                className="bs-input mt-1 block resize-y font-normal"
                rows={4}
                value={text}
                maxLength={2000}
                onChange={(event) => edit(event.target.value, 'text')}
                disabled={reading || capturing}
                placeholder="Ce que j’ai constaté, ce que j’ai fait ou ce qu’il faut vérifier…"
              />
            </label>
            {text.length > 1800 && (
              <p className={text.length > 2000 ? 'text-danger' : 'text-sm text-muted'}>
                {text.length} / 2 000 caractères
                {text.length > 2000 ? ' · Raccourcissez la note pour continuer.' : ''}
              </p>
            )}
            {!text.trim() ? (
              <fieldset className="grid" disabled={reading || capturing}>
                <legend className="mb-2 text-sm font-semibold text-muted">
                  Exemples à modifier
                </legend>
                {examples.map((example) => (
                  <button
                    key={example}
                    className="flex min-h-12 items-center justify-between gap-2 border-t border-line py-2 text-left hover:bg-carbon"
                    onClick={() => edit(example, 'preset')}
                  >
                    {example}
                    <ArrowRight aria-hidden size={18} />
                  </button>
                ))}
              </fieldset>
            ) : (
              kind === 'preset' && (
                <p className="text-sm text-copper">Exemple à vérifier avant confirmation.</p>
              )
            )}
            {error && (
              <p role="alert" className="text-danger">
                {error}
              </p>
            )}
            {reading ? (
              <div className="flex items-center justify-between">
                <p role="status">Lecture du bon…</p>
                <Button variant="secondary" onClick={cancel}>
                  Annuler
                </Button>
              </div>
            ) : (
              <>
                <Button disabled={!valid || capturing} onClick={read}>
                  {error
                    ? 'Réessayer'
                    : capabilities.extract
                      ? 'Relire mon bon'
                      : 'Compléter mon bon'}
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
                    Saisir les détails à la main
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
              Corriger ma note
            </Button>
            <p className="mb-3 text-sm text-muted">
              Enregistrement {storage === 'postgres' ? 'dans l’espace partagé' : 'sur cet appareil'}{' '}
              uniquement. Aucun envoi, aucune facturation.
            </p>
            {kind === 'voice' && (
              <p className="mb-3 text-sm text-muted">
                Seuls les champs confirmés seront conservés, pas le texte de la dictée.
              </p>
            )}
            <FactsEditor
              draft={draft}
              onChange={setDraft}
              knownChargeGrams={job.asset.chargeGrams}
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
