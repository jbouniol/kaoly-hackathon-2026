import { Amount } from '@/ui/amount';
import type { Workbench } from '@/contracts/workbench';
import { euros } from '@/rules/common';
import { PnlTrajectoryChart } from './charts';
import { fixedFee, offer } from './economics';
import styles from './direction.module.css';

export function Offer({ work }: { work: Workbench }) {
  const hasQueue = (queue: string) =>
    work.candidates.some((candidate) => candidate.queue === queue);
  const hasMetric = (key: string) => work.metrics.some((metric) => metric.key === key);
  const roadmap = [
    [
      'Field',
      'Launch',
      work.ready ? 'Active' : 'Unavailable',
      'Record and review the work order. Check for a return visit before leaving.',
    ],
    [
      'Operations',
      'Launch',
      work.ready ? 'Active' : 'Unavailable',
      'Track decisions with their reason. The log is not a legal signature.',
    ],
    [
      'Collections',
      'Target D+15',
      hasQueue('collections') ? 'In review' : 'Deferred',
      'Have disputes approved by the CFO. Nothing is sent to the customer.',
    ],
    [
      'Contracts',
      'Target D+15',
      hasQueue('contracts') ? 'In review' : 'Deferred',
      'Confirm customer identities and check expiry dates. No automatic renewal.',
    ],
    [
      'Parts',
      'Target D+15',
      hasQueue('parts') ? 'In review' : 'Deferred',
      'Review stockouts and warranties before topping up kits. No orders placed.',
    ],
    [
      'Customer service',
      'H1 2027',
      hasMetric('calls_total') ? 'Observed' : 'Deferred',
      'Measure missed calls. Time-slot notifications remain to be rolled out.',
    ],
    [
      'Quotes',
      'H1 2027',
      hasMetric('slow_quotes_value') ? 'Observed' : 'Deferred',
      'Test turnaround times and check capacity before sending any offer.',
    ],
  ];
  return (
    <section className={styles.offer}>
      <div>
        <span className={styles.label}>Proposal · year one</span>
        <p className={styles.value}>
          {euros(fixedFee)} to {euros(fixedFee + offer.cap)} excl. VAT
        </p>
        <h2>Operation and maintenance for 150 employees</h2>
        <p className={styles.small}>Paris and Lyon · No gain or payback period is guaranteed.</p>
        <p className={styles.callout}>
          €3,900/mo is less than one single refused hire from the 19 Nov 2026 CODIR (loaded salary).
        </p>
      </div>
      <dl className={styles.ledger}>
        <div>
          <dt>Setup</dt>
          <dd>
            <Amount cents={offer.setup} basis="HT" />
          </dd>
        </div>
        <div>
          <dt>Monthly subscription</dt>
          <dd>
            <Amount cents={offer.monthly} basis="HT" />
          </dd>
        </div>
        <div>
          <dt>Variable fee on eligible receipts</dt>
          <dd>{offer.percent}%</dd>
        </div>
        <div>
          <dt>Variable fee cap</dt>
          <dd>
            <Amount cents={offer.cap} basis="HT" />
          </dd>
        </div>
      </dl>
      <PnlTrajectoryChart />
      <div className={styles.stack}>
        <h2>At go-live</h2>
        <p>
          50% of setup at launch, balance at target go-live on D+15. Any significant expenditure
          remains subject to Me Dorval, in particular any investment above €10,000. The setup price
          alone does not waive this approval.
        </p>
      </div>
      <div className={styles.stack}>
        <h2>After CFO reconciliation</h2>
        <p>
          Only additional net receipts on recovered invoices, renewals and completed warranty claims
          are eligible. No duplicates, and no commission on merely faster payment or a draft.
        </p>
      </div>
      <section className={styles.roadmap}>
        <h2>Proposed schedule · seven functions</h2>
        <p className={styles.small}>
          Status in this workspace and target branch timeline. No production deployment is assumed.
        </p>
        <ol>
          {roadmap.map(([name, time, state, scope]) => (
            <li key={name}>
              <strong>{name}</strong>
              <span>{time}</span>
              <span>{state}</span>
              <span>{scope}</span>
            </li>
          ))}
        </ol>
      </section>
      <div className={styles.stack}>
        <h2>Safeguard trajectory</h2>
        <p>
          At constant headcount, with no hiring or redundancies. Cash expected in the first half of
          2027 and plan to be presented before 30 June 2027, with around €1m in annual profit
          improvement.
        </p>
        <p className={styles.small}>Source: CEO’s memo, 15 October 2026.</p>
      </div>
      <div className={styles.stack}>
        <h2>Starting point</h2>
        <p>
          2024: €12.21m revenue (−€180k net). 2025: €13.08m revenue (−€410k net). 2026 forecast:
          €14.15m revenue and −€660,000 net income.
        </p>
        <p className={styles.small}>
          Source: simplified consolidated accounts, November 2026. The forecast is based on eleven
          actual months.
        </p>
      </div>
    </section>
  );
}
