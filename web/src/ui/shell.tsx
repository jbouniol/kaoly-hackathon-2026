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
  ['/', 'Terrain'],
  ['/operations', 'Opérations'],
  ['/direction', 'Direction'],
  ['/demo', 'Visite guidée'],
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
        Appareil associé à l’espace partagé.
      </p>
    );
  return (
    <div className="grid gap-4">
      <Button variant="secondary" onClick={() => submit()} disabled={pending}>
        Créer un code pour cet espace
      </Button>
      {expired && (
        <p role="status" className="text-copper">
          Code expiré. Créez un nouveau code.
        </p>
      )}
      {issued && (
        <p role="status">
          Code à usage unique, valable deux minutes :{' '}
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
          Code de l’autre appareil
          <input
            className="bs-input mt-1"
            name="code"
            autoComplete="one-time-code"
            placeholder="8 chiffres"
            inputMode="numeric"
            required
            maxLength={8}
            pattern="[0-9]{8}"
          />
        </label>
        <p className="text-sm text-muted">
          Vous quitterez cet espace pour ouvrir celui de l’autre appareil. Les dossiers ne seront
          pas fusionnés.
        </p>
        <Button disabled={pending}>Rejoindre cet espace</Button>
      </form>
      {pending && <p role="status">Connexion en cours…</p>}
      {error && (
        <p role="alert" className="text-danger">
          Association impossible. Vérifiez le code ou créez-en un nouveau.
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
      <nav className={styles.desktop} aria-label="Navigation principale">
        {links}
      </nav>
      <div className={styles.mobile}>
        <Dialog
          title="Changer de vue"
          description="Le dossier reste sélectionné dans les autres vues."
          open={open}
          onOpenChange={setOpen}
          trigger={
            <Button variant="plain">
              {routes.find(([href]) => path === href)?.[1] ?? 'Menu'}{' '}
              <ChevronDown aria-hidden size={18} />
            </Button>
          }
        >
          <nav className={styles.menu} aria-label="Navigation principale">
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
                  ? 'Espace indisponible'
                  : 'Ouverture de l’espace…'
                : `${shared && policy.mode === 'live_internal' ? 'Suivi interne' : 'Observation'} · ${shared ? 'espace partagé' : 'cet appareil'}`}
            </span>
            {ready && shared && capabilities.pair && (
              <Dialog
                title="Associer un appareil"
                description="Un code donne accès aux dossiers et aux décisions de cet espace. Partagez-le uniquement avec votre équipe."
                trigger={
                  <Button variant="plain" className="underline underline-offset-4">
                    <Link2 aria-hidden size={18} />
                    Associer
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
