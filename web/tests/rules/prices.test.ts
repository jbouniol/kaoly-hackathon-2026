import { describe, expect, it } from 'vitest';
import type { Catalog, Job } from '../../src/contracts/snapshot';
import { coverage, type Coverage } from '../../src/rules/coverage';
import { priceParts, priceVisit, type PriceInput } from '../../src/rules/prices';

const contract: NonNullable<Job['contract']> = {
  id: 'CT-LY-1398',
  clientRef: '411LY2090',
  tier: 'Confort',
  start: '2023-03-01',
  end: '2025-02-28',
  status: 'échu non renouvelé',
  annualCents: 205000,
};
const lyon = {
  asset: { id: 'EQ-279388', contractId: contract.id },
  clientRef: contract.clientRef,
  contract,
  date: '2026-12-04',
};
const catalog: Catalog = {
  claims: [],
  parts: {
    'REGUL-KAL-100': {
      ref: 'REGUL-KAL-100',
      label: 'Régulateur électronique / carte de commande Kalda 100',
      family: 'REGUL',
      brand: 'Kalda',
      buyCents: 13258,
      sellCents: 27122,
      stock: { Gennevilliers: 3, Vénissieux: 0 },
      vans: { E068: { qty: 1, target: 0 } },
      uses: 232,
    },
    'FLUID-UNI-107': {
      ref: 'FLUID-UNI-107',
      label: 'Recharge fluide frigorigène (kg)',
      family: 'FLUID',
      brand: '',
      buyCents: 2660,
      sellCents: 5647,
      stock: { Gennevilliers: 0, Vénissieux: 0 },
      vans: {},
      uses: 10,
    },
  },
};
const card = { ref: 'REGUL-KAL-100', state: 'installed', quantity: 1 } as const;
const needed = { ...card, state: 'needed' } as const;
const date = '2026-12-01';
const base: PriceInput = {
  branch: 'Gennevilliers',
  date,
  type: 'depannage',
  status: 'terminee',
  minutes: 61,
  parts: [],
  coverage: coverage({
    asset: { id: 'EQ-220114', contractId: null },
    clientRef: 'CLI-19895',
    contract: null,
    date,
  }),
};
function price(changes: Partial<PriceInput>) {
  return priceVisit({ ...base, ...changes }, catalog);
}
function covered(tier: NonNullable<Coverage['tier']>): Coverage {
  return coverage({ ...lyon, contract: { ...contract, tier, status: 'actif', end: null } });
}

describe('Coverage at the visit date', () => {
  it('does not extend expired coverage for PLAN-2026-0001', () => {
    expect(coverage(lyon)).toMatchObject({
      tier: null,
      blocked: false,
      reason: expect.stringContaining('28/02/2025'),
    });
  });
  it.each(['échu non renouvelé', 'résilié'] as const)(
    'includes both historical boundaries despite current status %s',
    (status) => {
      const at = (date: string) => coverage({ ...lyon, date, contract: { ...contract, status } });
      expect(at('2023-02-28').tier).toBeNull();
      expect(at(contract.start).tier).toBe('Confort');
      expect(at('2025-02-28').tier).toBe('Confort');
      expect(at('2025-03-01')).toMatchObject({ tier: null, blocked: false });
      expect(
        coverage({ ...lyon, contract: { ...contract, status, end: '2026-12-04' } }).blocked,
      ).toBe(true);
    },
  );
  it('requests an express renewal one month before expiry, including short months', () => {
    const active = { ...contract, status: 'actif', end: '2027-03-31' } as const;
    expect(coverage({ ...lyon, contract: active }).reason).toContain('28/02/2027');
  });
  it('blocks a client discrepancy flagged in the asset source, not an ordinary asset link', () => {
    const source = { table: 'parc/parc_equipements.csv', id: lyon.asset.id };
    expect(coverage({ ...lyon, sources: [source] }).blocked).toBe(false);
    const check = coverage({ ...lyon, sources: [{ ...source, field: 'client_ref' }] });
    expect(check.blocked).toBe(true);
    expect(check.reason).toContain('two different customers');
  });
  it('blocks missing links, free text, inconsistent parties, periods and statuses', () => {
    for (const change of [
      { asset: { id: 'la machine à glace', contractId: null }, contract: null },
      { asset: { ...lyon.asset, contractId: null } },
      { contract: null },
      { clientRef: 'CLI-19895' },
      { contract: { ...contract, end: null } },
      { contract: { ...contract, end: '2022-03-31' } },
      { contract: { ...contract, status: 'actif' as const } },
    ]) {
      const check = coverage({ ...lyon, ...change });
      expect(check.blocked).toBe(true);
      expect(price({ coverage: check })).toMatchObject({ amountCents: null, blocked: true });
    }
  });
});

