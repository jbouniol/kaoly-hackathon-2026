import { useMemo, useState } from 'react';
import { Check, ChevronsUpDown, Link2, Unlink } from 'lucide-react';
import type { Workbench } from '@/contracts/workbench';
import type { Group } from '@/contracts/snapshot';
import type { Action, Candidate } from '@/contracts/events';
import { Button } from '@/ui/primitives/button';
import { Dialog } from '@/ui/primitives/dialog';
import { SearchPicker, type SearchOption } from '@/ui/primitives/search-picker';
import { SourceDrawer } from '@/ui/source-drawer';
import { labeledSources } from './evidence';
import styles from './direction.module.css';

export function intersiteGroups(groups: Group[]) {
  return groups.filter(
    ({ siret, members }) =>
      /^\d{14}$/.test(siret) &&
      members.some((m) => m.branch === 'Gennevilliers') &&
      members.some((m) => m.branch === 'Vénissieux'),
  );
}

export function inspectLink(
  group: Group,
  work: Pick<Workbench, 'actions' | 'candidates' | 'events'>,
) {
  const candidate = work.candidates.find(
    (c) => c.category === 'crosswalk' && c.entityRef === group.siret,
  );
  const action =
    candidate && work.actions.find((a) => a.kind === 'crosswalk' && a.caseId === candidate.id);
  const event =
    action &&
    work.events
      .filter((e) => e.caseId === action.caseId && e.actionId === action.id && e.decision)
      .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))[0];
  const confirmed =
    (action?.status === 'approved' || action?.status === 'applied_internal') &&
    event?.decision === 'approve';
  return { candidate, action, event, confirmed };
}

function LinkReview({
  work,
  group,
  action,
  candidate,
}: {
  work: Workbench;
  group: Group;
  action: Action;
  candidate: Candidate;
}) {
  const [draft, setDraft] = useState<{ version: number; policy: number }>();
  const [reason, setReason] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(false);
  const changed =
    draft && (action.version !== draft.version || draft.policy !== work.policy.version);
  async function submit() {
    if (!draft || changed || pending || !reason.trim()) return;
    setError(false);
    setPending(true);
    try {
      await work.review(action, {
        actionId: action.id,
        decision: 'approve',
        expectedVersion: draft.version,
        policyVersion: draft.policy,
        reason: reason.trim(),
      });
      setDraft(undefined);
      setReason('');
    } catch {
      setError(true);
    } finally {
      setPending(false);
    }
  }
  return (
    <Dialog
      title="Link these customer records?"
      description="Confirm only that both records refer to the same site. Contracts and invoices stay separate. The decision will appear in the operations log."
      open={!!draft}
      locked={pending}
      onOpenChange={(open) => {
        if (pending) return;
        setError(false);
        setDraft(open ? { version: action.version, policy: work.policy.version } : undefined);
      }}
      trigger={
        <Button type="button" variant="secondary">
          <Link2 size={18} aria-hidden /> Review match
        </Button>
      }
    >
      <div className="grid gap-3">
        <p>
          Shared SIRET: <strong>{group.siret}</strong>
        </p>
        {group.members.map((member) => (
          <p key={member.id}>
            <strong>{member.branch}</strong> · {member.name}
          </p>
        ))}
        <SourceDrawer sources={labeledSources(candidate.sources)} label="View source rows" />
        <label>
          Reason for approval
          <textarea
            required
            className="bs-input mt-1"
            value={reason}
            maxLength={500}
            rows={2}
            onChange={(event) => setReason(event.target.value)}
            disabled={pending}
          />
        </label>
        {changed ? (
          <p className="text-danger" role="alert">
            This match has changed. Close this window and review both records again.
          </p>
        ) : (
          error && (
            <p className="text-danger" role="alert">
              Decision not saved. Check your connection and try again.
            </p>
          )
        )}
        <Button disabled={!reason.trim() || pending || changed} onClick={submit}>
          {pending ? 'Saving…' : error ? 'Try again' : 'Confirm match'}
        </Button>
        <Button disabled={pending} variant="plain" onClick={() => setDraft(undefined)}>
          Cancel
        </Button>
      </div>
    </Dialog>
  );
}

