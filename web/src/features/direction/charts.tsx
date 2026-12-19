import type { Job } from '@/contracts/snapshot';
import { CAPEX_LIMIT, euros } from '@/rules/common';
import { paybackMonths, roiMultiple } from './economics';
import { number, wholeEuros } from './evidence';
import styles from './direction.module.css';

function compactEuro(cents: number, signed = false): string {
  const abs = Math.abs(cents) / 100;
  const sign = cents < 0 ? '−' : signed && cents > 0 ? '+' : '';
  if (abs >= 1_000_000) return `${sign}€${(abs / 1_000_000).toFixed(2).replace(/\.00$/, '.0')}M`;
  if (abs >= 1_000) {
    const k = abs / 1_000;
    return `${sign}€${k >= 100 ? Math.round(k) : k.toFixed(1).replace(/\.0$/, '')}k`;
  }
  return `${sign}€${Math.round(abs)}`;
}

function pct(value: number, digits = 1): string {
  return `${value.toFixed(digits).replace(/\.0$/, '')}%`;
}

export function ProfitBridgeChart({
  renewalsCents,
  quotesCents,
  grossCents,
  fixedFeeCents,
  variableFeeCents,
  kitCostCents,
  netCents,
  targetCents,
  setupCents,
  monthlyCents,
  cashReleaseCents,
  cashDays,
}: {
  renewalsCents: number;
  quotesCents: number;
  grossCents: number;
  fixedFeeCents: number;
  variableFeeCents: number;
  kitCostCents: number;
  netCents: number;
  targetCents: number;
  setupCents: number;
  monthlyCents: number;
  cashReleaseCents?: number;
  cashDays?: number;
}) {
  const totalFees = fixedFeeCents + variableFeeCents;
  const afterFees = grossCents - totalFees;

  const steps = [
    {
      label: 'Renewals',
      from: 0,
      to: renewalsCents,
      display: compactEuro(renewalsCents),
      fill: 'var(--success)',
      total: false,
      connector: renewalsCents,
    },
    {
      label: '+ Quotes',
      from: renewalsCents,
      to: grossCents,
      display: compactEuro(quotesCents, true),
      fill: 'color-mix(in srgb, var(--success) 72%, var(--ink))',
      total: false,
      connector: grossCents,
    },
    {
      label: 'Gross',
      from: 0,
      to: grossCents,
      display: compactEuro(grossCents),
      fill: 'var(--ink)',
      total: true,
      connector: grossCents,
    },
    {
      label: '− Fees',
      from: afterFees,
      to: grossCents,
      display: compactEuro(-totalFees),
      fill: 'var(--copper)',
      total: false,
      connector: afterFees,
    },
    {
      label: '− Kit',
      from: afterFees - kitCostCents,
      to: afterFees,
      display: kitCostCents > 0 ? compactEuro(-kitCostCents) : '€0',
      fill: kitCostCents > CAPEX_LIMIT ? 'var(--danger)' : 'var(--muted)',
      total: false,
      connector: afterFees - kitCostCents,
    },
    {
      label: 'Net',
      from: 0,
      to: netCents,
      display: compactEuro(netCents),
      fill:
        netCents >= targetCents ? 'var(--success)' : netCents < 0 ? 'var(--danger)' : 'var(--ink)',
      total: true,
      connector: null,
    },
  ];

  const width = 660;
  const height = 276;
  const padLeft = 58;
  const padRight = 18;
  const padTop = 34;
  const padBottom = 42;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const maxData = Math.max(targetCents, grossCents, renewalsCents, netCents, 10_000_000);
  const minData = Math.min(0, netCents, afterFees - kitCostCents);
  const yMax = Math.ceil((maxData * 1.12) / 10_000_000) * 10_000_000;
  const yMin = minData < 0 ? Math.floor((minData * 1.2) / 10_000_000) * 10_000_000 : 0;
  const ySpan = Math.max(1, yMax - yMin);
  const yOf = (val: number) => padTop + ((yMax - val) / ySpan) * plotH;
  const zeroY = yOf(0);
  const targetY = yOf(targetCents);

  const slotW = plotW / steps.length;
  const barW = Math.min(62, slotW * 0.62);

  const gridTicks = [0, 0.25, 0.5, 0.75, 1]
    .map((f) => Math.round((yMax * f) / 25_000_000) * 25_000_000)
    .filter((v, i, arr) => v >= yMin && v <= yMax && arr.indexOf(v) === i);
  if (!gridTicks.includes(0)) gridTicks.unshift(0);

  const roi = roiMultiple(netCents, totalFees);
  const payback = paybackMonths(netCents, setupCents, monthlyCents);
  const paybackText =
    payback === null
      ? 'Not recovered'
      : payback < 1
        ? '< 1 month'
        : payback < 3
          ? `~${payback.toFixed(1)} mo (< 3)`
          : payback >= 60
            ? '60+ months'
            : `~${payback.toFixed(1)} months`;

  const underCap = setupCents < CAPEX_LIMIT;

  return (
    <figure className={styles.chartCard}>
      <div className={styles.chartHeader}>
        <div>
          <h3 className={styles.chartTitle}>Year-one contribution waterfall</h3>
          <p className={styles.chartSub}>Simulated excl. VAT · vs €1.0M annual safeguard target</p>
        </div>
      </div>

      <svg
        width="100%"
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={`Profit waterfall chart: Renewals ${compactEuro(renewalsCents)}, Quotes ${compactEuro(quotesCents)}, Gross ${compactEuro(grossCents)}, Fees ${compactEuro(-totalFees)}, Kit ${compactEuro(-kitCostCents)}, Net ${compactEuro(netCents)} against €1.0M target.`}
        className={styles.chartSvg}
      >
        {gridTicks.map((tick) => {
          const y = yOf(tick);
          return (
            <g key={tick}>
              <line
                x1={padLeft}
                x2={width - padRight}
                y1={y}
                y2={y}
                stroke={tick === 0 ? 'var(--ink)' : 'var(--line)'}
                strokeWidth={tick === 0 ? 1.25 : 1}
                vectorEffect="non-scaling-stroke"
              />
              <text
                x={padLeft - 8}
                y={y + 4}
                textAnchor="end"
                fill="var(--muted)"
                fontSize="11"
                fontFamily="var(--sans)"
              >
                {compactEuro(tick)}
              </text>
            </g>
          );
        })}

        {/* Safeguard target line */}
        <line
          x1={padLeft}
          x2={width - padRight}
          y1={targetY}
          y2={targetY}
          stroke="var(--copper)"
          strokeWidth={1.5}
          strokeDasharray="6 4"
          vectorEffect="non-scaling-stroke"
        />
        <text
          x={width - padRight}
          y={targetY - 7}
          textAnchor="end"
          fill="var(--copper)"
          fontSize="11"
          fontWeight="600"
          fontFamily="var(--sans)"
        >
          €1.0M safeguard target
        </text>

        {/* Connector rules & bars */}
        {steps.map((step, i) => {
          const cx = padLeft + slotW * i + slotW / 2;
          const x = cx - barW / 2;
          const yTop = yOf(Math.max(step.from, step.to));
          const yBot = yOf(Math.min(step.from, step.to));
          const barH = Math.max(2, yBot - yTop);
          const isNegativeBar = step.total ? step.to < 0 : step.to < step.from;
          const labelY = isNegativeBar && step.total ? yBot + 14 : yTop - 7;
          const nextCx = i < steps.length - 1 ? padLeft + slotW * (i + 1) + slotW / 2 : null;

          return (
            <g key={step.label}>
              {nextCx !== null && step.connector !== null && (
                <line
                  x1={x + barW}
                  x2={nextCx - barW / 2}
                  y1={yOf(step.connector)}
                  y2={yOf(step.connector)}
                  stroke="var(--muted)"
                  strokeOpacity={0.55}
                  strokeWidth={1}
                  strokeDasharray="3 3"
                  vectorEffect="non-scaling-stroke"
                />
              )}
              <rect
                x={x}
                y={yTop}
                width={barW}
                height={barH}
                rx={2}
                fill={step.fill}
                stroke={step.total ? 'var(--ink)' : 'none'}
                strokeWidth={step.total ? 0.75 : 0}
                vectorEffect="non-scaling-stroke"
              />
              <text
                x={cx}
                y={Math.max(14, Math.min(height - 29, labelY))}
                textAnchor="middle"
                fill="var(--ink)"
                fontSize="11.5"
                fontWeight="600"
                fontFamily="var(--sans)"
              >
                {step.display}
              </text>
              <text
                x={cx}
                y={height - 16}
                textAnchor="middle"
                fill="var(--muted)"
                fontSize="12"
                fontWeight={step.total ? '600' : '500'}
                fontFamily="var(--sans)"
              >
                {step.label}
              </text>
            </g>
          );
        })}

        {/* Emphasize zero line above negative overlaps */}
        <line
          x1={padLeft}
          x2={width - padRight}
          y1={zeroY}
          y2={zeroY}
          stroke="var(--ink)"
          strokeWidth={1}
          vectorEffect="non-scaling-stroke"
        />
      </svg>

      {cashReleaseCents !== undefined && cashReleaseCents > 0 && (
        <div className={styles.bfrPill}>
          <span className={styles.bfrLabel}>
            Working capital release (BFR, excluded from profit)
          </span>
          <strong>
            +{wholeEuros(cashReleaseCents)} incl. VAT one-off
            {cashDays !== undefined ? ` · −${cashDays} d` : ''}
          </strong>
        </div>
      )}

      <div className={styles.roiStrip}>
        <div className={styles.roiCell}>
          <span className={styles.roiLabel}>Net ROI multiple</span>
          <strong className={styles.roiValue}>{roi !== null ? `~${roi.toFixed(1)}×` : '—'}</strong>
          <span className={styles.roiHint}>simulated, not guaranteed</span>
        </div>
        <div className={styles.roiCell}>
          <span className={styles.roiLabel}>Setup vs court cap</span>
          <strong className={styles.roiValue} data-tone={underCap ? 'ok' : 'warn'}>
            {euros(setupCents)} {underCap ? '<' : '≥'} {euros(CAPEX_LIMIT)}
          </strong>
          <span className={styles.roiHint}>Me Dorval capex limit</span>
        </div>
        <div className={styles.roiCell}>
          <span className={styles.roiLabel}>Run-rate payback</span>
          <strong className={styles.roiValue}>{paybackText}</strong>
          <span className={styles.roiHint}>at simulated run-rate · not guaranteed</span>
        </div>
      </div>
    </figure>
  );
}

