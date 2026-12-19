import type { Action } from '@/contracts/events';
import { ACTION_STATUS_LABELS } from '@/rules/common';

const TONE: Record<Action['status'], string> = {
  draft: 'border-line bg-carbon text-muted',
  pending: 'border-copper/45 bg-copper/10 text-copper',
  blocked: 'border-copper/55 border-dashed bg-copper/12 text-copper',
  approved: 'border-success/45 bg-success/10 text-success',
  applied_internal: 'border-success/45 bg-success/10 text-success',
  rejected: 'border-danger/45 bg-danger/10 text-danger',
};

export function StatusBadge(props: {
  status?: Action['status'] | null;
  fallback?: string;
  className?: string;
}): React.JSX.Element {
  const { status, fallback = '—', className } = props;
  const label = status ? ACTION_STATUS_LABELS[status] : fallback;
  const tone = status ? TONE[status] : 'border-line bg-carbon text-muted';
  return (
    <span
      className={`inline-flex items-center rounded-[3px] border px-2 py-0.5 text-xs font-semibold tracking-[0.06em] uppercase ${tone}${className ? ` ${className}` : ''}`}
    >
      {label}
    </span>
  );
}
