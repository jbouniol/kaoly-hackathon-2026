import { labeledSources } from './evidence';
import { useState } from 'react';
import { Check, Unlink, Link2 } from 'lucide-react';
import type { Workbench } from '@/contracts/workbench';
import type { Group } from '@/contracts/snapshot';
import type { Action, Candidate } from '@/contracts/events';
import { Button } from '@/ui/primitives/button';
import { Dialog } from '@/ui/primitives/dialog';
import { SourceDrawer } from '@/ui/source-drawer';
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
      title="Relier ces fiches clients ?"
      description="Confirmez uniquement l’identité de l’établissement. Les contrats et les factures restent distincts. Cette décision sera inscrite au journal des opérations."
      open={!!draft}
      locked={pending}
      onOpenChange={(open) => {
        if (pending) return;
        setError(false);
        setDraft(open ? { version: action.version, policy: work.policy.version } : undefined);
      }}
      trigger={
        <Button type="button" variant="secondary">
          <Link2 size={18} aria-hidden /> Vérifier le lien
        </Button>
      }
    >
      <div className="grid gap-3">
        <p>
          SIRET commun : <strong>{group.siret}</strong>
        </p>
        {group.members.map((member) => (
          <p key={member.id}>
            <strong>{member.branch}</strong> · {member.name}
          </p>
        ))}
        <SourceDrawer
          sources={labeledSources(candidate.sources)}
          label="Voir les lignes d’origine"
        />
        <label>
          Motif de validation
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
            Cette proposition a changé. Fermez puis vérifiez de nouveau les deux fiches.
          </p>
        ) : (
          error && (
            <p className="text-danger" role="alert">
              Décision non enregistrée. Vérifiez la connexion puis réessayez.
            </p>
          )
        )}
        <Button disabled={!reason.trim() || pending || changed} onClick={submit}>
          {pending ? 'Enregistrement…' : error ? 'Réessayer' : 'Confirmer le lien'}
        </Button>
        <Button disabled={pending} variant="plain" onClick={() => setDraft(undefined)}>
          Annuler
        </Button>
      </div>
    </Dialog>
  );
}

export function Crosswalk({ groups, work }: { groups: Group[]; work: Workbench }) {
  const [selected, setSelected] = useState('');
  const group = groups.find((g) => g.siret === selected) ?? groups[0];
  const { candidate, action, event, confirmed } = inspectLink(group, work);
  const rejected = action?.status === 'rejected';
  const canConfirm =
    candidate &&
    action &&
    group.members.length === 2 &&
    candidate.sources.length >= 2 &&
    (action.status === 'draft' || action.status === 'pending');
  const state = confirmed ? 'Lien confirmé' : rejected ? 'Lien refusé' : 'Lien à vérifier';
  const StatusIcon = confirmed ? Check : rejected ? Unlink : Link2;
  return (
    <section className={styles.crosswalk} aria-label="Rapprochement des fiches clients">
      <label className={styles.label} htmlFor="direction-link">
        Fichiers clients · {groups.length} SIRET communs aux deux agences
      </label>
      <select id="direction-link" value={group.siret} onChange={(e) => setSelected(e.target.value)}>
        {groups.map((g) => (
          <option key={g.siret} value={g.siret}>
            {g.members.map((m) => m.name).join(' / ')}
          </option>
        ))}
      </select>
      <div
        className={styles.link}
        data-state={confirmed ? 'confirmed' : rejected ? 'rejected' : 'pending'}
      >
        <svg aria-hidden="true" viewBox="0 0 600 56" preserveAspectRatio="none">
          <path d="M150 4 V18 Q150 40 172 40 H295 M450 4 V18 Q450 40 428 40 H305" />
          <circle cx="150" cy="4" r="3" />
          <circle cx="450" cy="4" r="3" />
        </svg>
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
      <p className={styles.small}>
        SIRET {group.siret} · Ni fusion des comptes, ni transfert de contrat.
      </p>
      {event && (
        <p>
          {event.reason} · {event.role} ·{' '}
          {new Date(event.at).toLocaleString('fr-FR', { timeZone: 'Europe/Paris' })}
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
          <SourceDrawer sources={labeledSources(candidate.sources)} label="Comparer les sources" />
        )}
      </div>
      {!canConfirm && !confirmed && !rejected && (
        <p className={styles.small}>
          {candidate?.blockers.join(' ') ||
            'Validation indisponible. Vérifier les deux fiches en agence.'}
        </p>
      )}
    </section>
  );
}