export function KitCoverageChart({
  baselineUses,
  addedUses,
  totalUses,
  kitCostCents,
  kitBudgetCents,
  capCents = CAPEX_LIMIT,
}: {
  baselineUses: number;
  addedUses: number;
  totalUses: number;
  kitCostCents: number;
  kitBudgetCents: number;
  capCents?: number;
}) {
  if (totalUses <= 0) return null;
  const baselinePct = (baselineUses / totalUses) * 100;
  const simulatedPct = ((baselineUses + addedUses) / totalUses) * 100;
  const deltaPct = simulatedPct - baselinePct;

  const width = 420;
  const barY = 18;
  const barH = 22;
  const baseW = (width * baselinePct) / 100;
  const addW = (width * deltaPct) / 100;

  const maxCapBar = Math.max(capCents * 2, kitBudgetCents, kitCostCents, 2_000_000);
  const capX = (capCents / maxCapBar) * width;
  const spendW = Math.min(width, (kitCostCents / maxCapBar) * width);
  const overCap = kitCostCents > capCents;

  return (
    <figure className={styles.chartCardCompact}>
      <div className={styles.chartHeader}>
        <span className={styles.chartSub}>Installed part lines covered</span>
        <strong className={styles.chartInlineStat}>
          {pct(baselinePct)} → {pct(simulatedPct)}
          {deltaPct > 0 && <span className={styles.toneSuccess}> (+{pct(deltaPct)})</span>}
        </strong>
      </div>
      <svg
        width="100%"
        viewBox={`0 0 ${width} 56`}
        role="img"
        aria-label={`Kit coverage moves from ${pct(baselinePct)} baseline to ${pct(simulatedPct)} simulated of ${number(totalUses)} installed part lines.`}
        className={styles.chartSvg}
      >
        <rect
          x={0}
          y={barY}
          width={width}
          height={barH}
          rx={2}
          fill="var(--paper)"
          stroke="var(--line)"
          vectorEffect="non-scaling-stroke"
        />
        <rect x={0} y={barY} width={Math.max(0, baseW)} height={barH} fill="var(--ink)" />
        {addW > 0 && <rect x={baseW} y={barY} width={addW} height={barH} fill="var(--success)" />}
        <text x={0} y={12} fill="var(--muted)" fontSize="10.5" fontFamily="var(--sans)">
          0%
        </text>
        <text
          x={width / 2}
          y={12}
          textAnchor="middle"
          fill="var(--muted)"
          fontSize="10.5"
          fontFamily="var(--sans)"
        >
          50%
        </text>
        <text
          x={width}
          y={12}
          textAnchor="end"
          fill="var(--muted)"
          fontSize="10.5"
          fontFamily="var(--sans)"
        >
          100%
        </text>
        <text x={0} y={53} fill="var(--muted)" fontSize="10.5" fontFamily="var(--sans)">
          2019 kit: {number(baselineUses)} lines
        </text>
        <text
          x={width}
          y={53}
          textAnchor="end"
          fill={addedUses > 0 ? 'var(--success)' : 'var(--muted)'}
          fontSize="10.5"
          fontWeight={addedUses > 0 ? '600' : '400'}
          fontFamily="var(--sans)"
        >
          +{number(addedUses)} lines added
        </text>
      </svg>

      {kitBudgetCents > 0 && (
        <div className={styles.capMeter}>
          <div className={styles.chartHeader}>
            <span className={styles.chartSub}>Selected kit vs €10k cap</span>
            <strong className={overCap ? styles.toneDanger : styles.chartInlineStat}>
              {euros(kitCostCents)} / {euros(capCents)}
            </strong>
          </div>
          <svg
            width="100%"
            viewBox={`0 0 ${width} 26`}
            role="img"
            aria-label={`Selected kit cost ${euros(kitCostCents)} compared with ${euros(capCents)} Me Dorval approval cap.`}
            className={styles.chartSvg}
          >
            <rect
              x={0}
              y={8}
              width={width}
              height={10}
              rx={2}
              fill="var(--paper)"
              stroke="var(--line)"
              vectorEffect="non-scaling-stroke"
            />
            <rect
              x={0}
              y={8}
              width={Math.max(2, spendW)}
              height={10}
              rx={2}
              fill={overCap ? 'var(--danger)' : 'var(--copper)'}
            />
            <line
              x1={capX}
              x2={capX}
              y1={2}
              y2={24}
              stroke="var(--ink)"
              strokeWidth={1.5}
              strokeDasharray="3 2"
              vectorEffect="non-scaling-stroke"
            />
          </svg>
        </div>
      )}
    </figure>
  );
}

