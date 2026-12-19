import { describe, expect, it } from 'vitest';
import { emptyFacts, type Facts } from '../../src/contracts/events';
import type { Catalog, Job, Part } from '../../src/contracts/snapshot';
import { warrantyActions } from '../../src/rules/warranty';

const dylan: Job = {
  id: 'PLAN-2026-0001',
  branch: 'Vénissieux',
  date: '2026-12-04',
  slot: '15:30-17:30',
  priority: 'P2',
  status: 'en_attente_piece',
  type: 'revisite',
  clientRef: '411LY2090',
  clientName: 'Self Lycée Jean Moulin Sud 20',
  techId: 'E101',
  techName: 'Dylan',
  contract: null,
  parentVisitId: 'LY26-5539',
  parentVisit: null,
  expectedPart: 'REGUL-KAL-100',
  priorReturns: [],
  roster: null,
  sources: [],
  asset: {
    id: 'EQ-279388',
    type: 'Machine à glaçons',
    brand: 'Kalda',
    model: 'KAL-MÀ767',
    installed: '2012-08-23',
    gas: 'R404A',
    chargeGrams: null,
    lastCheck: null,
    contractId: 'CT-LY-1398',
  },
};
const visit = { ...dylan, asset: { ...dylan.asset, installed: '2026-01-01' } };
const card: Part = {
  ref: 'REGUL-KAL-100',
  family: 'REGUL',
  label: 'Régulateur électronique / carte de commande Kalda 100',
  brand: 'Kalda',
  buyCents: 13258,
  sellCents: 27122,
  stock: { Gennevilliers: 3, Vénissieux: 0 },
  vans: {},
  uses: 0,
};
const compressor: Part = {
  ...card,
  ref: 'COMP-KAL-100',
  family: 'COMP',
  label: 'Compresseur hermétique Kalda 100',
  buyCents: 44647,
  sellCents: 115852,
};
const catalog: Catalog = { parts: { [card.ref]: card, [compressor.ref]: compressor }, claims: [] };
const installed: Facts = {
  ...emptyFacts(),
  parts: [{ ref: card.ref, quantity: 1, state: 'installed' }],
};

describe('warrantyActions', () => {
  it('never creates a claim from a scheduled part or a 2012 machine', () => {
    expect(warrantyActions(dylan, emptyFacts(), catalog)).toEqual([]);
    expect(warrantyActions(dylan, installed, catalog)).toEqual([]);
    for (const state of ['needed', 'unknown'] as const) {
      expect(
        warrantyActions(
          visit,
          { ...installed, parts: [{ ref: card.ref, quantity: 1, state }] },
          catalog,
        ),
      ).toEqual([]);
    }
  });

  it('allows day 60 but neither day 61 nor a future installation', () => {
    expect(warrantyActions(visit, installed, catalog, '2027-02-02')).toMatchObject([
      { status: 'draft', amountCents: 19758, basis: 'HT', queue: 'parts' },
    ]);
    expect(warrantyActions(visit, installed, catalog, '2027-02-03')).toEqual([]);
    expect(warrantyActions(visit, installed, catalog, '2026-12-03')).toEqual([]);
  });

  it('deduplicates by visit and reference while keeping independent stable actions', () => {
    const second = { ...installed.parts[0], ref: compressor.ref };
    const facts = { ...installed, parts: [...installed.parts, second, ...installed.parts] };
    const actions = warrantyActions(visit, facts, catalog);
    expect(actions.map((a) => a.amountCents)).toEqual([19758, 51147]);
    expect(new Set(actions.map((a) => a.kind)).size).toBe(2);
    const claims = [{ visitId: visit.id, ref: card.ref, assetId: visit.asset.id }];
    expect(warrantyActions(visit, facts, { ...catalog, claims })).toEqual([actions[1]]);
    expect(warrantyActions(visit, installed, { ...catalog, claims })).toEqual([]);
  });

  it('requires clarification on a part declared both installed and needed', () => {
    const facts: Facts = {
      ...installed,
      parts: [...installed.parts, { ...installed.parts[0], state: 'needed' }],
    };
    expect(warrantyActions(visit, facts, catalog)).toMatchObject([
      { status: 'blocked', amountCents: null },
    ]);
  });

  it('cannot depend on input order when declarations disagree on quantity', () => {
    const lines = [installed.parts[0], { ...installed.parts[0], quantity: 2 }];
    for (const parts of [lines, [...lines].reverse()]) {
      expect(warrantyActions(visit, { ...installed, parts }, catalog)).toMatchObject([
        { status: 'blocked', amountCents: null },
      ]);
    }
  });

  it('requires proof of a new installation for a claim on the related visit', () => {
    const claims = [{ visitId: 'LY26-5539', ref: card.ref, assetId: visit.asset.id }];
    expect(warrantyActions(visit, installed, { ...catalog, claims })).toMatchObject([
      { status: 'blocked', amountCents: null },
    ]);
    expect(
      warrantyActions({ ...visit, parentVisitId: null }, installed, { ...catalog, claims }),
    ).toMatchObject([{ status: 'draft', amountCents: 19758 }]);
  });

  it.each(['FLUID', 'FILTR', 'JOINT', 'SONDE', 'THERM', 'CONTA', 'CONDO'])(
    'excludes %s',
    (family) => {
      expect(
        warrantyActions(visit, installed, {
          ...catalog,
          parts: { [card.ref]: { ...card, family } },
        }),
      ).toEqual([]);
    },
  );

  it('requires proof for missing or conflicting asset and catalog data', () => {
    const blocked = [{ status: 'blocked', amountCents: null }];
    expect(
      warrantyActions({ ...visit, asset: { ...visit.asset, installed: null } }, installed, catalog),
    ).toMatchObject(blocked);
    expect(warrantyActions(visit, installed, { ...catalog, parts: {} })).toMatchObject(blocked);
    expect(
      warrantyActions(
        { ...visit, asset: { ...visit.asset, brand: 'Polarys' } },
        installed,
        catalog,
      ),
    ).toMatchObject(blocked);
  });

  it.each(['Polarys', 'Glacéo', 'Vulcane', 'Kalda', 'Frigonord', 'Thermaline', 'Inoxa'])(
    'uses the commissioning date for %s',
    (brand) => {
      const job = { ...visit, asset: { ...visit.asset, brand, installed: '2024-12-05' } };
      const parts = { [card.ref]: { ...card, brand } };
      const result = warrantyActions(job, installed, { ...catalog, parts });
      if (['Polarys', 'Glacéo', 'Vulcane'].includes(brand)) expect(result[0]?.status).toBe('draft');
      else expect(result).toEqual([]);
    },
  );

  it('requires restored Inoxa access without counting a credit', () => {
    const job = { ...visit, asset: { ...visit.asset, brand: 'Inoxa' } };
    const ref = 'REGUL-INO-100';
    const parts = { [ref]: { ...card, ref, brand: 'Inoxa', buyCents: 17924 } };
    const [result] = warrantyActions(
      job,
      { ...installed, parts: [{ ...installed.parts[0], ref }] },
      { ...catalog, parts },
    );
    expect(result).toMatchObject({ status: 'blocked', amountCents: null });
    expect(result.reasons.join(' ')).toContain('access to the Inoxa distributor portal');
  });
});
