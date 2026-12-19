import { LifeBuoy } from 'lucide-react';
import { useState } from 'react';
import { useWorkbench } from '@/client/session';
import type { HistoryItem } from '@/contracts/snapshot';
import { assetTypeLabel, shortDate } from '@/rules/common';
import { Button } from '@/ui/primitives/button';
import { Dialog } from '@/ui/primitives/dialog';
import { SourceDrawer } from '@/ui/source-drawer';

export function Mentor() {
  const { job, parts, manifest, sos } = useWorkbench();
  const [history, setHistory] = useState<HistoryItem[] | null>(null);
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  if (manifest.profile !== 'full') return null;
  async function load() {
    if (history || pending) return;
    setFailed(false);
    setPending(true);
    try {
      setHistory(await sos(job.id));
    } catch {
      setFailed(true);
    } finally {
      setPending(false);
    }
  }
  const byRef = new Map(parts.map((part) => [part.ref, part]));
  return (
    <Dialog
      title="Senior SOS"
      description="Resolved work orders on the same type of machine. The fault may differ: check on site."
      onOpenChange={(value) => {
        if (value) void load();
      }}
      trigger={
        <Button variant="plain" className="justify-self-center underline underline-offset-4">
          <LifeBuoy aria-hidden size={20} />
          Senior SOS · Find a similar case
        </Button>
      }
    >
      {pending && <p role="status">Searching past work orders…</p>}
      {failed && (
        <div className="space-y-3">
          <p role="alert" className="text-danger">
            History unavailable. Your work order remains accessible.
          </p>
          <Button variant="secondary" onClick={load}>
            Try again
          </Button>
        </div>
      )}
      {history?.length === 0 && <p>No comparable documented case for this machine.</p>}
      <ol className="divide-y divide-line">
        {history?.map((item) => {
          const installed = [...new Set(item.partRefs)].flatMap((ref) => byRef.get(ref) ?? []);
          const resolution = item.resolution.replace(
            /\b[A-Z]{2,8}-[A-Z]{3}-\d{3}\b/g,
            (ref) => `[${byRef.get(ref)?.label ?? 'reference to verify'}]`,
          );
          return (
            <li key={item.id} className="py-3">
              <p className="text-sm text-muted">
                {shortDate(item.date)} · {assetTypeLabel(item.type)} {item.brand}
              </p>
              <h3 className="my-2 text-lg font-semibold">{item.symptom}</h3>
              <blockquote className="border-l-2 border-line pl-3 font-serif">
                “{resolution}”
              </blockquote>
              {installed.map((part) => (
                <p key={part.ref} className="mt-3">
                  {part.label} · Warehouse stock: {part.stock.Vénissieux} in Lyon,{' '}
                  {part.stock.Gennevilliers} in Paris.
                </p>
              ))}
              <SourceDrawer
                sources={[
                  ...item.sources,
                  ...installed.map((part) => ({ table: 'stock/stock_magasins.csv', id: part.ref })),
                ]}
                label="View evidence"
              />
            </li>
          );
        })}
      </ol>
    </Dialog>
  );
}