export function CashAgingChart({
  openCents,
  overdueCents,
  over90Cents,
  dailyCents,
  days,
  maxDays,
}: {
  openCents: number;
  overdueCents?: number;
  over90Cents?: number;
  dailyCents: number;
  days: number;
  maxDays: number;
}) {
  const hasAging = openCents > 0 && (overdueCents !== undefined || over90Cents !== undefined);
  const over90 = hasAging ? Math.min(openCents, Math.max(0, over90Cents ?? 0)) : 0;
  const overdueTotal = hasAging ? Math.min(openCents, Math.max(over90, overdueCents ?? over90)) : 0;
  const overdue1to90 = Math.max(0, overdueTotal - over90);
  const current = Math.max(0, openCents - overdueTotal);

  const curveMaxDays = Math.max(1, maxDays);
  const selectedDays = Math.max(0, Math.min(days, curveMaxDays));
  const maxRelease = curveMaxDays * dailyCents;
  const selectedRelease = selectedDays * dailyCents;

  const w = 620;
  const h = 190;
  const padL = 58;
  const padR = 24;
  const padT = 26;
  const padB = 34;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;
  const xOf = (d: number) => padL + (d / curveMaxDays) * plotW;
  const yOf = (val: number) => padT + plotH - (maxRelease > 0 ? (val / maxRelease) * plotH : 0);
  const sx = xOf(selectedDays);
  const sy = yOf(selectedRelease);
  const xTicks = [0, 0.33, 0.66, 1]
    .map((f) => Math.round(curveMaxDays * f))
    .filter((v, i, arr) => arr.indexOf(v) === i);
  const yTicks = [0, maxRelease / 2, maxRelease];
  const labelAnchor = selectedDays > curveMaxDays * 0.72 ? 'end' : 'start';
  const labelDx = selectedDays > curveMaxDays * 0.72 ? -10 : 10;

  return (
    <div className={styles.chartStack}>
      {hasAging && (
        <figure className={styles.chartCard}>
          <div className={styles.chartHeader}>
            <div>
              <h3 className={styles.chartTitle}>Receivables aging breakdown</h3>
              <p className={styles.chartSub}>Share of reconstructed open balance (incl. VAT)</p>
            </div>
          </div>
          <svg
            width="100%"
            viewBox="0 0 600 32"
            role="img"
            aria-label={`Aging breakdown: Current ${pct((current / openCents) * 100)}, Overdue 1 to 90 days ${pct((overdue1to90 / openCents) * 100)}, Overdue over 90 days ${pct((over90 / openCents) * 100)}.`}
            className={styles.chartSvg}
          >
            <rect x={0} y={4} width={(600 * current) / openCents} height={24} fill="var(--ink)" />
            <rect
              x={(600 * current) / openCents}
              y={4}
              width={(600 * overdue1to90) / openCents}
              height={24}
              fill="var(--copper)"
            />
            <rect
              x={(600 * (current + overdue1to90)) / openCents}
              y={4}
              width={(600 * over90) / openCents}
              height={24}
              fill="var(--danger)"
            />
          </svg>
          <div className={styles.chartLegend}>
            <span>
              <i className={styles.chartSwatch} style={{ background: 'var(--ink)' }} />
              Current · {compactEuro(current)} ({pct((current / openCents) * 100)})
            </span>
            <span>
              <i className={styles.chartSwatch} style={{ background: 'var(--copper)' }} />
              Overdue 1–90d · {compactEuro(overdue1to90)} ({pct((overdue1to90 / openCents) * 100)})
            </span>
            <span>
              <i className={styles.chartSwatch} style={{ background: 'var(--danger)' }} />
              Overdue &gt; 90d · {compactEuro(over90)} ({pct((over90 / openCents) * 100)})
            </span>
          </div>
        </figure>
      )}

      {maxDays > 0 && dailyCents > 0 && (
        <figure className={styles.chartCard}>
          <div className={styles.chartHeader}>
            <div>
              <h3 className={styles.chartTitle}>DSO release curve (0 to {curveMaxDays} days)</h3>
              <p className={styles.chartSub}>
                Cumulative one-off working capital released at steady daily receipts
              </p>
            </div>
          </div>
          <svg
            width="100%"
            viewBox={`0 0 ${w} ${h}`}
            role="img"
            aria-label={`Cumulative cash release curve from 0 to ${curveMaxDays} days saved. At ${selectedDays} days saved, ${compactEuro(selectedRelease)} is released.`}
            className={styles.chartSvg}
          >
            {yTicks.map((tick, idx) => (
              <g key={idx}>
                <line
                  x1={padL}
                  x2={w - padR}
                  y1={yOf(tick)}
                  y2={yOf(tick)}
                  stroke={tick === 0 ? 'var(--ink)' : 'var(--line)'}
                  vectorEffect="non-scaling-stroke"
                />
                <text
                  x={padL - 8}
                  y={yOf(tick) + 4}
                  textAnchor="end"
                  fill="var(--muted)"
                  fontSize="11"
                  fontFamily="var(--sans)"
                >
                  {compactEuro(tick)}
                </text>
              </g>
            ))}

            {xTicks.map((d) => (
              <text
                key={d}
                x={xOf(d)}
                y={h - 10}
                textAnchor="middle"
                fill="var(--muted)"
                fontSize="11"
                fontFamily="var(--sans)"
              >
                {d === 0 ? '0d' : `−${d}d`}
              </text>
            ))}

            {/* Shaded released area up to selected days */}
            <polygon
              points={`${xOf(0)},${yOf(0)} ${sx},${sy} ${sx},${yOf(0)}`}
              fill="color-mix(in srgb, var(--success) 16%, transparent)"
            />

            {/* Full curve */}
            <polyline
              fill="none"
              stroke="var(--ink)"
              strokeWidth={2}
              vectorEffect="non-scaling-stroke"
              points={`${xOf(0)},${yOf(0)} ${xOf(curveMaxDays)},${yOf(maxRelease)}`}
            />

            {/* Active selection guides */}
            <line
              x1={sx}
              x2={sx}
              y1={sy}
              y2={yOf(0)}
              stroke="var(--copper)"
              strokeDasharray="4 3"
              vectorEffect="non-scaling-stroke"
            />
            <line
              x1={padL}
              x2={sx}
              y1={sy}
              y2={sy}
              stroke="var(--copper)"
              strokeDasharray="4 3"
              vectorEffect="non-scaling-stroke"
            />
            <circle
              cx={sx}
              cy={sy}
              r={5.5}
              fill="var(--copper)"
              stroke="var(--paper)"
              strokeWidth={2}
            />
            <text
              x={sx + labelDx}
              y={Math.max(16, sy - 9)}
              textAnchor={labelAnchor}
              fill="var(--ink)"
              fontSize="11.5"
              fontWeight="600"
              fontFamily="var(--sans)"
            >
              −{selectedDays} d · {compactEuro(selectedRelease)}
            </text>
          </svg>
        </figure>
      )}
    </div>
  );
}

