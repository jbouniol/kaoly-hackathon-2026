'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { ChevronDown, CirclePlay, Link2, MonitorSmartphone, Server } from 'lucide-react';
import { useWorkbench } from '@/client/session';
import { Button } from './primitives/button';
import { Dialog } from './primitives/dialog';
import styles from './shell.module.css';

const routes = [
  ['/', 'Field'],
  ['/operations', 'Operations'],
  ['/direction', 'Management'],
  ['/demo', 'Guided tour'],
] as const;

function Pairing() {
  const { pair } = useWorkbench();
  const [pending, setPending] = useState(false);
  const [issued, setIssued] = useState('');
  const [error, setError] = useState(false);
  const [expired, setExpired] = useState(false);
  useEffect(() => {
    if (!issued) return;
    const expiry = window.setTimeout(() => {
      setIssued('');
      setExpired(true);
    }, 120_000);
    return () => window.clearTimeout(expiry);
  }, [issued]);
  const [joined, setJoined] = useState(false);
  async function submit(code?: string) {
    if (pending) return;
    setPending(true);
    setError(false);
    setExpired(false);
    setIssued('');
    try {
      const result = await pair(code);
      if (code) setJoined(true);
      else setIssued(result);
    } catch {
      setError(true);
    } finally {
      setPending(false);
    }
  }
  if (joined)
    return (
      <p className="text-success" role="status">
        Device paired with the shared workspace.
      </p>
    );
  return (
    <div className="grid gap-4">
      <Button variant="secondary" onClick={() => submit()} disabled={pending}>
        Create a code for this workspace
      </Button>
      {expired && (
        <p role="status" className="text-copper">
          Code expired. Create a new code.
        </p>
      )}
      {issued && (
        <p role="status">
          One-time code, valid for two minutes:{' '}
          <strong className="block text-3xl tracking-widest">{issued}</strong>
        </p>
      )}
      <form
        className="grid gap-3 border-t border-line pt-4"
        onSubmit={(e) => {
          e.preventDefault();
          void submit(String(new FormData(e.currentTarget).get('code')));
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
            required
            maxLength={8}
            pattern="[0-9]{8}"
          />
        </label>
        <p className="text-sm text-muted">
          You will leave this workspace to open the other device’s. Records will not be merged.
        </p>
        <Button disabled={pending}>Join this workspace</Button>
      </form>
      {pending && <p role="status">Connecting…</p>}
      {error && (
        <p role="alert" className="text-danger">
          Could not pair. Check the code or create a new one.
        </p>
      )}
    </div>
  );
}

function Navigation({ path }: { path: string }) {
  const [open, setOpen] = useState(false);
  const links = routes.map(([href, label]) => (
    <Link
      key={href}
      href={href}
      aria-current={path === href ? 'page' : undefined}
      onClick={() => setOpen(false)}
    >
      {href === '/demo' && <CirclePlay aria-hidden size={17} />}
      {label}
    </Link>
  ));
  return (
    <>
      <nav className={styles.desktop} aria-label="Main navigation">
        {links}
      </nav>
      <div className={styles.mobile}>
        <Dialog
          title="Switch view"
          description="The selected record stays open in other views."
          open={open}
          onOpenChange={setOpen}
          trigger={
            <Button variant="plain">
              {routes.find(([href]) => path === href)?.[1] ?? 'Menu'}{' '}
              <ChevronDown aria-hidden size={18} />
            </Button>
          }
        >
          <nav className={styles.menu} aria-label="Main navigation">
            {links}
          </nav>
        </Dialog>
      </div>
    </>
  );
}

export function Shell({ children }: { children: React.ReactNode }) {
  const { storage, ready, notice, policy, capabilities } = useWorkbench();
  const path = usePathname();
  const shared = storage === 'postgres';
  const Device = shared ? Server : MonitorSmartphone;
  return (
    <>
      <header className={styles.header}>
        <div className={styles.row}>
          <Link href="/" className={styles.brand}>
            <svg aria-hidden viewBox="0 0 34 32" width="34" height="32" fill="currentColor">
              <path d="M1 2h20c8 0 12 8 6 14 7 4 4 14-5 14H1l4-6h16a2.5 2.5 0 0 0 0-5H8l4-6h8a2.5 2.5 0 0 0 0-5H1Z" />
              <path d="M1 11h8L1 23Z" />
            </svg>
            <span>
              <strong>Brévane</strong> Simply
            </span>
          </Link>
          <Navigation path={path} />
          <div className={styles.connection}>
            <Device size={17} aria-hidden />
            <span role="status">
              {!ready
                ? notice
                  ? 'Workspace unavailable'
                  : 'Opening workspace…'
                : `${shared && policy.mode === 'live_internal' ? 'Internal tracking' : 'Observation'} · ${shared ? 'shared workspace' : 'this device'}`}
            </span>
            {ready && shared && capabilities.pair && (
              <Dialog
                title="Pair a device"
                description="A code gives access to the records and decisions in this workspace. Share it only with your team."
                trigger={
                  <Button variant="plain" className="underline underline-offset-4">
                    <Link2 aria-hidden size={18} />
                    Pair
                  </Button>
                }
              >
                <Pairing />
              </Dialog>
            )}
          </div>
        </div>
        {notice && (
          <p className={styles.notice} role="status">
            {notice}
          </p>
        )}
      </header>
      {children}
    </>
  );
}
