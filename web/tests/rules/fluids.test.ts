import { describe, expect, it } from 'vitest';
import { emptyFacts } from '../../src/contracts/events';
import type { Job } from '../../src/contracts/snapshot';
import { coverage } from '../../src/rules/coverage';
import { fluidAction, inspectionMonths } from '../../src/rules/fluids';

const yasmine: Job = {
  id: 'PLAN-2026-0157',
  branch: 'Gennevilliers',
  date: '2026-12-01',
  slot: '08:00-10:00',
  priority: 'P1',
  status: 'en_cours',
  type: 'depannage',
  clientRef: 'CLI-19895',
  clientName: 'Chez des Artistes Centre 54',
  techId: 'E051',
  techName: 'Yasmine',
  contract: null,
  parentVisitId: null,
  parentVisit: null,
  expectedPart: null,
  priorReturns: [],
  roster: null,
  sources: [],
  asset: {
    id: 'EQ-220114',
    type: 'Groupe de condensation',
    brand: 'Polarys',
    model: 'POL-GD309',
    installed: '2016-07-23',
    gas: 'R404A',
    chargeGrams: 9530,
    lastCheck: '2022-07-21',
    contractId: null,
  },
};
const noContract = coverage(yasmine);
function inspect(changes: Partial<Job['asset']>) {
  return fluidAction(
    { ...yasmine, asset: { ...yasmine.asset, ...changes } },
    emptyFacts(),
    noContract,
  );
}

describe('fluidAction', () => {
  it.each([null, false])(
    'offers a separate test on the IDF visit when declared done is %s',
    (leakTestDone) => {
      const proposal = fluidAction(
        yasmine,
        { ...emptyFacts(), minutes: 61, completed: true, leakTestDone },
        noContract,
      );
      expect(proposal).toMatchObject({
        kind: 'fluid_offer',
        status: 'draft',
        amountCents: 14500,
        basis: 'HT',
      });
      expect(proposal?.reasons.join(' ')).toContain('37.37666 t');
      expect(proposal?.reasons.join(' ')).toContain('21/07/2023');
    },
  );

  it('requires review rather than writing a declared inspection to the register', () => {
    const proposal = fluidAction(yasmine, { ...emptyFacts(), leakTestDone: true }, noContract);
    expect(proposal).toMatchObject({
      kind: 'fluid_register',
      status: 'pending',
      amountCents: null,
    });
    expect(proposal?.reasons.join(' ')).toContain('Validate the record');
  });

  it('keeps a newly declared check in review if historical evidence is missing', () => {
    const job = { ...yasmine, asset: { ...yasmine.asset, lastCheck: null } };
    const proposal = fluidAction(job, { ...emptyFacts(), leakTestDone: true }, noContract);
    expect(proposal).toMatchObject({
      kind: 'fluid_register',
      status: 'pending',
      amountCents: null,
    });
    expect(proposal?.reasons.join()).toContain('certificate');
  });

  it('asks for the plate first, then proof of the last check, without assuming a sale', () => {
    const lyon = {
      ...yasmine,
      branch: 'Vénissieux' as const,
      asset: { ...yasmine.asset, chargeGrams: null, lastCheck: null },
    };
    expect(fluidAction(lyon, emptyFacts(), noContract)).toMatchObject({
      status: 'blocked',
      title: expect.stringContaining('rating plate'),
      amountCents: null,
    });
    const reading = { ...emptyFacts(), chargeGrams: 1280 };
    expect(fluidAction(lyon, reading, noContract)).toMatchObject({
      status: 'blocked',
      title: expect.stringContaining('proof'),
      amountCents: null,
    });
    const withProof = { ...lyon, asset: { ...lyon.asset, lastCheck: '2025-12-01' } };
    expect(fluidAction(withProof, reading, noContract)).toMatchObject({
      kind: 'fluid_offer',
      amountCents: 13500,
    });
  });

  it('blocks conflicting readings, future records, and uncertain coverage', () => {
    expect(fluidAction(yasmine, { ...emptyFacts(), chargeGrams: 1270 }, noContract)?.status).toBe(
      'blocked',
    );
    expect(inspect({ lastCheck: '2026-12-02' })?.status).toBe('blocked');
    expect(fluidAction(yasmine, emptyFacts(), { ...noContract, blocked: true })).toMatchObject({
      status: 'blocked',
      amountCents: null,
    });
  });

  it.each(['Essentiel', 'Confort', 'Premium'] as const)('includes the test under %s', (tier) => {
    expect(
      fluidAction(yasmine, emptyFacts(), { tier, blocked: false, reason: tier }),
    ).toMatchObject({ kind: 'fluid_included', amountCents: 0 });
  });

  it('compares integer equivalents before rounding and uses strict thresholds', () => {
    expect(inspectionMonths(5_000_000)).toBeNull();
    expect(inspectionMonths(5_000_001)).toBe(12);
    expect(inspectionMonths(50_000_000)).toBe(12);
    expect(inspectionMonths(50_000_001)).toBe(6);
    expect(inspect({ chargeGrams: 1270 })).toBeNull();
    expect(inspect({ chargeGrams: 1274 })).toBeNull();
    expect(inspect({ chargeGrams: 1275 })?.kind).toBe('fluid_offer');
    expect(inspect({ chargeGrams: 1280 })?.kind).toBe('fluid_offer');
    expect(inspect({ chargeGrams: 12748, lastCheck: '2026-06-01' })).toBeNull();
    expect(inspect({ chargeGrams: 12749, lastCheck: '2026-06-01' })?.kind).toBe('fluid_offer');
  });

  it.each(['R134a', 'R452A', 'R449A'])('uses the fluorinated gas table for %s', (gas) => {
    expect(inspect({ gas })?.kind).toBe('fluid_offer');
  });
  it.each(['R290', 'R744', null])('does not apply the fluorinated rule to %s', (gas) => {
    expect(inspect({ gas, chargeGrams: null })).toBeNull();
  });
});
