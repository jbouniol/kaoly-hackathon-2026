import { useMemo, useState } from 'react';
import { ChevronDown, SlidersHorizontal } from 'lucide-react';
import type { AuditEvent, Candidate } from '@/contracts/events';
import { initialPolicy, type Policy } from '@/contracts/policy';
import type { Workbench } from '@/contracts/workbench';
import { euros } from '@/rules/common';
import { isReplayEligible, replay } from '@/rules/governance';
import { Dialog } from '@/ui/primitives/dialog';
import { Button } from '@/ui/primitives/button';
import { amount, dateLabel, isClosed, type RecordItem } from './records';
import s from './operations.module.css';

const minimumDecisions = 5;

export function compareThresholds(events: AuditEvent[], activeCents: number) {
  const rows = replay(events);
  const total = Math.max(0, ...rows.map((row) => row.eligible));
  const current =
    activeCents === 0
      ? { eligible: 0, rejected: 0 }
      : rows.find((row) => row.thresholdCents === activeCents);
  const best = rows
    .filter((row) => row.eligible > 0 && row.rejected === 0)
    .sort((a, b) => b.eligible - a.eligible || a.thresholdCents - b.thresholdCents)[0];
  const sufficient = total >= minimumDecisions;
  const improves = best && current && (current.rejected > 0 || current.eligible < best.eligible);
  return {
    rows,
    total,
    sufficient,
    comparable: !!current,
    best,
    proposal: sufficient && improves ? best : undefined,
  };
}

