'use client';

import { useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import {
  ArrowUpRight,
  Building2,
  Calendar,
  Check,
  ChevronDown,
  CirclePlay,
  Mail,
  RotateCcw,
  ShieldCheck,
  X,
} from 'lucide-react';
import { Dialog as Primitive } from 'radix-ui';
import { useConversations } from '@/client/conversations';
import type { Action, AuditEvent } from '@/contracts/events';
import type { Job } from '@/contracts/snapshot';
import { Button } from './primitives/button';
import styles from './profile-drawer.module.css';

export type ProfileId = 'evan' | 'jonathan' | 'dylan' | 'yasmine';

export type StaffProfile = {
  id: ProfileId;
  initials: string;
  firstName: string;
  fullName: string;
  role: string;
  scopeLabel: 'Field' | 'Operations' | 'Management';
  department: string;
  branch: string;
  since?: string;
  email: string;
  route: '/' | '/operations' | '/direction';
  routeLabel: string;
  defaultJobId?: string;
  techName?: string;
  tone: 'ink' | 'copper' | 'success';
  permissions: string[];
};

export const STAFF_PROFILES: readonly StaffProfile[] = [
  {
    id: 'evan',
    initials: 'EB',
    firstName: 'Evan',
    fullName: 'Evan Budd',
    role: 'Chief executive officer',
    scopeLabel: 'Management',
    department: 'Executive leadership',
    branch: 'Gennevilliers · Paris',
    email: 'evan.budd@brevane-demo.invalid',
    route: '/direction',
    routeLabel: 'Open Management',
    tone: 'ink',
    permissions: [
      'Full Paris & Lyon executive visibility',
      'Autonomous spend up to €10,000 excl. VAT',
      'Confirm SIRET links & export safeguard brief',
    ],
  },
  {
    id: 'jonathan',
    initials: 'JB',
    firstName: 'Jonathan',
    fullName: 'Jonathan Bouniol',
    role: 'Operations director',
    scopeLabel: 'Operations',
    department: 'Operations & Dispatch',
    branch: 'Gennevilliers · Paris',
    email: 'jonathan.bouniol@brevane-demo.invalid',
    route: '/operations',
    routeLabel: 'Open Operations',
    tone: 'copper',
    permissions: [
      'Approve or hold field, billing, and warranty cases',
      'Tune approval thresholds and replay policies',
      'Export timestamped review logs',
    ],
  },
  {
    id: 'dylan',
    initials: 'DD',
    firstName: 'Dylan',
    fullName: 'Dylan Deschamps',
    role: 'Refrigeration technician',
    scopeLabel: 'Field',
    department: 'Technical · Confirmed',
    branch: 'Vénissieux · Lyon',
    since: 'Since June 2013',
    email: 'dylan.deschamps@brevane-demo.invalid',
    route: '/',
    routeLabel: 'Open Field view',
    defaultJobId: 'PLAN-2026-0001',
    techName: 'Dylan Deschamps',
    tone: 'ink',
    permissions: [
      'Voice companion & live text assistance',
      'Dictate and confirm field visit notes',
      'No direct write to EBP or accounting',
    ],
  },
  {
    id: 'yasmine',
    initials: 'YJ',
    firstName: 'Yasmine',
    fullName: 'Yasmine Julien',
    role: 'Refrigeration technician',
    scopeLabel: 'Field',
    department: 'Technical · Confirmed',
    branch: 'Gennevilliers · Paris',
    since: 'Since January 2002',
    email: 'yasmine.julien@brevane-demo.invalid',
    route: '/',
    routeLabel: 'Open Field view',
    defaultJobId: 'PLAN-2026-0157',
    techName: 'Yasmine Julien',
    tone: 'success',
    permissions: [
      'Voice companion & live text assistance',
      'Record F-Gas checks and replacement parts',
      'No direct write to Sage 100 or Sellsy',
    ],
  },
] as const;

const STORAGE_KEY = 'brevane:profile';
const CHANGE_EVENT = 'brevane:profile-change';

function isProfileId(value: string | null): value is ProfileId {
  return value === 'evan' || value === 'jonathan' || value === 'dylan' || value === 'yasmine';
}

function readStoredProfileId(): ProfileId | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    return isProfileId(raw) ? raw : null;
  } catch {
    return null;
  }
}

