import 'server-only';
import type { WorkspaceState } from '@/contracts/http';
import { metrics } from './snapshot';

export function rollup(state: WorkspaceState | null) {
  return {
    historical: metrics.filter((metric) => metric.evidenceKind !== 'scenario'),
    scenarios: metrics.filter((metric) => metric.evidenceKind === 'scenario'),
    // In Observation, only the browser can count its own decisions.
    workspace: state
      ? {
          cases: state.cases.length,
          decisions: state.events.filter((event) => event.decision).length,
          internalTasks: state.actions.filter((action) => action.status === 'applied_internal')
            .length,
          usage: state.usage,
        }
      : null,
  };
}
