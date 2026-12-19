import { useDeferredValue, useEffect, useMemo, useState } from 'react';
import { Check, Search } from 'lucide-react';
import { useWorkbench } from '@/client/session';
import { DEMO_SCENARIOS, sortJobs } from '@/rules/common';
import { Button } from '@/ui/primitives/button';
import { Dialog } from '@/ui/primitives/dialog';
import { indexJob, jobStatuses, jobTypes, normalizeJobQuery, slot, when } from './labels';

export function JobPicker({ disabled, dirty }: { disabled: boolean; dirty: boolean }) {
  const { job, jobs, selectJob } = useWorkbench();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [destination, setDestination] = useState<string | null>(null);
  const deferredQuery = useDeferredValue(query);

  useEffect(() => {
    if (disabled) return;
    function onKeyDown(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setOpen((current) => !current);
        setDestination(null);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [disabled]);

  const orderedJobs = useMemo(() => sortJobs(jobs), [jobs]);
  const indexed = useMemo(
    () => orderedJobs.map((item) => ({ item, haystack: indexJob(item) })),
    [orderedJobs],
  );
  const jobIds = useMemo(() => new Set(jobs.map((item) => item.id)), [jobs]);

  const filtered = useMemo(() => {
    if (!open) return [];
    const terms = normalizeJobQuery(deferredQuery);
    if (!terms.length) return orderedJobs;
    return indexed
      .filter(({ haystack }) => terms.every((term) => haystack.includes(term)))
      .map(({ item }) => item);
  }, [open, deferredQuery, orderedJobs, indexed]);

  function choose(id: string) {
    selectJob(id);
    setOpen(false);
    setDestination(null);
  }
  function pick(id: string) {
    if (dirty && id !== job.id) setDestination(id);
    else choose(id);
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        setOpen(value);
        setDestination(null);
      }}
      title="Choose a job"
      description={`December 2026 schedule · ${jobs.length} jobs in Paris and Lyon.`}
      trigger={
        <Button disabled={disabled} variant="secondary" className="bg-paper px-3">
          <Search aria-hidden size={18} />
          Switch work order
          <kbd
            aria-hidden
            className="hidden rounded border border-line bg-carbon px-1.5 py-0.5 text-xs font-medium text-muted sm:inline"
          >
            ⌘K
          </kbd>
        </Button>
      }
    >
      {destination ? (
        <div className="grid gap-3">
          <p role="alert" className="text-copper">
            Your note for {job.clientName} is not confirmed. Switching work orders will discard it.
          </p>
          <Button onClick={() => setOpen(false)}>Keep my note</Button>
          <Button variant="secondary" onClick={() => choose(destination)}>
            Discard note and switch
          </Button>
        </div>
      ) : (
        <>
          <div className="mb-3 flex flex-wrap gap-2" role="group" aria-label="Quick demo scenarios">
            {DEMO_SCENARIOS.filter((scenario) => jobIds.has(scenario.jobId)).map((scenario) => (
              <Button
                key={scenario.jobId}
                type="button"
                variant="secondary"
                className="min-h-9 px-3 py-1 text-sm"
                aria-current={scenario.jobId === job.id ? true : undefined}
                onClick={() => pick(scenario.jobId)}
              >
                {scenario.label}
              </Button>
            ))}
          </div>
          <label className="block font-medium">
            Client, technician, machine, or date
            <input
              className="bs-input mt-1"
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="e.g. site or person name"
            />
          </label>
          <p className="my-2 text-sm text-muted" role="status">
            {filtered.length > 0
              ? `${filtered.length} of ${jobs.length} · Sorted by date, slot & priority`
              : 'No work order matches these filters.'}
          </p>
          {!filtered.length && (
            <Button variant="secondary" onClick={() => setQuery('')}>
              Clear search
            </Button>
          )}
          <ul className="h-[min(54dvh,500px)] divide-y divide-line overflow-y-auto overscroll-contain">
            {filtered.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  className="flex w-full items-center justify-between gap-2 rounded p-3 text-left hover:bg-carbon focus-visible:outline-offset-[-3px] aria-current:bg-carbon"
                  aria-current={item.id === job.id ? true : undefined}
                  onClick={() => pick(item.id)}
                >
                  <span>
                    <span className="block text-sm text-muted">
                      {when(item.date, 'compact')} · {slot(item.slot)} · {item.branch}
                    </span>
                    <strong className="block text-lg font-semibold">{item.clientName}</strong>
                    <span>
                      {item.techName} · {jobTypes[item.type]} · {jobStatuses[item.status]}
                    </span>
                  </span>
                  {item.id === job.id && <Check size={20} aria-label="Open work order" />}
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </Dialog>
  );
}
