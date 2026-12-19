import { euros, vatLabel } from '@/rules/common';

export function Amount({ cents, basis }: { cents: number; basis: 'HT' | 'TTC' | null }) {
  return (
    <span className="ml-auto text-right tabular-nums">
      {euros(cents)}
      {basis ? ` ${vatLabel(basis)}` : ''}
    </span>
  );
}