describe('Visit prices in cents before VAT', () => {
  it.each([
    [1, 17100],
    [60, 17100],
    [61, 21700],
    [90, 21700],
    [91, 26300],
  ])('rounds %i minutes on PLAN-2026-0157 to %i cents', (minutes, amountCents) => {
    expect(price({ minutes })).toMatchObject({ amountCents, blocked: false });
  });
  it('values LY26-5539 and LY26-5540 separately, using the actual installation', () => {
    const historic = (date: string) => ({
      branch: 'Vénissieux' as const,
      date,
      coverage: coverage({ ...lyon, date }),
      asOf: '2026-11-30',
    });
    expect(
      price({ ...historic('2026-11-20'), minutes: 85, parts: [needed], reportDate: '2026-11-29' })
        .amountCents,
    ).toBe(19800);
    expect(
      price({
        ...historic('2026-11-23'),
        minutes: 29,
        type: 'revisite',
        parts: [card],
        reportDate: '2026-11-24',
      }).amountCents,
    ).toBe(35722);
  });
  it.each([
    ['Essentiel', 40922, 27122],
    ['Confort', 27122, 27122],
    ['Premium', 0, 0],
  ] as const)('applies %s to repairs and returns', (tier, repair, revisit) => {
    const options = { coverage: covered(tier), parts: [card] };
    expect(price(options).amountCents).toBe(repair);
    expect(price({ ...options, type: 'revisite', minutes: null }).amountCents).toBe(revisit);
  });
  it.each([
    ['2026-12-01', true],
    ['2026-12-05', false],
    ['2026-12-05', true],
  ] as const)('adds 50 percent to labor only once on %s with on-call %s', (date, onCall) => {
    expect(price({ date, onCall, parts: [card] }).amountCents).toBe(55722);
  });
  it('requires minutes only for billable labor and never bills canceled or pre-quote visits', () => {
    expect(price({ minutes: null }).blocked).toBe(true);
    expect(price({ status: 'annulee', asOf: date }).amountCents).toBe(0);
    expect(price({ type: 'visite_devis' }).amountCents).toBe(0);
    expect(price({ type: 'installation' }).amountCents).toBeNull();
    expect(price({ type: 'preventive', coverage: covered('Essentiel') }).amountCents).toBe(0);
    expect(price({ type: 'preventive' }).blocked).toBe(true);
  });
  it('charges only travel for an absent customer, flagging contradictory evidence', () => {
    const absent = { status: 'client_absent', minutes: null } as const;
    expect(price(absent).amountCents).toBe(7900);
    expect(price({ ...absent, branch: 'Vénissieux' }).amountCents).toBe(6900);
    expect(price({ ...absent, coverage: covered('Essentiel') }).amountCents).toBe(0);
    expect(price({ ...absent, type: 'revisite' }).blocked).toBe(true);
    expect(price({ ...absent, parts: [card] }).blocked).toBe(true);
  });
  it('uses the flat leak-test fee independently of labor and travel', () => {
    const test = { type: 'controle_etancheite', minutes: null, onCall: true } as const;
    expect(price(test).amountCents).toBe(14500);
    expect(price({ ...test, branch: 'Vénissieux' }).amountCents).toBe(13500);
    expect(price({ ...test, coverage: covered('Essentiel') }).amountCents).toBe(0);
  });
});

describe('Part prices', () => {
  it('ignores parts still needed and rounds fractional fluid lines once', () => {
    expect(priceParts([needed], catalog).amountCents).toBe(0);
    expect(priceParts([{ ...card, quantity: 2 }], catalog).amountCents).toBe(54244);
    const fluid = priceParts([{ ...card, ref: 'FLUID-UNI-107', quantity: 0.5 }], catalog);
    expect(fluid.amountCents).toBe(2824);
    expect(fluid.reasons[0]).toContain('0.5 × €56.47 = €28.24 excl. VAT.');
  });
  it('never presents partial totals for ambiguous, invalid or unknown installations', () => {
    const invalid: PriceInput['parts'][] = [
      [card, needed],
      [needed, card],
      [card, card],
      [{ ...card, state: 'unknown' }],
      [{ ...card, quantity: 0.5 }],
      [{ ...card, quantity: 0 }],
      [{ ...card, ref: 'inconnue' }],
    ];
    for (const parts of invalid) {
      expect(priceParts(parts, catalog).amountCents).toBeNull();
      expect(price({ parts })).toMatchObject({ amountCents: null, blocked: true });
    }
  });
});

describe('Accounting cutoff', () => {
  it('requires an available, dated report only for as-of calculations', () => {
    expect(price({ reportDate: null }).amountCents).toBe(21700);
    for (const reportDate of [null, '2026-11-30', '2026-12-03']) {
      expect(price({ reportDate, asOf: '2026-12-02' }).blocked).toBe(true);
    }
    expect(price({ reportDate: date, asOf: '2026-11-30' }).blocked).toBe(true);
    expect(price({ reportDate: date, asOf: date }).blocked).toBe(false);
  });
  it.each(['2026-12-31', '2027-01-11'])('warns at month end through day 41 (%s)', (asOf) => {
    const check = price({ asOf, reportDate: date });
    expect(check.blocked).toBe(false);
    expect(check.reasons.join(' ')).toContain('Month-end');
  });
  it.each(['2027-01-12', '2027-01-13'])(
    'blocks on day 42 and later (%s), even for a recent report',
    (asOf) => {
      const check = price({ asOf, reportDate: '2027-01-10' });
      expect(check).toMatchObject({ amountCents: null, blocked: true });
      expect(check.reasons.join(' ')).toContain('six-week');
    },
  );
});