export function AircallLoadChart({
  bands,
  mondayPeakPct,
  returns,
  r404a,
}: {
  bands: { label: string; ratePct: number; missed: number; count: number }[];
  mondayPeakPct?: number | null;
  returns?: {
    idf?: { ratePct: number; returns: number; repairs: number };
    lyon?: { ratePct: number; returns: number; repairs: number };
  };
  r404a?: { known: number; unknown: number };
}) {
  if (!bands.length && !returns?.idf && !returns?.lyon && !r404a) return null;

  const w = 620;
  const h = 230;
  const padL = 44;
  const padR = 16;
  const padT = 32;
  const padB = 50;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;
  const maxRate = Math.max(40, ...bands.map((b) => b.ratePct), mondayPeakPct ?? 0);
  const yMax = Math.ceil(maxRate / 10) * 10;
  const yOf = (val: number) => padT + ((yMax - val) / yMax) * plotH;
  const slotW = bands.length ? plotW / bands.length : plotW;
  const barW = Math.min(72, slotW * 0.56);
  const trendPoints = bands
    .map((b, i) => `${padL + slotW * i + slotW / 2},${yOf(b.ratePct)}`)
    .join(' ');
  const yTicks = [0, 10, 20, 30, 40, 50].filter((t) => t <= yMax);

  const r404aTotal = r404a ? r404a.known + r404a.unknown : 0;

  return (
    <div className={styles.chartStack}>
      {bands.length > 0 && (
        <figure className={styles.chartCard}>
          <div className={styles.chartHeader}>
            <div>
              <h3 className={styles.chartTitle}>Missed-call rate by hourly load</h3>
              <p className={styles.chartSub}>
                Customer service Île-de-France · trend across volume bands
              </p>
            </div>
          </div>
          <svg
            width="100%"
            viewBox={`0 0 ${w} ${h}`}
            role="img"
            aria-label={`Missed-call rate across hourly load bands: ${bands.map((b) => `${b.label} calls per hour at ${pct(b.ratePct)}`).join(', ')}.`}
            className={styles.chartSvg}
          >
            {yTicks.map((tick) => (
              <g key={tick}>
                <line
                  x1={padL}
                  x2={w - padR}
                  y1={yOf(tick)}
                  y2={yOf(tick)}
                  stroke={tick === 0 ? 'var(--ink)' : 'var(--line)'}
                  vectorEffect="non-scaling-stroke"
                />
                <text
                  x={padL - 8}
                  y={yOf(tick) + 4}
                  textAnchor="end"
                  fill="var(--muted)"
                  fontSize="11"
                  fontFamily="var(--sans)"
                >
                  {tick}%
                </text>
              </g>
            ))}

            {bands.map((b, i) => {
              const cx = padL + slotW * i + slotW / 2;
              const y = yOf(b.ratePct);
              const barH = Math.max(2, yOf(0) - y);
              return (
                <g key={b.label}>
                  <rect
                    x={cx - barW / 2}
                    y={y}
                    width={barW}
                    height={barH}
                    rx={2}
                    fill={b.ratePct >= 30 ? 'var(--danger)' : 'var(--ink)'}
                    opacity={0.9}
                  />
                  <text
                    x={cx}
                    y={y - 8}
                    textAnchor="middle"
                    fill="var(--ink)"
                    fontSize="11.5"
                    fontWeight="600"
                    fontFamily="var(--sans)"
                  >
                    {number(b.ratePct)}%
                  </text>
                  <text
                    x={cx}
                    y={h - 26}
                    textAnchor="middle"
                    fill="var(--ink)"
                    fontSize="11.5"
                    fontWeight="600"
                    fontFamily="var(--sans)"
                  >
                    {b.label} calls/h
                  </text>
                  <text
                    x={cx}
                    y={h - 10}
                    textAnchor="middle"
                    fill="var(--muted)"
                    fontSize="10.5"
                    fontFamily="var(--sans)"
                  >
                    {number(b.missed)} / {number(b.count)}
                  </text>
                </g>
              );
            })}

            <polyline
              fill="none"
              stroke="var(--copper)"
              strokeWidth={2}
              vectorEffect="non-scaling-stroke"
              points={trendPoints}
            />
            {bands.map((b, i) => {
              const cx = padL + slotW * i + slotW / 2;
              return (
                <circle
                  key={`pt-${b.label}`}
                  cx={cx}
                  cy={yOf(b.ratePct)}
                  r={4}
                  fill="var(--copper)"
                  stroke="var(--paper)"
                  strokeWidth={1.5}
                />
              );
            })}

            {mondayPeakPct != null && (
              <>
                <line
                  x1={padL}
                  x2={w - padR}
                  y1={yOf(mondayPeakPct)}
                  y2={yOf(mondayPeakPct)}
                  stroke="var(--copper)"
                  strokeWidth={1.5}
                  strokeDasharray="6 4"
                  vectorEffect="non-scaling-stroke"
                />
                <text
                  x={padL + 6}
                  y={yOf(mondayPeakPct) - 6}
                  fill="var(--copper)"
                  fontSize="11"
                  fontWeight="600"
                  fontFamily="var(--sans)"
                >
                  Monday 08–10 peak: {pct(mondayPeakPct)}
                </text>
              </>
            )}
          </svg>
        </figure>
      )}

      {(returns?.idf || returns?.lyon || (r404a && r404aTotal > 0)) && (
        <div className={styles.pairedCharts}>
          {(returns?.idf || returns?.lyon) && (
            <figure className={styles.chartCard}>
              <h3 className={styles.chartTitle}>Return-visit rate by branch</h3>
              <p className={styles.chartSub}>Returns ÷ repairs (all rows, scale 0–50%)</p>
              <div className={styles.hbarList}>
                {[
                  { name: 'Paris (IDF)', data: returns.idf, color: 'var(--ink)' },
                  { name: 'Lyon', data: returns.lyon, color: 'var(--copper)' },
                ]
                  .filter(
                    (
                      row,
                    ): row is {
                      name: string;
                      data: { ratePct: number; returns: number; repairs: number };
                      color: string;
                    } => !!row.data,
                  )
                  .map((row) => (
                    <div key={row.name} className={styles.hbarRow}>
                      <div className={styles.hbarMeta}>
                        <span>{row.name}</span>
                        <strong>{pct(row.data.ratePct)}</strong>
                      </div>
                      <svg
                        width="100%"
                        viewBox="0 0 260 16"
                        role="img"
                        aria-label={`${row.name} return rate ${pct(row.data.ratePct)} (${number(row.data.returns)} of ${number(row.data.repairs)}).`}
                        className={styles.chartSvg}
                      >
                        <rect
                          x={0}
                          y={2}
                          width={260}
                          height={12}
                          rx={2}
                          fill="var(--paper)"
                          stroke="var(--line)"
                          vectorEffect="non-scaling-stroke"
                        />
                        <rect
                          x={0}
                          y={2}
                          width={Math.min(260, (row.data.ratePct / 50) * 260)}
                          height={12}
                          rx={2}
                          fill={row.color}
                        />
                      </svg>
                    </div>
                  ))}
              </div>
            </figure>
          )}

          {r404a && r404aTotal > 0 && (
            <figure className={styles.chartCard}>
              <h3 className={styles.chartTitle}>R404A refrigerant charge records</h3>
              <p className={styles.chartSub}>{number(r404aTotal)} tracked R404A units</p>
              <svg
                width="100%"
                viewBox="0 0 260 28"
                role="img"
                aria-label={`R404A charge records: ${number(r404a.known)} known (${pct((r404a.known / r404aTotal) * 100)}), ${number(r404a.unknown)} unknown (${pct((r404a.unknown / r404aTotal) * 100)}).`}
                className={styles.chartSvg}
                style={{ marginTop: 10 }}
              >
                <rect
                  x={0}
                  y={4}
                  width={(260 * r404a.known) / r404aTotal}
                  height={20}
                  fill="var(--success)"
                />
                <rect
                  x={(260 * r404a.known) / r404aTotal}
                  y={4}
                  width={(260 * r404a.unknown) / r404aTotal}
                  height={20}
                  fill="var(--danger)"
                />
              </svg>
              <div className={styles.chartLegend}>
                <span>
                  <i className={styles.chartSwatch} style={{ background: 'var(--success)' }} />
                  Known · {number(r404a.known)} ({pct((r404a.known / r404aTotal) * 100)})
                </span>
                <span>
                  <i className={styles.chartSwatch} style={{ background: 'var(--danger)' }} />
                  Unknown · {number(r404a.unknown)} ({pct((r404a.unknown / r404aTotal) * 100)})
                </span>
              </div>
            </figure>
          )}
        </div>
      )}
    </div>
  );
}

