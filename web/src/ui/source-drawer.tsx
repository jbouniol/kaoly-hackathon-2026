import type { Source } from '@/contracts/snapshot';
import { Files } from 'lucide-react';
import { Button } from './primitives/button';
import { Dialog } from './primitives/dialog';

export function SourceDrawer({
  sources,
  label = 'Voir les sources',
}: {
  sources: Source[];
  label?: string;
}) {
  const unique = [
    ...new Map(sources.map((s) => [JSON.stringify([s.table, s.row, s.id, s.field]), s])).values(),
  ];
  if (!unique.length) return <p className="text-sm text-muted">Référence non disponible.</p>;
  return (
    <Dialog
      title="Sources du dossier"
      description="Références et lignes des documents d’origine."
      trigger={
        <Button variant="plain" className="px-0 underline underline-offset-4">
          <Files size={17} aria-hidden />
          {label}
        </Button>
      }
    >
      <ol className="divide-y divide-line">
        {unique.map((source, index) => (
          <li key={index} className="py-3">
            <p className="font-semibold">{source.table}</p>
            <p>
              {source.row ? `Ligne ${source.row} · ` : ''}
              {source.id}
              {source.field ? ` · ${source.field}` : ''}
            </p>
          </li>
        ))}
      </ol>
    </Dialog>
  );
}
