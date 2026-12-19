import { CircleCheck } from 'lucide-react';
import type { StorageMode } from '@/contracts/policy';

const timestamp = new Intl.DateTimeFormat('fr-FR', {
  timeZone: 'Europe/Paris',
  dateStyle: 'short',
  timeStyle: 'short',
});
export function DecisionMark({
  at,
  role,
  storage,
  label,
}: {
  at: string;
  role: string;
  storage: StorageMode;
  label: string;
}) {
  return (
    <div
      className="flex flex-wrap items-center justify-between gap-2 border-y border-success py-3 text-success"
      role="status"
    >
      <strong className="flex items-center gap-2 text-lg">
        <CircleCheck size={20} aria-hidden />
        {label}
      </strong>
      <span className="text-sm">
        {role} · <time dateTime={at}>{timestamp.format(new Date(at))}</time>
      </span>
      <span className="w-full font-medium">
        {storage === 'postgres' ? 'Enregistré dans l’espace partagé' : 'Enregistré ici'}
      </span>
    </div>
  );
}