function writeStoredProfileId(id: ProfileId) {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(STORAGE_KEY, id);
  } catch {
    // Ignore storage failures in private browsing modes.
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

export function clearStoredProfile(): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore storage failures in private browsing modes.
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

function subscribeProfile(callback: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  window.addEventListener(CHANGE_EVENT, callback);
  return () => window.removeEventListener(CHANGE_EVENT, callback);
}

const getServerProfile = (): ProfileId | null => null;

function defaultForPath(path: string): ProfileId {
  if (path === '/operations') return 'jonathan';
  if (path === '/direction' || path === '/demo') return 'evan';
  return 'dylan';
}

const intFormat = new Intl.NumberFormat('en-GB');

export function ProfileMenu(props: {
  path: string;
  shared: boolean;
  jobs: Job[];
  actions: Action[];
  events: AuditEvent[];
  currentJobId?: string;
  onSelectJob?: (id: string) => void;
  onResetSession?: () => void;
  compact?: boolean;
}): React.JSX.Element {
  const {
    path,
    shared,
    jobs,
    actions,
    events,
    currentJobId,
    onSelectJob,
    onResetSession,
    compact,
  } = props;
  const [open, setOpen] = useState(false);
  const storedId = useSyncExternalStore(subscribeProfile, readStoredProfileId, getServerProfile);
  const conversations = useConversations();

  const activeId = storedId ?? defaultForPath(path);
  const profile = STAFF_PROFILES.find((item) => item.id === activeId) ?? STAFF_PROFILES[0];

  const stats = (() => {
    if (profile.techName) {
      const own = jobs.filter((item) => item.techName === profile.techName);
      const urgentOrWaiting = own.filter(
        (item) => item.priority === 'P1' || item.status === 'en_attente_piece',
      ).length;
      return [
        { label: 'This week', value: intFormat.format(own.length) },
        { label: 'P1 / waiting', value: intFormat.format(urgentOrWaiting) },
        { label: 'Chats saved', value: intFormat.format(conversations.length) },
      ];
    }
    if (profile.id === 'jonathan') {
      const toReview = actions.filter(
        (item) => item.status === 'pending' || item.status === 'blocked',
      ).length;
      const decisions = events.filter((item) => Boolean(item.decision)).length;
      return [
        { label: 'To review', value: intFormat.format(toReview) },
        { label: 'Decisions', value: intFormat.format(decisions) },
        { label: 'Chats saved', value: intFormat.format(conversations.length) },
      ];
    }
    return [
      { label: 'Weekly jobs', value: intFormat.format(jobs.length) },
      { label: 'Active staff', value: '150' },
      { label: 'Direct cap', value: '€10k' },
    ];
  })();

  function chooseProfile(next: StaffProfile) {
    writeStoredProfileId(next.id);
    if (next.defaultJobId && onSelectJob) {
      onSelectJob(next.defaultJobId);
    }
    setOpen(false);
  }

  const needsJobSwitch = Boolean(
    profile.defaultJobId && currentJobId && profile.defaultJobId !== currentJobId,
  );

  return (
    <Primitive.Root open={open} onOpenChange={setOpen}>
      <Primitive.Trigger asChild>
        <button
          type="button"
          className={compact ? styles.triggerCompact : styles.trigger}
          aria-label={`Profile: ${profile.fullName}`}
        >
          <span className={styles.avatarSm} data-tone={profile.tone} aria-hidden>
            {profile.initials}
          </span>
          {!compact && (
            <>
              <span className={styles.triggerName}>{profile.firstName}</span>
              <ChevronDown size={14} className={styles.chevron} aria-hidden />
            </>
          )}
        </button>
      </Primitive.Trigger>

      <Primitive.Portal>
        <Primitive.Overlay className={styles.overlay}>
          <Primitive.Content className={styles.sheet}>
            <div className={styles.top}>
              <Primitive.Title>Profile</Primitive.Title>
              <Primitive.Close asChild>
                <Button type="button" variant="plain" aria-label="Close">
                  <X size={20} aria-hidden />
                </Button>
              </Primitive.Close>
            </div>
            <Primitive.Description className="sr-only">
              Active Brévane Froid &amp; Cuisine profile details, permissions, and quick role
              switcher.
            </Primitive.Description>

            <div className={styles.body}>
              <section className={styles.hero}>
                <span className={styles.avatarLg} data-tone={profile.tone} aria-hidden>
                  {profile.initials}
                </span>
                <div className={styles.heroText}>
                  <span className={styles.scopeBadge}>{profile.scopeLabel}</span>
                  <h3>{profile.fullName}</h3>
                  <p className={styles.role}>{profile.role}</p>
                </div>
              </section>

              <dl className={styles.metaList}>
                <div className={styles.metaRow}>
                  <dt>
                    <Building2 size={15} aria-hidden />
                    Branch
                  </dt>
                  <dd>
                    {profile.branch} · {profile.department}
                  </dd>
                </div>
                {profile.since && (
                  <div className={styles.metaRow}>
                    <dt>
                      <Calendar size={15} aria-hidden />
                      Tenure
                    </dt>
                    <dd>{profile.since}</dd>
                  </div>
                )}
                <div className={styles.metaRow}>
                  <dt>
                    <Mail size={15} aria-hidden />
                    Email
                  </dt>
                  <dd>{profile.email}</dd>
                </div>
                <div className={styles.metaRow}>
                  <dt>
                    <ShieldCheck size={15} aria-hidden />
                    Hosting
                  </dt>
                  <dd>{shared ? 'Paris (EU) · synced workspace' : 'This device only'}</dd>
                </div>
              </dl>

              <div className={styles.stats}>
                {stats.map((item) => (
                  <div key={item.label} className={styles.stat}>
                    <span className={styles.statLabel}>{item.label}</span>
                    <strong className={styles.statValue}>{item.value}</strong>
                  </div>
                ))}
              </div>

              {(path !== profile.route || needsJobSwitch) && (
                <Link
                  href={profile.route}
                  className={styles.openView}
                  onClick={() => {
                    if (profile.defaultJobId && onSelectJob) {
                      onSelectJob(profile.defaultJobId);
                    }
                    setOpen(false);
                  }}
                >
                  <span>
                    {path !== profile.route
                      ? profile.routeLabel
                      : `Open ${profile.firstName}’s job`}
                  </span>
                  <ArrowUpRight size={17} aria-hidden />
                </Link>
              )}

              <section className={styles.section}>
                <h4 className={styles.sectionLabel}>Access scope</h4>
                <ul className={styles.perms}>
                  {profile.permissions.map((item) => (
                    <li key={item}>
                      <Check size={15} className="text-success" aria-hidden />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </section>

              <section className={styles.section}>
                <h4 className={styles.sectionLabel}>Connected systems</h4>
                <ul className={styles.systems}>
                  <li>
                    <span>Sellsy CRM · Paris</span>
                    <span className={styles.systemStatus}>
                      <span className={styles.statusDot} aria-hidden />
                      Read-only sync
                    </span>
                  </li>
                  <li>
                    <span>Sage 100 · Paris</span>
                    <span className={styles.systemStatus}>
                      <span className={styles.statusDot} aria-hidden />
                      Read-only sync
                    </span>
                  </li>
                  <li>
                    <span>EBP · Lyon</span>
                    <span className={styles.systemStatus}>
                      <span className={styles.statusDot} aria-hidden />
                      Read-only sync
                    </span>
                  </li>
                </ul>
              </section>

              <section className={styles.section}>
                <h4 className={styles.sectionLabel}>Switch profile</h4>
                <p className={styles.sectionHint}>
                  Switch active workstation profile across Brévane sites.
                </p>
                <ul className={styles.switcher}>
                  {STAFF_PROFILES.map((item) => {
                    const isActive = item.id === profile.id;
                    const content = (
                      <>
                        <span className={styles.avatarMd} data-tone={item.tone} aria-hidden>
                          {item.initials}
                        </span>
                        <span className={styles.switchBody}>
                          <strong>{item.fullName}</strong>
                          <span>
                            {item.role} · {item.branch.split(' · ')[1]}
                          </span>
                        </span>
                        {isActive ? (
                          <Check size={17} className={styles.activeCheck} aria-label="Active" />
                        ) : (
                          <span className={styles.switchScope}>{item.scopeLabel}</span>
                        )}
                      </>
                    );

                    return (
                      <li key={item.id}>
                        {item.route !== path ? (
                          <Link
                            href={item.route}
                            className={styles.switchItem}
                            aria-current={isActive ? 'true' : undefined}
                            onClick={() => chooseProfile(item)}
                          >
                            {content}
                          </Link>
                        ) : (
                          <button
                            type="button"
                            className={styles.switchItem}
                            aria-current={isActive ? 'true' : undefined}
                            onClick={() => chooseProfile(item)}
                          >
                            {content}
                          </button>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </section>
            </div>

            <div className={styles.footer}>
              <Link href="/demo" className={styles.footerLink} onClick={() => setOpen(false)}>
                <CirclePlay size={16} aria-hidden />
                Guided tour
              </Link>
              {onResetSession && (
                <Button
                  type="button"
                  variant="plain"
                  className={styles.resetBtn}
                  onClick={() => {
                    clearStoredProfile();
                    setOpen(false);
                    onResetSession();
                  }}
                >
                  <RotateCcw size={15} aria-hidden />
                  Reset workspace
                </Button>
              )}
            </div>
          </Primitive.Content>
        </Primitive.Overlay>
      </Primitive.Portal>
    </Primitive.Root>
  );
}
