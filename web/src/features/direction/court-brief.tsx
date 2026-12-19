import type { Workbench } from '@/contracts/workbench';
import { CAPEX_LIMIT, euros, shortDate } from '@/rules/common';
import { planKit } from '@/rules/kit';
import { formatMicroEuro } from '@/rules/pricing';
import { intersiteGroups } from './crosswalk';
import {
  contribution,
  fixedFee,
  offer,
  paybackMonths,
  processingCost,
  recoveryTarget,
  roiMultiple,
  type Scenario,
} from './economics';
import { minusWholeEuros, number, wholeEuros, type Measures } from './evidence';
import styles from './direction.module.css';

const stamp = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Paris',
  dateStyle: 'short',
  timeStyle: 'short',
});

export function CourtBrief({
  work,
  metrics,
  scenario,
}: {
  work: Workbench;
  metrics: Measures;
  scenario: Scenario;
}) {
  const expired = metrics.get('expired_value');
  const expiredCount = metrics.get('expired_count');
  const slow = metrics.get('slow_quotes_value');
  const slowCount = metrics.get('slow_quotes_count');
  const cashOpen = metrics.get('cash_open');
  const cashOverdue = metrics.get('cash_overdue');
  const cash90 = metrics.get('cash_90');
  const calls = metrics.get('calls_total');
  const missed = metrics.get('calls_missed');
  const sharedSirets = intersiteGroups(work.groups).length;

  const kit = planKit(work.parts, scenario.kitBudgetCents);
  const result =
    expired && slow ? contribution(expired.value, slow.value, scenario, kit.costCents) : null;
  const totalFees = fixedFee + (result?.variable ?? 0);
  const roi = result ? roiMultiple(result.net, totalFees) : null;
  const payback = result ? paybackMonths(result.net, offer.setup, offer.monthly) : null;
  const ai = processingCost(work.usage);
  const auditEvents = [...work.events].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  const snapshotDate = shortDate(work.manifest.financeCutoff);

  return (
    <article
      className={`bs-print-only ${styles.printBrief}`}
      aria-label="Printable safeguard court brief"
    >
      {/* Page 1: Executive snapshot & active profit simulation */}
      <header className={styles.printHeader}>
        <div>
          <p className={styles.printKicker}>Brévane Froid &amp; Cuisine SAS · Safeguard Brief</p>
          <h2>Executive Memo — Recovery &amp; Operating Plan</h2>
          <p>Prepared for Me Claire Dorval, Administratrice judiciaire</p>
        </div>
        <dl className={styles.printMeta}>
          <div>
            <dt>Snapshot cutoff</dt>
            <dd>{snapshotDate}</dd>
          </div>
          <div>
            <dt>Safeguard deadline</dt>
            <dd>30/06/2027</dd>
          </div>
          <div>
            <dt>Annual profit target</dt>
            <dd>~{euros(recoveryTarget)}</dd>
          </div>
        </dl>
      </header>

      <p className={styles.printLead}>
        Scope: 150 employees across Gennevilliers (Paris) and Vénissieux (Lyon), at constant
        headcount (no hiring, no redundancies). Capex approval threshold: {euros(CAPEX_LIMIT)} excl.
        VAT.
      </p>

      <section className={styles.printSection}>
        <h3>1. Verified consolidated accounts</h3>
        <table className={styles.printTable}>
          <thead>
            <tr>
              <th>Line item</th>
              <th>2024</th>
              <th>2025</th>
              <th>2026 forecast*</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Revenue</td>
              <td>€12.21M</td>
              <td>€13.08M</td>
              <td>€14.15M</td>
            </tr>
            <tr>
              <td>EBE (EBITDA)</td>
              <td>+€120k</td>
              <td>+€50k</td>
              <td>−€50k</td>
            </tr>
            <tr>
              <td>Net income</td>
              <td>−€180k</td>
              <td>−€410k</td>
              <td>−€660k</td>
            </tr>
          </tbody>
        </table>
        <p className={styles.printNote}>
          Source: simplified consolidated accounts (Nov 2026). *2026 forecast is based on 11 actual
          months.
        </p>
      </section>

      <section className={styles.printSection}>
        <h3>2. Verified snapshot headline indicators</h3>
        <div className={styles.printGrid}>
          <div>
            <span>Live weekly schedule</span>
            <strong>{number(work.jobs.length)} jobs</strong>
          </div>
          <div>
            <span>Shared SIRET (Paris &amp; Lyon)</span>
            <strong>{number(sharedSirets)} records</strong>
          </div>
          {cashOpen && (
            <div>
              <span>Open receivables (reconstructed)</span>
              <strong>{wholeEuros(cashOpen.value)} incl. VAT</strong>
            </div>
          )}
          {cashOverdue && (
            <div>
              <span>Overdue receivables</span>
              <strong>{wholeEuros(cashOverdue.value)} incl. VAT</strong>
            </div>
          )}
          {cash90 && (
            <div>
              <span>Overdue &gt; 90 days</span>
              <strong>{wholeEuros(cash90.value)} incl. VAT</strong>
            </div>
          )}
          {expired && (
            <div>
              <span>Expired unrenewed contracts</span>
              <strong>
                {expiredCount ? `${number(expiredCount.value)} · ` : ''}
                {wholeEuros(expired.value)}/yr
              </strong>
            </div>
          )}
          {slow && (
            <div>
              <span>Quotes sent after &gt; 10 days</span>
              <strong>
                {slowCount ? `${number(slowCount.value)} · ` : ''}
                {wholeEuros(slow.value)}
              </strong>
            </div>
          )}
          {calls && missed && calls.value > 0 && (
            <div>
              <span>Missed calls</span>
              <strong>
                {number((100 * missed.value) / calls.value)}% ({number(missed.value)} /{' '}
                {number(calls.value)})
              </strong>
            </div>
          )}
        </div>
      </section>

      <section className={styles.printSection}>
        <h3>3. Active year-one profit simulation (excl. VAT)</h3>
        {result && expired && slow ? (
          <>
            <p className={styles.printNote}>
              Assumptions: {scenario.renewal}% contract renewals ({scenario.renewalMargin}% margin),
              +{scenario.conversion} pt conversion on late quotes ({scenario.quoteMargin}% margin),{' '}
              {euros(scenario.eligibleCents)} eligible net receipts,{' '}
              {euros(scenario.kitBudgetCents)} parts kit budget ({kit.items.length} parts selected).
            </p>
            <table className={styles.printTable}>
              <tbody>
                <tr>
                  <td>Renewed contracts · margin</td>
                  <td>{wholeEuros(result.renewals)}</td>
                </tr>
                <tr>
                  <td>Additional quotes won · margin</td>
                  <td>{wholeEuros(result.quotes)}</td>
                </tr>
                <tr>
                  <td>
                    <strong>Gross contribution before fees</strong>
                  </td>
                  <td>
                    <strong>{wholeEuros(result.gross)}</strong>
                  </td>
                </tr>
                <tr>
                  <td>Setup + 12 monthly fees</td>
                  <td>{minusWholeEuros(fixedFee)}</td>
                </tr>
                <tr>
                  <td>
                    Variable fee ({offer.percent}%, capped at {euros(offer.cap)})
                  </td>
                  <td>{minusWholeEuros(result.variable)}</td>
                </tr>
                <tr>
                  <td>Parts kit (actual selected cost)</td>
                  <td>{minusWholeEuros(kit.costCents)}</td>
                </tr>
                <tr>
                  <td>
                    <strong>Simulated net contribution after fees</strong>
                  </td>
                  <td>
                    <strong>{wholeEuros(result.net)}</strong>
                  </td>
                </tr>
                <tr>
                  <td>Remaining gap to €1,000,000 target</td>
                  <td>{result.gap > 0 ? wholeEuros(result.gap) : 'Target reached'}</td>
                </tr>
                <tr>
                  <td>Simulated net ROI / Est. payback</td>
                  <td>
                    {roi !== null ? `~${roi.toFixed(1)}×` : '—'} ·{' '}
                    {payback === null
                      ? 'Not recovered'
                      : payback < 1
                        ? '< 1 month'
                        : `~${payback.toFixed(1)} months`}
                  </td>
                </tr>
              </tbody>
            </table>
            <p className={styles.printNote}>
              Simulated scenario only — neither profit nor payback period is guaranteed. Working
              capital release (BFR) is excluded.
            </p>
          </>
        ) : (
          <p className={styles.printNote}>Annual simulation metrics are not loaded.</p>
        )}
      </section>

      {/* Page 2: Service agreement, AI telemetry, and audit log */}
      <div className={styles.printPageBreak} />

      <section className={styles.printSection}>
        <h3>4. Service agreement terms (excl. VAT)</h3>
        <table className={styles.printTable}>
          <tbody>
            <tr>
              <td>Setup (50% launch / 50% D+15)</td>
              <td>{euros(offer.setup)} (below €10,000 capex threshold)</td>
            </tr>
            <tr>
              <td>Monthly subscription (150 staff, Paris &amp; Lyon)</td>
              <td>
                {euros(offer.monthly)}/mo ({euros(offer.monthly * 12)}/yr)
              </td>
            </tr>
            <tr>
              <td>Variable fee on CFO-reconciled eligible receipts</td>
              <td>
                {offer.percent}%, capped at {euros(offer.cap)}/yr
              </td>
            </tr>
            <tr>
              <td>
                <strong>Total year-one envelope</strong>
              </td>
              <td>
                <strong>
                  {euros(fixedFee)} to {euros(fixedFee + offer.cap)}
                </strong>
              </td>
            </tr>
          </tbody>
        </table>
        <p className={styles.printNote}>
          €3,900/mo is less than one single refused hire from the 19 Nov 2026 CODIR (loaded salary).
          No commission is charged on faster payment, drafts, or duplicates.
        </p>
      </section>

      <section className={styles.printSection}>
        <h3>5. AI telemetry &amp; compression summary (this session)</h3>
        <div className={styles.printGrid}>
          <div>
            <span>Logged AI runs</span>
            <strong>{number(ai.rows.length)}</strong>
          </div>
          <div>
            <span>Estimated API cost</span>
            <strong>{formatMicroEuro(ai.usd)}</strong>
          </div>
          <div>
            <span>Input / output tokens</span>
            <strong>
              {number(ai.totalInputTokens)} / {number(ai.totalOutputTokens)}
            </strong>
          </div>
          <div>
            <span>Avg context compression</span>
            <strong>{ai.avgSavedPct !== null ? `−${ai.avgSavedPct}%` : '—'}</strong>
          </div>
          <div>
            <span>Avg latency</span>
            <strong>{ai.avgLatencyMs !== null ? `${number(ai.avgLatencyMs)} ms` : '—'}</strong>
          </div>
          <div>
            <span>Workspace mode</span>
            <strong>
              {work.storage === 'postgres' ? 'Shared workspace' : 'Local browser observation'}
            </strong>
          </div>
        </div>
        <p className={styles.printNote}>
          API estimates are informational and separate from the service fee. Underlying ERP records
          remain unchanged.
        </p>
      </section>

      <section className={styles.printSection}>
        <h3>6. Timestamped decision audit log ({auditEvents.length})</h3>
        {auditEvents.length === 0 ? (
          <p className={styles.printNote}>No decisions recorded in this session yet.</p>
        ) : (
          <table className={styles.printTable}>
            <thead>
              <tr>
                <th>Time (Paris)</th>
                <th>Role</th>
                <th>Event</th>
                <th>Reason / note</th>
              </tr>
            </thead>
            <tbody>
              {auditEvents.map((event) => (
                <tr key={event.id}>
                  <td>{stamp.format(new Date(event.at))}</td>
                  <td>{event.role}</td>
                  <td>
                    {event.label}
                    {event.decision ? ` (${event.decision})` : ''}
                  </td>
                  <td>{event.reason || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <footer className={styles.printFooter}>
        Generated from Brévane Simply · Snapshot {work.manifest.snapshotId} · Rules{' '}
        {work.manifest.rulesVersion} · Not a legal filing.
      </footer>
    </article>
  );
}
