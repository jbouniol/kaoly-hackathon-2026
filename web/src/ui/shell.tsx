'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  CirclePlay,
  Copy,
  History,
  Link2,
  MonitorSmartphone,
  RotateCcw,
  Search,
  Server,
} from 'lucide-react';
import { useConversations } from '@/client/conversations';
import { useWorkbench } from '@/client/session';
import { FloatingBuddy } from '@/features/demo/floating-buddy';
import { assetTypeLabel, DEMO_SCENARIOS, shortDate, sortJobs } from '@/rules/common';
import { AiLogDrawer } from './ai-log-drawer';
import { FlowStepper } from './flow-stepper';
import { ProfileMenu } from './profile-drawer';
import { Button } from './primitives/button';
import { Dialog } from './primitives/dialog';
import { QrCode } from './primitives/qr';
import { SearchPicker, type SearchOption } from './primitives/search-picker';
import styles from './shell.module.css';

const routes = [
  ['/', 'Field'],
  ['/operations', 'Operations'],
  ['/direction', 'Management'],
  ['/demo', 'Guided tour'],
] as const;

const PAIR_TTL_SECONDS = 120;

function formatCountdown(seconds: number): string {
  const clamped = Math.max(0, seconds);
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

function sanitizeCode(raw: string): string {
  return raw.replace(/\D/g, '').slice(0, 8);
}

function Pairing({ initialCode = '', onDone }: { initialCode?: string; onDone?: () => void }) {
  const { pair, resetSession } = useWorkbench();
  const [pending, setPending] = useState(false);
  const [issued, setIssued] = useState('');
  const [pairUrl, setPairUrl] = useState('');
  const [expiresAt, setExpiresAt] = useState<number | null>(null);
  const [remaining, setRemaining] = useState(PAIR_TTL_SECONDS);
  const [code, setCode] = useState(() => sanitizeCode(initialCode));
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState(false);
  const [expired, setExpired] = useState(false);
  const [joined, setJoined] = useState(false);

  useEffect(() => {
    if (!issued || !expiresAt) return;
    const timer = window.setInterval(() => {
      const left = Math.ceil((expiresAt - Date.now()) / 1000);
      if (left <= 0) {
        setIssued('');
        setPairUrl('');
        setExpiresAt(null);
        setRemaining(0);
        setExpired(true);
      } else {
        setRemaining(left);
      }
    }, 500);
    return () => window.clearInterval(timer);
  }, [issued, expiresAt]);

  async function submit(inputCode?: string) {
    if (pending) return;
    const cleaned = inputCode !== undefined ? sanitizeCode(inputCode) : undefined;
    if (cleaned !== undefined && cleaned.length !== 8) return;
    setPending(true);
    setError(false);
    setExpired(false);
    setIssued('');
    setPairUrl('');
    setExpiresAt(null);
    setCopied(false);
    try {
      const result = await pair(cleaned);
      if (cleaned) {
        setJoined(true);
      } else {
        setIssued(result);
        setRemaining(PAIR_TTL_SECONDS);
        setExpiresAt(Date.now() + PAIR_TTL_SECONDS * 1000);
        if (typeof window !== 'undefined') {
          setPairUrl(`${window.location.origin}/?p=${result}`);
        }
      }
    } catch {
      setError(true);
    } finally {
      setPending(false);
    }
  }

  async function copyIssued() {
    if (!issued) return;
    try {
      await navigator.clipboard.writeText(issued);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Ignore clipboard failures on insecure contexts.
    }
  }

  if (joined) {
    return (
      <div className="grid gap-4">
        <p className="font-semibold text-success" role="status">
          Device linked to the shared workspace.
        </p>
        <Button type="button" onClick={onDone}>
          Done
        </Button>
      </div>
    );
  }

  return (
    <div className="grid gap-4">
      <Button type="button" variant="secondary" onClick={() => void submit()} disabled={pending}>
        Create a code for this workspace
      </Button>
      {expired && (
        <p role="status" className="text-copper">
          Code expired. Create a new code.
        </p>
      )}
      {issued && (
        <div className={styles.pairIssued} role="status">
          <p className={styles.pairMeta}>
            One-time code · expires in <strong>{formatCountdown(remaining)}</strong>
          </p>
          <strong className={styles.pairCode}>
            {issued.length === 8 ? `${issued.slice(0, 4)} ${issued.slice(4)}` : issued}
          </strong>
          <Button type="button" variant="secondary" onClick={() => void copyIssued()}>
            {copied ? <Check size={16} aria-hidden /> : <Copy size={16} aria-hidden />}
            {copied ? 'Copied' : 'Copy code'}
          </Button>
          {pairUrl && <QrCode value={pairUrl} size={168} label="QR code to join this workspace" />}
        </div>
      )}
      <form
        className="grid gap-3 border-t border-line pt-4"
        onSubmit={(event) => {
          event.preventDefault();
          void submit(code);
        }}
      >
        <label>
          Code from the other device
          <input
            className="bs-input mt-1"
            name="code"
            autoComplete="one-time-code"
            placeholder="8 digits"
            inputMode="numeric"
            maxLength={16}
            value={code}
            onChange={(event) => setCode(sanitizeCode(event.target.value))}
            onPaste={(event) => {
              event.preventDefault();
              const pasted = event.clipboardData.getData('text');
              setCode(sanitizeCode(pasted));
            }}
          />
        </label>
        <p className="text-sm text-muted">
          You will leave this workspace to open the other device’s. Records will not be merged.
        </p>
        <Button type="submit" disabled={pending || code.length !== 8}>
          Join this workspace
        </Button>
      </form>
      {pending && <p role="status">Connecting…</p>}
      {error && (
        <p role="alert" className="text-danger">
          Could not connect. Check the code or create a new one.
        </p>
      )}
      {resetSession && (
        <div className={styles.pairReset}>
          <Button
            type="button"
            variant="plain"
            onClick={() => {
              resetSession();
              onDone?.();
            }}
          >
            <RotateCcw size={16} aria-hidden />
            Reset workspace
          </Button>
        </div>
      )}
    </div>
  );
}

export function Shell({ children }: { children: React.ReactNode }): React.JSX.Element {
  const {
    storage,
    ready,
    notice,
    policy,
    capabilities,
    usage = [],
    jobs = [],
    actions = [],
    events = [],
    job,
    selectJob,
    resetSession,
  } = useWorkbench();
  const path = usePathname();
  const shared = storage === 'postgres';
  const canPair = ready && shared && capabilities.pair;
  const Device = shared ? Server : MonitorSmartphone;

  const [menuOpen, setMenuOpen] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [pairOpen, setPairOpen] = useState(false);
  const [pairCode, setPairCode] = useState('');
  const brandLinkRef = useRef<HTMLAnchorElement>(null);
  const conversations = useConversations();
  const historyCount = conversations.length > 0 ? conversations.length : usage.length;

  const pendingPair = useRef(false);
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const incoming = params.get('p');
    if (incoming && /^\d{8}$/.test(incoming)) {
      params.delete('p');
      const nextSearch = params.toString();
      const nextUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}${window.location.hash}`;
      window.history.replaceState({}, '', nextUrl);
      pendingPair.current = true;
      queueMicrotask(() => setPairCode(incoming));
    }
  }, []);

  useEffect(() => {
    if (ready && pendingPair.current) {
      pendingPair.current = false;
      queueMicrotask(() => setPairOpen(true));
    }
  }, [ready]);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.defaultPrevented || path === '/') return;
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setSearchOpen((prev) => !prev);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [path]);

  const jobOptions = useMemo<SearchOption[]>(
    () =>
      sortJobs(jobs).map((item) => {
        const city = item.branch === 'Vénissieux' ? 'Lyon' : 'Paris';
        return {
          value: item.id,
          label: item.clientName,
          subtitle: `${item.techName} · ${city} · ${assetTypeLabel(item.asset.type)} ${item.asset.brand} · ${shortDate(item.date)} · ${item.slot}`,
          badge: item.priority,
          searchText: [
            item.branch,
            item.branch === 'Vénissieux' ? 'Venissieux Lyon' : 'Gennevilliers Paris IDF',
            item.asset.type,
            item.asset.model,
            item.type,
            item.status,
            item.slot,
          ].join(' '),
        };
      }),
    [jobs],
  );

  const shortcuts = useMemo(
    () => DEMO_SCENARIOS.map((item) => ({ value: item.jobId, label: item.label })),
    [],
  );

  function handleSelectJob(id: string) {
    selectJob?.(id);
    if (path !== '/') {
      brandLinkRef.current?.click();
    }
  }

  const statusText = !ready
    ? notice
      ? 'Workspace unavailable'
      : 'Opening workspace…'
    : `${shared && policy.mode === 'live_internal' ? 'Internal tracking' : 'Observation'} · ${shared ? 'shared workspace' : 'this device'}`;

  const links = routes.map(([href, label]) => (
    <Link
      key={href}
      href={href}
      aria-current={path === href ? 'page' : undefined}
      onClick={() => setMenuOpen(false)}
    >
      {href === '/demo' && <CirclePlay aria-hidden size={18} />}
      {label}
    </Link>
  ));

  return (
    <>
      <a className="bs-skip" href="#main-content">
        Skip to content
      </a>
      <header className={styles.header}>
        <div className={styles.row}>
          <Link ref={brandLinkRef} href="/" className={styles.brand}>
            <svg aria-hidden viewBox="0 0 34 32" width="32" height="30" fill="currentColor">
              <path d="M1 2h20c8 0 12 8 6 14 7 4 4 14-5 14H1l4-6h16a2.5 2.5 0 0 0 0-5H8l4-6h8a2.5 2.5 0 0 0 0-5H1Z" />
              <path d="M1 11h8L1 23Z" />
            </svg>
            <span>
              <strong>Brévane</strong> Simply
            </span>
          </Link>

          <nav className={styles.desktop} aria-label="Main navigation">
            {links}
          </nav>

          <div className={styles.mobileBar}>
            <Button
              type="button"
              variant="plain"
              className={styles.iconBtn}
              aria-label="Search scheduled work orders"
              onClick={() => setSearchOpen(true)}
            >
              <Search size={18} aria-hidden />
            </Button>
            <div className={styles.mobile}>
              <Dialog
                title="Switch view"
                description="The selected record stays open in other views."
                open={menuOpen}
                onOpenChange={setMenuOpen}
                trigger={
                  <Button type="button" variant="plain" className={styles.toolBtn}>
                    {routes.find(([href]) => path === href)?.[1] ?? 'Menu'}
                    <ChevronDown aria-hidden size={18} />
                  </Button>
                }
              >
                <nav className={styles.menu} aria-label="Main navigation">
                  {links}
                </nav>
                <div className={styles.menuActions}>
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => {
                      setMenuOpen(false);
                      setAiOpen(true);
                    }}
                  >
                    <History size={18} aria-hidden />
                    History{historyCount > 0 ? ` (${historyCount})` : ''}
                  </Button>
                  {resetSession && !canPair && (
                    <Button
                      type="button"
                      variant="plain"
                      onClick={() => {
                        resetSession();
                        setMenuOpen(false);
                      }}
                    >
                      <RotateCcw size={18} aria-hidden />
                      Reset workspace
                    </Button>
                  )}
                </div>
              </Dialog>
            </div>
            <ProfileMenu
              compact
              path={path}
              shared={shared}
              jobs={jobs}
              actions={actions}
              events={events}
              currentJobId={job?.id}
              onSelectJob={selectJob}
              onResetSession={resetSession}
            />
          </div>

          <div className={styles.utilities}>
            <span className="sr-only" role="status">
              {statusText}
            </span>
            {(!ready || !shared) && (
              <Link
                href="/operations?thresholds=1"
                className={styles.statusLink}
                title="Local browser mode — open thresholds in Operations"
              >
                <Device size={15} aria-hidden />
                <span>{!ready ? (notice ? 'Offline' : 'Connecting…') : 'Local only'}</span>
              </Link>
            )}

            <SearchPicker
              title="Jump to a work order"
              description="Search all scheduled visits by customer, technician, city, equipment, or date."
              placeholder="Search customer, technician, city…"
              emptyText="No matching work orders."
              options={jobOptions}
              sortLabel="Date, slot & priority (P1 → P3)"
              value={job?.id}
              onSelect={handleSelectJob}
              shortcuts={shortcuts}
              open={searchOpen}
              onOpenChange={setSearchOpen}
              trigger={
                path === '/' ? (
                  <span className="sr-only" />
                ) : (
                  <Button
                    type="button"
                    variant="secondary"
                    className={`${styles.toolBtn} ${styles.desktopOnly}`}
                    aria-label="Search work orders"
                  >
                    <Search size={16} aria-hidden />
                    <span>Search</span>
                    <kbd className={styles.kbd}>⌘K</kbd>
                  </Button>
                )
              }
            />

            <Button
              type="button"
              variant="plain"
              className={`${styles.toolBtn} ${styles.desktopOnly}`}
              onClick={() => setAiOpen(true)}
            >
              <History size={16} aria-hidden />
              <span>History</span>
              {historyCount > 0 && <span className={styles.aiCount}>{historyCount}</span>}
            </Button>

            {(canPair || pairOpen) && (
              <Dialog
                title="Pair a device"
                description="A code gives access to the records and decisions in this workspace. Share it only with your team."
                open={pairOpen}
                onOpenChange={setPairOpen}
                trigger={
                  canPair ? (
                    <Button type="button" variant="plain" className={styles.toolBtn}>
                      <Link2 aria-hidden size={18} />
                      Pair
                    </Button>
                  ) : (
                    <span className="sr-only" />
                  )
                }
              >
                {canPair ? (
                  <Pairing
                    key={pairCode || 'default'}
                    initialCode={pairCode}
                    onDone={() => setPairOpen(false)}
                  />
                ) : (
                  <p className="text-sm text-muted" role="status">
                    Device pairing requires a shared workspace connection. Reload once connected to
                    join with code <strong>{pairCode}</strong>.
                  </p>
                )}
              </Dialog>
            )}

            <span className={styles.desktopOnly}>
              <ProfileMenu
                path={path}
                shared={shared}
                jobs={jobs}
                actions={actions}
                events={events}
                currentJobId={job?.id}
                onSelectJob={selectJob}
                onResetSession={resetSession}
              />
            </span>
          </div>
        </div>
        {notice && (
          <p className={styles.notice} role="status">
            {notice}
          </p>
        )}
      </header>
      <FlowStepper />
      <div id="main-content">{children}</div>
      <footer className={`bs-no-print ${styles.footer}`}>
        <div className={styles.footerInner}>
          <span>Brévane Froid &amp; Cuisine SAS · Gennevilliers &amp; Vénissieux</span>
          <span className={styles.footerMeta}>
            <span className={styles.liveDot} aria-hidden />
            {shared ? 'Synced workspace · ' : ''}Hosted in Paris (EU) · Rules 2026.1 · Read-only ERP
            sync
          </span>
        </div>
      </footer>
      <AiLogDrawer usage={usage} open={aiOpen} onOpenChange={setAiOpen} />
      <FloatingBuddy />
    </>
  );
}
