'use client';
import Link from 'next/link';
export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <main className="mx-auto max-w-xl px-6 py-16" role="alert">
      <h1 className="text-3xl font-bold">This record could not be displayed.</h1>
      <p className="my-4">Check your connection and try again.</p>
      <button
        className="min-h-12 rounded-md bg-[var(--ink)] px-5 text-[var(--paper)]"
        onClick={reset}
      >
        Try again
      </button>{' '}
      <Link href="/" className="p-3 underline">
        Back to Field
      </Link>
    </main>
  );
}
