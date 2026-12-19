'use client';
import Link from 'next/link';
export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <main className="mx-auto max-w-xl px-6 py-16" role="alert">
      <h1 className="text-3xl font-bold">Ce dossier n’a pas pu être affiché.</h1>
      <p className="my-4">Vérifiez votre connexion et réessayez.</p>
      <button
        className="min-h-12 rounded-md bg-[var(--ink)] px-5 text-[var(--paper)]"
        onClick={reset}
      >
        Réessayer
      </button>{' '}
      <Link href="/" className="p-3 underline">
        Retour au terrain
      </Link>
    </main>
  );
}
