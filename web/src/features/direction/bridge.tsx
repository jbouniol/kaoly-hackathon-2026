import { useId, useMemo, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import type { Part } from '@/contracts/snapshot';
import { planKit } from '@/rules/kit';
import { euros } from '@/rules/common';
import { Button } from '@/ui/primitives/button';
import { Disclosure, Switch } from '@/ui/primitives/controls';
import { KitCoverageChart, ProfitBridgeChart } from './charts';
import {
  contribution,
  fixedFee,
  initialScenario,
  offer,
  recoveryTarget,
  type Scenario,
} from './economics';
import {
  Adjustment,
  Proof,
  minusWholeEuros,
  number,
  period,
  wholeEuros,
  type Measures,
} from './evidence';
import styles from './direction.module.css';

export function Bridge({
  metrics,
  parts,
  scenario: controlledScenario,
  onScenarioChange,
  cashReleaseCents,
  cashDays,
}: {
  metrics: Measures;
  parts: Part[];
  scenario?: Scenario;
  onScenarioChange?: (next: Scenario) => void;
  cashReleaseCents?: number;
  cashDays?: number;
}) {
  const [localScenario, setLocalScenario] = useState<Scenario>(initialScenario);
  const [linkVariableFee, setLinkVariableFee] = useState(false);
  const switchId = useId();

  const scenario = controlledScenario ?? localScenario;
  const updateScenario = (next: Scenario) => {
    if (onScenarioChange) onScenarioChange(next);
    else setLocalScenario(next);
  };

  const expired = metrics.get('expired_value');
  const count = metrics.get('expired_count');
  const slow = metrics.get('slow_quotes_value');
  const quotes = metrics.get('slow_quotes_count');
  const pending = metrics.get('pending_quotes_value');
  const backlog = metrics.get('pending_quotes_count');
  const visits = metrics.get('expired_visits_idf');
  const visited = metrics.get('expired_revisited_idf');
  const distinct = metrics.get('expired_visits_unique_idf');

  const linkedEligibleCents = expired ? Math.round((expired.value * scenario.renewal) / 100) : 0;
  const effectiveScenario: Scenario = linkVariableFee
    ? { ...scenario, eligibleCents: linkedEligibleCents }
    : scenario;

  const change = (key: keyof Scenario) => (value: number) => {
    const next: Scenario = { ...scenario, [key]: value };
    if (key === 'renewal' && linkVariableFee && expired) {
      next.eligibleCents = Math.round((expired.value * value) / 100);
    }
    updateScenario(next);
  };

  const toggleLink = (checked: boolean) => {
    setLinkVariableFee(checked);
    if (checked && expired) {
      updateScenario({
        ...scenario,
        eligibleCents: Math.round((expired.value * scenario.renewal) / 100),
      });
    }
  };

  const reset = () => {
    setLinkVariableFee(false);
    updateScenario(initialScenario);
  };

  const { kitBudgetCents } = scenario;
  const kit = useMemo(() => planKit(parts, kitBudgetCents), [parts, kitBudgetCents]);

  if (!expired || !slow) return <p>Simulation unavailable: both annual bases are required.</p>;

  const result = contribution(expired.value, slow.value, effectiveScenario, kit.costCents);
  const target = euros(recoveryTarget);

  return (
    <section className={styles.split}>
      <div className={styles.flow}>
        <div>
          <span className={styles.label}>Simulation · year one · Paris and Lyon</span>
          <strong className={styles.value} aria-live="polite">
            {result.net < 0 ? minusWholeEuros(result.net) : wholeEuros(result.net)} excl. VAT
          </strong>
          <h2>potential contribution after fees</h2>
          <p className={styles.small}>Two levers only. No cash receipt or profit is assured.</p>
        </div>

        <ProfitBridgeChart
          renewalsCents={result.renewals}
          quotesCents={result.quotes}
          grossCents={result.gross}
          fixedFeeCents={fixedFee}
          variableFeeCents={result.variable}
          kitCostCents={kit.costCents}
          netCents={result.net}
          targetCents={recoveryTarget}
          setupCents={offer.setup}
          monthlyCents={offer.monthly}
          cashReleaseCents={cashReleaseCents}
          cashDays={cashDays}
        />

        <dl className={styles.ledger}>
          <div>
            <dt>Renewed contracts · margin</dt>
            <dd>{wholeEuros(result.renewals)} excl. VAT</dd>
          </div>
          <div>
            <dt>Additional quotes won · margin</dt>
            <dd>{wholeEuros(result.quotes)} excl. VAT</dd>
          </div>
          <div>
            <dt>
              <strong>Before fees</strong>
            </dt>
            <dd>{wholeEuros(result.gross)} excl. VAT</dd>
          </div>
          <div>
            <dt>Setup and 12 monthly fees</dt>
            <dd>{minusWholeEuros(fixedFee)} excl. VAT</dd>
          </div>
          <div>
            <dt>
              Variable service fee
              {linkVariableFee && (
                <span className={`block ${styles.small}`}>
                  {offer.percent}% of {wholeEuros(linkedEligibleCents)} simulated renewals
                </span>
              )}
            </dt>
            <dd>{minusWholeEuros(result.variable)} excl. VAT</dd>
          </div>
          <div>
            <dt>Parts kit</dt>
            <dd>{minusWholeEuros(kit.costCents)} excl. VAT</dd>
          </div>
          <div>
            <dt>
              <strong>After fees</strong>
            </dt>
            <dd>
              {result.net < 0 ? minusWholeEuros(result.net) : wholeEuros(result.net)} excl. VAT
            </dd>
          </div>
        </dl>
        <p className={styles.small}>
          Figures rounded to the nearest euro; totals computed in exact cents.
        </p>

        <div className={styles.stack}>
          <h2>
            {result.gap > 0
              ? `${wholeEuros(result.gap)} still to find`
              : 'Theoretical target reached'}
          </h2>
          <p>
            Safeguard target: around {target} in annual profit improvement. Cash released by faster
            payments is excluded from this calculation.
          </p>
          <p className={styles.small}>
            Service capacity still needs checking, and duplicates between quotes and contracts must
            be removed. Avoided return visits do not save wages.
          </p>
        </div>
        {visits && visited && (
          <p>
            In Île-de-France, {number(visits.value)} completed visit rows after expiry
            {distinct && ` (${number(distinct.value)} distinct IDs)`} across {number(visited.value)}{' '}
            contracts, matched by customer, equipment and date. A lead to verify, not a proven loss.
          </p>
        )}
        {pending && backlog && (
          <p>
            {period(pending)}: {number(backlog.value)} quotes pending or awaiting dispatch,
            totalling {euros(pending.value)} excl. VAT one-off. Excluded from the annual
            calculation.
          </p>
        )}
        <Disclosure summary="How is this contribution calculated?" className={styles.proof}>
          <p>
            Expired annual prices × share renewed by value × margin. Late quotes × extra conversion
            points / 100 × margin. Sum of both margins minus the service fee and selected parts.
          </p>
          <p>
            The target comes from the safeguard memo dated 15 October 2026. Margin and conversion
            assumptions are editable, not measured.
          </p>
        </Disclosure>
        <Proof
          metrics={[count, expired, slow, quotes, visits, distinct, visited, backlog, pending]}
        />
      </div>
      <aside className={styles.panel}>
        <h2>Assumptions to test</h2>
        <div>
          <h3>Expired unrenewed contracts</h3>
          <p className={styles.small}>
            {period(expired)} · {count && `${number(count.value)} contracts · `}
            {euros(expired.value)} excl. VAT/yr, excluding cancellations.
          </p>
          <Adjustment
            label="Share renewed by value"
            value={scenario.renewal}
            onChange={change('renewal')}
          />
          <Adjustment
            label="Contract margin"
            value={scenario.renewalMargin}
            onChange={change('renewalMargin')}
          />
        </div>
        <div>
          <h3>Quotes sent after more than 10 days</h3>
          <p className={styles.small}>
            {period(slow)} · {quotes && `${number(quotes.value)} quotes · `}
            {euros(slow.value)} excl. VAT. Delay alone does not explain lost sales.
          </p>
          <Adjustment
            label="Conversion gain by value"
            value={scenario.conversion}
            unit="points"
            max={20}
            onChange={change('conversion')}
          />
          <Adjustment
            label="Quote margin"
            value={scenario.quoteMargin}
            onChange={change('quoteMargin')}
          />
        </div>
        <div>
          <h3>Year-one fees</h3>
          <div className={styles.switchRow}>
            <label htmlFor={switchId}>
              Link variable fee to simulated renewals
              <span className={`block ${styles.small}`}>
                {wholeEuros(linkedEligibleCents)} × {offer.percent}% ={' '}
                {wholeEuros(
                  Math.min(offer.cap, Math.round((linkedEligibleCents * offer.percent) / 100)),
                )}
              </span>
            </label>
            <Switch
              id={switchId}
              checked={linkVariableFee}
              onCheckedChange={toggleLink}
              ariaLabel="Link variable fee to simulated renewals"
            />
          </div>
          <Adjustment
            label="Simulated eligible net receipts"
            amount
            max={100_000_000}
            step={1_000_000}
            value={effectiveScenario.eligibleCents}
            onChange={change('eligibleCents')}
            disabled={linkVariableFee}
          />
          <p className={styles.small}>
            Variable fee base only: {offer.percent}%, capped at {euros(offer.cap)} excl. VAT. Not
            added to margin.
          </p>
          {kit.vanCount > 0 && kit.totalUses > 0 ? (
            <>
              <Adjustment
                label="Parts kit budget excl. VAT"
                amount
                max={2_000_000}
                step={50_000}
                value={effectiveScenario.kitBudgetCents}
                onChange={change('kitBudgetCents')}
              />
              <KitCoverageChart
                baselineUses={kit.baselineUses}
                addedUses={kit.addedUses}
                totalUses={kit.totalUses}
                kitCostCents={kit.costCents}
                kitBudgetCents={effectiveScenario.kitBudgetCents}
              />
              <p>
                Selected cost: <strong>{euros(kit.costCents)} excl. VAT</strong> ·{' '}
                {kit.items.length} {kit.items.length === 1 ? 'part' : 'parts'}.
              </p>
              <p className={styles.small}>
                Theoretical coverage from {number(kit.baselineUses)} to{' '}
                {number(kit.baselineUses + kit.addedUses)} of {number(kit.totalUses)} installed part
                lines. No avoided return visits are assumed.
              </p>
              {kit.costCents > 1_000_000 && (
                <p className={styles.annotation}>
                  Approval from Me Dorval is required before this investment.
                </p>
              )}
              <Disclosure summary="Kit contents and method">
                <p>
                  Stock across the {kit.vanCount} vans and historical parts usage. Non-kit parts are
                  ranked by installed lines per euro. One unit per van that lacks it, within budget.
                  Total purchase cost is deducted in year one.
                </p>
                {kit.items.length === 0 ? (
                  <p>No parts selected within this budget.</p>
                ) : (
                  <dl className={styles.ledger}>
                    {kit.items.map((item) => (
                      <div key={item.ref}>
                        <dt>
                          {item.label} · {item.uses} {item.uses === 1 ? 'install' : 'installs'}
                        </dt>
                        <dd>
                          {item.quantity} × {euros(item.buyCents)} excl. VAT
                          <br />
                          {euros(item.costCents)} excl. VAT
                        </dd>
                      </div>
                    ))}
                  </dl>
                )}
              </Disclosure>
            </>
          ) : (
            <p>Catalogue unavailable: kit excluded from simulation.</p>
          )}
        </div>
        <Button type="button" variant="secondary" onClick={reset}>
          <RotateCcw size={16} aria-hidden />
          Reset assumptions
        </Button>
      </aside>
    </section>
  );
}
