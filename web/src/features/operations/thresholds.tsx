import { useId, useMemo, useState } from 'react';
import { ChevronDown, SlidersHorizontal } from 'lucide-react';
import type { AuditEvent, Candidate } from '@/contracts/events';
import { initialPolicy, type Policy } from '@/contracts/policy';
import type { Workbench } from '@/contracts/workbench';
import { euros } from '@/rules/common';
import { isReplayEligible, replay } from '@/rules/governance';
import { Dialog } from '@/ui/primitives/dialog';
import { Button } from '@/ui/primitives/button';
import { Slider, Switch } from '@/ui/primitives/controls';
import { amount, dateLabel, isClosed, type RecordItem } from './records';
import s from './operations.module.css';

export const minimumDecisions = 3;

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
    <section className={s.replay} aria-label="Decision replay">
      <h3>Replay decisions</h3>
      <p>
        Comparable follow-ups approved or rejected: <strong>{total}</strong>. Each case counts once.
      </p>
      {total > 0 && (
        <table>
          <caption>This simulation does not change past decisions.</caption>
          <thead>
            <tr>
              <th scope="col">Below</th>
              <th scope="col">Coverage</th>
              <th scope="col">Of which rejected</th>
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
        <div className={s.replayProgress} aria-live="polite">
          <div className={s.replayProgressHead}>
            <span>
              {total} / {minimumDecisions} comparable decisions recorded
            </span>
          </div>
          <div
            className={s.progressTrack}
            role="progressbar"
            aria-valuenow={total}
            aria-valuemin={0}
            aria-valuemax={minimumDecisions}
            aria-label="Replay readiness"
          >
            <span
              className={s.progressFill}
              style={{ width: `${Math.min(100, (total / minimumDecisions) * 100)}%` }}
            />
          </div>
          <p className={s.subtle}>
            Not enough data. Replay requires at least {minimumDecisions} comparable decisions below{' '}
            {euros(initialPolicy.autoCents)} incl. VAT.
          </p>
        </div>
      ) : !comparable ? (
        <p>The current threshold was not tested. No recommendation available.</p>
      ) : proposal ? (
        <>
          <p>
            A threshold of {euros(proposal.thresholdCents)} would have covered {proposal.eligible}{' '}
            {proposal.eligible === 1 ? 'case' : 'cases'} without including any rejected follow-ups.
            Future outcomes may differ.
          </p>
          <Button
            type="button"
            variant="secondary"
            onClick={() => onSelect(proposal.thresholdCents)}
          >
            Try {euros(proposal.thresholdCents)}
          </Button>
        </>
      ) : (
        <p>
          {best
            ? 'No threshold tested improves on the current setting.'
            : 'Every threshold that covered a case also included a rejected follow-up.'}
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
  disabled,
  change,
}: {
  label: string;
  value: number;
  min?: number;
  max: number;
  step: number;
  disabled?: boolean;
  change: (value: number) => void;
}) {
  const id = useId();
  return (
    <div className={s.limit}>
      <label htmlFor={id}>{label}</label>
      <strong>{euros(value)}</strong>
      <div className={s.sliderWrap}>
        <Slider
          id={id}
          ariaLabel={label}
          min={min}
          max={max}
          step={step}
          value={value}
          disabled={disabled}
          onValueChange={change}
        />
      </div>
      <span className={s.subtle}>{euros(min)}</span>
      <span className={s.subtle}>{euros(max)}</span>
    </div>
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
      {allowed ? 'An internal task would be allowed. No message sent.' : 'Human review required.'}
    </p>
  );
}

export function Thresholds({
  desk,
  item,
  defaultOpen = false,
}: {
  desk: Workbench;
  item?: RecordItem;
  defaultOpen?: boolean;
}) {
  const { policy, events, capabilities, storage } = desk;
  const canShare = storage === 'postgres' && capabilities.liveInternal;
  const modeId = useId();
  const [draft, update] = useState<Policy | undefined>(() =>
    defaultOpen ? { ...policy, mode: canShare ? policy.mode : 'shadow' } : undefined,
  );
  const [openedFromDefault, setOpenedFromDefault] = useState(defaultOpen);
  if (defaultOpen && !openedFromDefault) {
    setOpenedFromDefault(true);
    update((current) => current ?? { ...policy, mode: canShare ? policy.mode : 'shadow' });
  }
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState(false);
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
      title="Approval thresholds"
      description={
        canShare
          ? 'These settings apply to the whole shared workspace.'
          : 'Observation mode: test thresholds without creating tasks or contacting customers.'
      }
      open={!!draft}
      locked={saving}
      onOpenChange={(open) => {
        if (saving) return;
        setFailure(false);
        update(open ? { ...policy, mode: canShare ? policy.mode : 'shadow' } : undefined);
      }}
      trigger={
        <button type="button" className={s.link}>
          <SlidersHorizontal size={17} aria-hidden />
          Thresholds &amp; replay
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
              label="Follow up below this amount (incl. VAT)"
              max={initialPolicy.autoCents}
              value={draft.autoCents}
              step={2500}
              disabled={saving}
              change={(autoCents) => update({ ...draft, autoCents })}
            />
            <p className={s.subtle}>
              Only overdue, undisputed invoices for a verified customer site qualify. The total must
              be strictly below the threshold.
            </p>
            {preview && <Preview candidate={preview} limit={draft.autoCents} />}
            {canShare && (
              <div className={s.mode}>
                <Switch
                  id={modeId}
                  checked={draft.mode === 'live_internal'}
                  disabled={saving}
                  ariaLabel="Allow internal follow-up tasks without contacting customers"
                  onCheckedChange={(checked) =>
                    update({ ...draft, mode: checked ? 'live_internal' : 'shadow' })
                  }
                />
                <label htmlFor={modeId}>
                  Allow internal follow-up tasks without contacting customers.
                </label>
              </div>
            )}
            <details className={s.details}>
              <summary>
                Finance and quotes
                <ChevronDown size={16} aria-hidden />
              </summary>
              <Limit
                label="Finance approval above (incl. VAT)"
                min={initialPolicy.autoCents}
                max={initialPolicy.financeCents}
                value={draft.financeCents}
                step={5000}
                disabled={saving}
                change={(financeCents) => update({ ...draft, financeCents })}
              />
              <Limit
                label="Management approval above (excl. VAT)"
                max={initialPolicy.quoteCents}
                value={draft.quoteCents}
                step={50000}
                disabled={saving}
                change={(quoteCents) => update({ ...draft, quoteCents })}
              />
              <p className={s.subtle}>
                Disputes require Finance approval. Investments above €10,000 require approval from
                the court-appointed administrator, Claire Dorval. Do not split purchases.
              </p>
            </details>
          </fieldset>
          {changed && <p role="alert">Thresholds have changed. Close and reopen this panel.</p>}
          {failure && !changed && (
            <p role="alert">Settings not saved. Check your connection and try again.</p>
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
                {saving ? 'Saving…' : failure ? 'Try again' : 'Save thresholds'}
              </Button>
            </div>
          )}
        </form>
      )}
    </Dialog>
  );
}