export function ScheduleMixChart({ jobs }: { jobs: readonly Job[] }) {
  if (!jobs.length) return null;
  const siteRows = (
    [
      { label: 'Paris', branch: 'Gennevilliers' },
      { label: 'Lyon', branch: 'Vénissieux' },
    ] as const
  ).map(({ label, branch }) => {
    const local = jobs.filter((j) => j.branch === branch);
    return {
      label,
      total: local.length,
      inProgress: local.filter((j) => j.status === 'en_cours').length,
      scheduled: local.filter((j) => j.status === 'planifiee').length,
      waiting: local.filter((j) => j.status === 'en_attente_piece').length,
      p1: local.filter((j) => j.priority === 'P1').length,
      p2: local.filter((j) => j.priority === 'P2').length,
      p3: local.filter((j) => j.priority === 'P3').length,
    };
  });

  const totals = {
    inProgress: siteRows.reduce((s, r) => s + r.inProgress, 0),
    scheduled: siteRows.reduce((s, r) => s + r.scheduled, 0),
    waiting: siteRows.reduce((s, r) => s + r.waiting, 0),
    p1: siteRows.reduce((s, r) => s + r.p1, 0),
    p2: siteRows.reduce((s, r) => s + r.p2, 0),
    p3: siteRows.reduce((s, r) => s + r.p3, 0),
  };

  const renderPair = (
    title: string,
    segments: (row: (typeof siteRows)[number]) => { value: number; color: string; name: string }[],
    legend: { name: string; count: number; color: string }[],
  ) => (
    <div className={styles.mixBlock}>
      <h4 className={styles.mixTitle}>{title}</h4>
      {siteRows.map((row) => {
        const segs = segments(row);
        const total = Math.max(1, row.total);
        let offset = 0;
        return (
          <div key={row.label} className={styles.mixRow}>
            <span className={styles.mixBranch}>{row.label}</span>
            <svg
              width="100%"
              viewBox="0 0 240 16"
              role="img"
              aria-label={`${row.label} ${title.toLowerCase()}: ${segs.map((s) => `${s.name} ${s.value}`).join(', ')}.`}
              className={styles.chartSvg}
            >
              {row.total === 0 ? (
                <rect
                  x={0}
                  y={2}
                  width={240}
                  height={12}
                  rx={2}
                  fill="var(--paper)"
                  stroke="var(--line)"
                  vectorEffect="non-scaling-stroke"
                />
              ) : (
                segs.map((s) => {
                  const sw = (s.value / total) * 240;
                  const x = offset;
                  offset += sw;
                  return <rect key={s.name} x={x} y={2} width={sw} height={12} fill={s.color} />;
                })
              )}
            </svg>
            <span className={styles.mixCount}>{row.total}</span>
          </div>
        );
      })}
      <div className={styles.chartLegend}>
        {legend.map((item) => (
          <span key={item.name}>
            <i className={styles.chartSwatch} style={{ background: item.color }} />
            {item.name} ({item.count})
          </span>
        ))}
      </div>
    </div>
  );

  return (
    <figure className={styles.chartCard} style={{ textAlign: 'left', margin: '16px 0' }}>
      <div className={styles.chartHeader}>
        <div>
          <h3 className={styles.chartTitle}>Live schedule mix · {jobs.length} jobs</h3>
          <p className={styles.chartSub}>Status and priority split across Paris and Lyon</p>
        </div>
      </div>
      <div className={styles.pairedCharts}>
        {renderPair(
          'By status',
          (r) => [
            { value: r.inProgress, color: 'var(--copper)', name: 'In progress' },
            { value: r.scheduled, color: 'var(--ink)', name: 'Scheduled' },
            { value: r.waiting, color: 'var(--danger)', name: 'Waiting for parts' },
          ],
          [
            { name: 'In progress', count: totals.inProgress, color: 'var(--copper)' },
            { name: 'Scheduled', count: totals.scheduled, color: 'var(--ink)' },
            { name: 'Waiting for parts', count: totals.waiting, color: 'var(--danger)' },
          ],
        )}
        {renderPair(
          'By priority',
          (r) => [
            { value: r.p1, color: 'var(--danger)', name: 'P1' },
            { value: r.p2, color: 'var(--copper)', name: 'P2' },
            { value: r.p3, color: 'var(--muted)', name: 'P3' },
          ],
          [
            { name: 'P1', count: totals.p1, color: 'var(--danger)' },
            { name: 'P2', count: totals.p2, color: 'var(--copper)' },
            { name: 'P3', count: totals.p3, color: 'var(--muted)' },
          ],
        )}
      </div>
    </figure>
  );
}