export function ReplayPanel({
  events,
  current,
  onSelect,
}: {
  events: AuditEvent[];
  current: number;
  onSelect: (value: number) => void;
}) {
  const { rows, total, sufficient, comparable, best, proposal } = useMemo(
    () => compareThresholds(events, current),
    [events, current],
  );
  return (
    <section className={s.replay} aria-label="Rejeu des décisions">
      <h3>Rejouer les décisions</h3>
      <p>
        Relances comparables approuvées ou rejetées : <strong>{total}</strong>. Chaque dossier
        compte une fois.
      </p>
      {total > 0 && (
        <table>
          <caption>Simulation sans effet sur les décisions passées.</caption>
          <thead>
            <tr>
              <th scope="col">Sous</th>
              <th scope="col">Couverture</th>
              <th scope="col">Dont rejets</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.thresholdCents}>
                <th scope="row">{euros(row.thresholdCents)}</th>
                <td>
                  {row.eligible} / {total}
                </td>
                <td>{row.rejected}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {!sufficient ? (
        <p className={s.subtle}>
          Données insuffisantes. Il faut au moins {minimumDecisions} décisions comparables sous{' '}
          {euros(initialPolicy.autoCents)} TTC.
        </p>
      ) : !comparable ? (
        <p>Le seuil actuel ne figure pas parmi les seuils testés. Aucune recommandation.</p>
      ) : proposal ? (
        <>
          <p>
            Parmi les seuils testés, {euros(proposal.thresholdCents)} couvre {proposal.eligible}{' '}
            {proposal.eligible === 1 ? 'dossier' : 'dossiers'} sans inclure de rejet observé. Ce
            résultat ne garantit pas les prochains cas.
          </p>
          <Button
            type="button"
            variant="secondary"
            onClick={() => onSelect(proposal.thresholdCents)}
          >
            Essayer {euros(proposal.thresholdCents)}
          </Button>
        </>
      ) : (
        <p>
          {best
            ? 'Aucun seuil testé ne fait mieux que le réglage actuel.'
            : 'Aucun seuil testé ne couvre de dossier sans inclure de rejet.'}
        </p>
      )}
    </section>
  );
}

function Limit({
  label,
  value,
  min = 0,
  max,
  step,
  change,
}: {
  label: string;
  value: number;
  min?: number;
  max: number;
  step: number;
  change: (value: number) => void;
}) {
  return (
    <label className={s.limit}>
      <span>{label}</span>
      <strong>{euros(value)}</strong>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        aria-label={label}
        aria-valuetext={euros(value)}
        onChange={(event) => change(event.target.valueAsNumber)}
      />
      <span className={s.subtle}>{euros(min)}</span>
      <span className={s.subtle}>{euros(max)}</span>
    </label>
  );
}

function Preview({ candidate, limit }: { candidate: Candidate; limit: number }) {
  const allowed =
    isReplayEligible(candidate) && candidate.amountCents !== null && candidate.amountCents < limit;
  return (
    <p className={s.simulation} aria-live="polite">
      <strong>
        {candidate.title}
        {candidate.amountCents !== null && ` · ${amount(candidate.amountCents, candidate.basis)}`}
      </strong>
      {allowed
        ? 'Une tâche interne serait possible. Aucun message envoyé.'
        : 'Vérification humaine nécessaire.'}
    </p>
  );
}

export function Thresholds({ desk, item }: { desk: Workbench; item?: RecordItem }) {
  const { policy, events, capabilities, storage } = desk;
  const [draft, update] = useState<Policy>();
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState(false);
  const canShare = storage === 'postgres' && capabilities.liveInternal;
  const changed = draft && policy.version !== draft.version;
  const dirty =
    draft &&
    (draft.autoCents !== policy.autoCents ||
      draft.financeCents !== policy.financeCents ||
      draft.quoteCents !== policy.quoteCents ||
      draft.mode !== policy.mode);
  const preview =
    item?.candidate?.category === 'reminder' &&
    item.action &&
    !isClosed(item.action) &&
    item.action.status !== 'blocked'
      ? item.candidate
      : undefined;
  const last = events.find((event) => event.caseId === 'policy');
  async function save() {
    if (!draft || changed || !dirty || saving || (!canShare && draft.mode !== 'shadow')) return;
    setSaving(true);
    setFailure(false);
    try {
      await desk.setPolicy(draft);
      update(undefined);
    } catch {
      setFailure(true);
    } finally {
      setSaving(false);
    }
  }
  return (
    <Dialog
      title="Seuils de validation"
      description={
        canShare
          ? 'Ces réglages s’appliquent à tout l’espace partagé.'
          : 'Observation : vous testez les seuils sans créer de tâche ni contacter de client.'
      }
      open={!!draft}
      locked={saving}
      onOpenChange={(open) => {
        if (saving) return;
        setFailure(false);
        update(open ? { ...policy, mode: canShare ? policy.mode : 'shadow' } : undefined);
      }}
      trigger={
        <button className={s.link}>
          <SlidersHorizontal size={17} aria-hidden />
          Seuils et simulation
        </button>
      }
    >
      {draft && (
        <form
          className={s.thresholds}
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          <fieldset disabled={saving}>
            <Limit
              label="Relance sous ce montant TTC"
              max={initialPolicy.autoCents}
              value={draft.autoCents}
              step={2500}
              change={(autoCents) => update({ ...draft, autoCents })}
            />
            <p className={s.subtle}>
              Uniquement les factures échues, sans litige ni doute sur l’établissement. Le total
              doit être strictement inférieur au seuil.
            </p>
            {preview && <Preview candidate={preview} limit={draft.autoCents} />}
            {canShare && (
              <label className={s.mode}>
                <input
                  type="checkbox"
                  checked={draft.mode === 'live_internal'}
                  onChange={(e) =>
                    update({ ...draft, mode: e.target.checked ? 'live_internal' : 'shadow' })
                  }
                />
                Autoriser les tâches de relance internes, sans envoi au client.
              </label>
            )}
            <details className={s.details}>
              <summary>
                Finances et devis
                <ChevronDown size={16} aria-hidden />
              </summary>
              <Limit
                label="Visa financier au-delà de (TTC)"
                min={initialPolicy.autoCents}
                max={initialPolicy.financeCents}
                value={draft.financeCents}
                step={5000}
                change={(financeCents) => update({ ...draft, financeCents })}
              />
              <Limit
                label="Visa de la direction au-delà de (HT)"
                max={initialPolicy.quoteCents}
                value={draft.quoteCents}
                step={50000}
                change={(quoteCents) => update({ ...draft, quoteCents })}
              />
              <p className={s.subtle}>
                Litige : visa financier obligatoire. Investissement supérieur à 10 000 € : visa de
                Me Dorval, sans fractionnement.
              </p>
            </details>
          </fieldset>
          {changed && <p role="alert">Les seuils ont changé. Fermez puis rouvrez ce panneau.</p>}
          {failure && !changed && (
            <p role="alert">Réglages non enregistrés. Vérifiez la connexion et réessayez.</p>
          )}
          {last && (
            <p className={s.subtle}>
              {last.label} · {dateLabel(last.at)}
              <br />
              {last.reason}
            </p>
          )}
          <ReplayPanel
            events={events}
            current={policy.autoCents}
            onSelect={(autoCents) => {
              if (!saving) update({ ...draft, autoCents });
            }}
          />
          {dirty && (
            <div className="sticky bottom-0 bg-paper py-2">
              <Button className="w-full" disabled={saving || changed}>
                {saving ? 'Enregistrement…' : failure ? 'Réessayer' : 'Enregistrer les seuils'}
              </Button>
            </div>
          )}
        </form>
      )}
    </Dialog>
  );
}