export function Crosswalk({ groups, work }: { groups: Group[]; work: Workbench }) {
  const [selected, setSelected] = useState('');
  const group = groups.find((g) => g.siret === selected) ?? groups[0];
  const options = useMemo<SearchOption[]>(
    () =>
      groups
        .map((g) => {
          const label = g.members.map((m) => m.name).join(' / ');
          const info = inspectLink(g, work);
          return {
            value: g.siret,
            label,
            subtitle: `SIRET ${g.siret} · ${g.members.length} records`,
            badge: info.confirmed
              ? 'Linked'
              : info.action?.status === 'rejected'
                ? 'Rejected'
                : undefined,
            searchText: `${g.siret} ${label} ${g.members.map((m) => m.branch).join(' ')}`,
          };
        })
        .sort((a, b) => a.label.localeCompare(b.label, 'fr', { sensitivity: 'base' })),
    [groups, work],
  );
  const { candidate, action, event, confirmed } = inspectLink(group, work);
  const rejected = action?.status === 'rejected';
  const canConfirm =
    candidate &&
    action &&
    group.members.length === 2 &&
    candidate.sources.length >= 2 &&
    (action.status === 'draft' || action.status === 'pending');
  const state = confirmed ? 'Match confirmed' : rejected ? 'Match rejected' : 'Match to review';
  const StatusIcon = confirmed ? Check : rejected ? Unlink : Link2;
  const currentLabel = group.members.map((m) => m.name).join(' / ');
  return (
    <section className={styles.crosswalk} aria-label="Match customer records">
      <span className={styles.label} id="direction-link-label">
        Customer records · {groups.length} SIRET numbers shared by both branches
      </span>
      <SearchPicker
        title="Select a shared SIRET"
        description="Search by customer name or 14-digit SIRET number."
        placeholder={`Search ${groups.length} shared SIRET records…`}
        emptyText="No matching SIRET found."
        options={options}
        sortLabel="A → Z"
        value={group.siret}
        onSelect={setSelected}
        trigger={
          <button
            type="button"
            id="direction-link"
            aria-labelledby="direction-link-label"
            className={`${styles.pickerTrigger} ${styles.crosswalkPicker}`}
          >
            <span className={styles.pickerText}>
              <strong>{currentLabel}</strong>
              <span className={styles.small}>SIRET {group.siret}</span>
            </span>
            <ChevronsUpDown size={18} aria-hidden />
          </button>
        }
      />
      <div
        className={styles.link}
        data-state={confirmed ? 'confirmed' : rejected ? 'rejected' : 'pending'}
      >
        <div className={styles.linkGraphic} aria-hidden="true">
          <svg viewBox="0 0 600 56" preserveAspectRatio="none">
            <path
              vectorEffect="non-scaling-stroke"
              d="M150 4 V18 Q150 40 172 40 H295 M450 4 V18 Q450 40 428 40 H305"
            />
          </svg>
          <span className={styles.linkDotLeft} />
          <span className={styles.linkDotRight} />
        </div>
        {(['Gennevilliers', 'Vénissieux'] as const).map((branch) => (
          <p className={styles.member} key={branch}>
            <span>{branch}</span>
            {group.members
              .filter((m) => m.branch === branch)
              .map((m) => m.name)
              .join(' / ')}
          </p>
        ))}
        <strong role="status">
          <StatusIcon aria-hidden size={18} />
          {state}
        </strong>
      </div>
      <p className={styles.small}>SIRET {group.siret} · No account merger or contract transfer.</p>
      {event && (
        <p>
          {event.reason} · {event.role} ·{' '}
          {new Date(event.at).toLocaleString('en-GB', { timeZone: 'Europe/Paris' })}
        </p>
      )}
      <div className={styles.actions}>
        {candidate && action && canConfirm && (
          <LinkReview
            key={group.siret}
            work={work}
            group={group}
            candidate={candidate}
            action={action}
          />
        )}
        {candidate && (
          <SourceDrawer sources={labeledSources(candidate.sources)} label="Compare sources" />
        )}
      </div>
      {!canConfirm && !confirmed && !rejected && (
        <p className={styles.small}>
          {candidate?.blockers.join(' ') ||
            'Approval unavailable. Check both records at the branch.'}
        </p>
      )}
    </section>
  );
}