const VERIFIED_PNL = [
  { year: '2024', revenueM: 12.21, ebeK: 120, netK: -180, forecast: false },
  { year: '2025', revenueM: 13.08, ebeK: 50, netK: -410, forecast: false },
  { year: '2026*', revenueM: 14.15, ebeK: -50, netK: -660, forecast: true },
] as const;

export function PnlTrajectoryChart() {
  const revW = 310;
  const revH = 200;
  const revPadL = 44;
  const revPadR = 16;
  const revPadT = 28;
  const revPadB = 34;
  const revPlotW = revW - revPadL - revPadR;
  const revPlotH = revH - revPadT - revPadB;
  const revMax = 16;
  const revY = (v: number) => revPadT + ((revMax - v) / revMax) * revPlotH;
  const revSlot = revPlotW / VERIFIED_PNL.length;
  const revBarW = 46;

  const netMin = -800;
  const netMax = 250;
  const netSpan = netMax - netMin;
  const netY = (v: number) => revPadT + ((netMax - v) / netSpan) * revPlotH;
  const netZero = netY(0);
  const netTicks = [-600, -400, -200, 0, 200];

  return (
    <figure className={`${styles.chartCard} ${styles.pnlSpan}`}>
      <div className={styles.chartHeader}>
        <div>
          <h3 className={styles.chartTitle}>Growing revenue, collapsing profit (2024–2026)</h3>
          <p className={styles.chartSub}>
            Revenue rises +15.9% while net income falls from −€180k to −€660k
          </p>
        </div>
      </div>

      <div className={styles.pairedCharts}>
        <div>
          <h4 className={styles.mixTitle}>Revenue (€M)</h4>
          <svg
            width="100%"
            viewBox={`0 0 ${revW} ${revH}`}
            role="img"
            aria-label="Verified revenue trajectory: 2024 €12.21M, 2025 €13.08M, 2026 forecast €14.15M."
            className={styles.chartSvg}
          >
            {[0, 4, 8, 12, 16].map((t) => (
              <g key={t}>
                <line
                  x1={revPadL}
                  x2={revW - revPadR}
                  y1={revY(t)}
                  y2={revY(t)}
                  stroke={t === 0 ? 'var(--ink)' : 'var(--line)'}
                  vectorEffect="non-scaling-stroke"
                />
                <text
                  x={revPadL - 6}
                  y={revY(t) + 4}
                  textAnchor="end"
                  fill="var(--muted)"
                  fontSize="10.5"
                  fontFamily="var(--sans)"
                >
                  €{t}M
                </text>
              </g>
            ))}
            {VERIFIED_PNL.map((row, i) => {
              const cx = revPadL + revSlot * i + revSlot / 2;
              const y = revY(row.revenueM);
              return (
                <g key={row.year}>
                  <rect
                    x={cx - revBarW / 2}
                    y={y}
                    width={revBarW}
                    height={revY(0) - y}
                    rx={2}
                    fill={
                      row.forecast
                        ? 'color-mix(in srgb, var(--ink) 74%, var(--paper))'
                        : 'var(--ink)'
                    }
                    stroke={row.forecast ? 'var(--ink)' : 'none'}
                    strokeDasharray={row.forecast ? '4 3' : undefined}
                    vectorEffect="non-scaling-stroke"
                  />
                  <text
                    x={cx}
                    y={y - 7}
                    textAnchor="middle"
                    fill="var(--ink)"
                    fontSize="11.5"
                    fontWeight="600"
                    fontFamily="var(--sans)"
                  >
                    €{row.revenueM.toFixed(2)}M
                  </text>
                  <text
                    x={cx}
                    y={revH - 12}
                    textAnchor="middle"
                    fill="var(--muted)"
                    fontSize="11.5"
                    fontWeight="600"
                    fontFamily="var(--sans)"
                  >
                    {row.year}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>

        <div>
          <h4 className={styles.mixTitle}>Net income &amp; EBE (€k)</h4>
          <svg
            width="100%"
            viewBox={`0 0 ${revW} ${revH}`}
            role="img"
            aria-label="Verified net income and EBE: 2024 −€180k net / +€120k EBE, 2025 −€410k net / +€50k EBE, 2026 forecast −€660k net / −€50k EBE."
            className={styles.chartSvg}
          >
            {netTicks.map((t) => (
              <g key={t}>
                <line
                  x1={revPadL}
                  x2={revW - revPadR}
                  y1={netY(t)}
                  y2={netY(t)}
                  stroke={t === 0 ? 'var(--ink)' : 'var(--line)'}
                  strokeWidth={t === 0 ? 1.25 : 1}
                  vectorEffect="non-scaling-stroke"
                />
                <text
                  x={revPadL - 6}
                  y={netY(t) + 4}
                  textAnchor="end"
                  fill="var(--muted)"
                  fontSize="10.5"
                  fontFamily="var(--sans)"
                >
                  {t < 0 ? `−€${Math.abs(t)}k` : t === 0 ? '€0' : `+€${t}k`}
                </text>
              </g>
            ))}
            {VERIFIED_PNL.map((row, i) => {
              const cx = revPadL + revSlot * i + revSlot / 2;
              const ebeTop = Math.min(netZero, netY(row.ebeK));
              const ebeH = Math.max(2, Math.abs(netY(row.ebeK) - netZero));
              const netTop = Math.min(netZero, netY(row.netK));
              const netH = Math.max(2, Math.abs(netY(row.netK) - netZero));
              return (
                <g key={row.year}>
                  <rect
                    x={cx - 24}
                    y={ebeTop}
                    width={20}
                    height={ebeH}
                    rx={2}
                    fill={row.ebeK >= 0 ? 'var(--success)' : 'var(--copper)'}
                  />
                  <rect
                    x={cx + 2}
                    y={netTop}
                    width={22}
                    height={netH}
                    rx={2}
                    fill="var(--danger)"
                    stroke={row.forecast ? 'var(--ink)' : 'none'}
                    strokeDasharray={row.forecast ? '4 2' : undefined}
                    vectorEffect="non-scaling-stroke"
                  />
                  <text
                    x={cx - 14}
                    y={row.ebeK >= 0 ? ebeTop - 5 : ebeTop + ebeH + 12}
                    textAnchor="middle"
                    fill="var(--muted)"
                    fontSize="10"
                    fontWeight="600"
                    fontFamily="var(--sans)"
                  >
                    {row.ebeK >= 0 ? `+€${row.ebeK}k` : `−€${Math.abs(row.ebeK)}k`}
                  </text>
                  <text
                    x={cx + 13}
                    y={netTop + netH + 13}
                    textAnchor="middle"
                    fill="var(--danger)"
                    fontSize="10.5"
                    fontWeight="600"
                    fontFamily="var(--sans)"
                  >
                    −€{Math.abs(row.netK)}k
                  </text>
                  <text
                    x={cx}
                    y={revH - 10}
                    textAnchor="middle"
                    fill="var(--muted)"
                    fontSize="11.5"
                    fontWeight="600"
                    fontFamily="var(--sans)"
                  >
                    {row.year}
                  </text>
                </g>
              );
            })}
          </svg>
          <div className={styles.chartLegend}>
            <span>
              <i className={styles.chartSwatch} style={{ background: 'var(--success)' }} />
              EBE (EBITDA)
            </span>
            <span>
              <i className={styles.chartSwatch} style={{ background: 'var(--danger)' }} />
              Net income
            </span>
          </div>
        </div>
      </div>
      <figcaption className={styles.chartCaption}>
        Source: simplified consolidated accounts, November 2026 (*2026 forecast based on 11 actual
        months).
      </figcaption>
    </figure>
  );
}
