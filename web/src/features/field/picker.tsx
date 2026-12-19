import { useState } from 'react';
import { Check, Search } from 'lucide-react';
import { useWorkbench } from '@/client/session';
import { Button } from '@/ui/primitives/button';
import { Dialog } from '@/ui/primitives/dialog';
import { jobTypes, jobStatuses, when, searchJobs, slot } from './labels';

export function JobPicker({ disabled, dirty }: { disabled: boolean; dirty: boolean }) {
  const { job, jobs, selectJob } = useWorkbench();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [destination, setDestination] = useState<string | null>(null);
  const filtered = open ? searchJobs(jobs, query) : [];
  function choose(id: string) {
    selectJob(id);
    setOpen(false);
    setDestination(null);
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
              ? `${filtered.length} of ${jobs.length}`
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
                  onClick={() => {
                    if (dirty && item.id !== job.id) setDestination(item.id);
                    else choose(item.id);
                  }}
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
