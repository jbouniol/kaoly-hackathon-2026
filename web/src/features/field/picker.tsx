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
      title="Choisir une intervention"
      description={`Planning de décembre 2026 · ${jobs.length} interventions à Paris et à Lyon.`}
      trigger={
        <Button disabled={disabled} variant="secondary" className="bg-paper px-3">
          <Search aria-hidden size={18} />
          Changer de bon
        </Button>
      }
    >
      {destination ? (
        <div className="grid gap-3">
          <p role="alert" className="text-copper">
            Votre note pour {job.clientName} n’est pas confirmée. Changer de bon l’effacera.
          </p>
          <Button onClick={() => setOpen(false)}>Garder ma note</Button>
          <Button variant="secondary" onClick={() => choose(destination)}>
            Effacer la note et changer de bon
          </Button>
        </div>
      ) : (
        <>
          <label className="block font-medium">
            Client, technicien, machine ou date
            <input
              className="bs-input mt-1"
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Ex. : nom du site ou de la personne"
            />
          </label>
          <p className="my-2 text-sm text-muted" role="status">
            {filtered.length > 0
              ? `${filtered.length} sur ${jobs.length}`
              : 'Aucun bon à vérifier avec ces filtres.'}
          </p>
          {!filtered.length && (
            <Button variant="secondary" onClick={() => setQuery('')}>
              Effacer la recherche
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
                  {item.id === job.id && <Check size={20} aria-label="Bon ouvert" />}
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </Dialog>
  );
}
