// All figures here are made up. Real ones are tested in private-data.test.ts.
import { describe, expect, it } from 'vitest';
import { addMonths, quarterDates } from '../src/model/dates';
import { regularGiving, reserves, summarizeFunds, tieOut, transfer } from '../src/model/funds';
import { defaultForMonth, effectiveRate, kenyaLedger, kesReceived, wireCost, type KenyaWire } from '../src/model/kenya';
import { legacyTotalReserved } from '../src/model/legacy';
import { cents, kes, mulDiv, sumCents } from '../src/model/money';
import { released, reserved } from '../src/model/pledges';
import type { Fund, FundEntry, Pledge } from '../src/model/tables';

const usd = (dollars: number) => cents(Math.round(dollars * 100));
const wire = (over: Partial<KenyaWire> = {}): KenyaWire => ({
  id: 'w1', date: '2030-01-25', for_month: '2030-02', usd_paid: usd(1000), kes_sent: kes(125_000), kes_bank_fee: kes(1740),
  splits: [{ fund_id: 'general', kes: kes(100_000) }, { fund_id: 'student', kes: kes(23_260) }], ...over,
});

describe('arithmetic and dates', () => {
  it('rounds half away from zero, exactly, even for large numbers', () => {
    expect(mulDiv(5, 1, 2)).toBe(3);
    expect(mulDiv(-5, 1, 2)).toBe(-3);
    expect(mulDiv(-1, 1, 3)).toBe(0);
    expect(mulDiv(9_000_000_000_001, 9_000_000, 9_000_000)).toBe(9_000_000_000_001);
    expect(() => mulDiv(1, 1, 0)).toThrow();
  });
  it('moves across years and finds quarter ends', () => {
    expect(addMonths('2030-12', 1)).toBe('2031-01');
    expect(addMonths('2030-01', -1)).toBe('2029-12');
    expect(quarterDates('2030-Q2')).toEqual({ from: '2030-04-01', to: '2030-06-30', months: ['2030-04', '2030-05', '2030-06'] });
    expect(quarterDates('2030-Q4').to).toBe('2030-12-31');
    expect(() => addMonths('2030-13', 1)).toThrow();
  });
});

describe('wires', () => {
  it('works out the rate, the amount received and the month', () => {
    expect(effectiveRate(usd(1000), kes(125_000))).toBe(125);
    expect(kesReceived(kes(125_000))).toBe(123_260);
    expect(defaultForMonth('2030-01-19')).toBe('2030-01');
    expect(defaultForMonth('2030-01-20')).toBe('2030-02');
    expect(defaultForMonth('2030-12-22')).toBe('2031-01');
  });
  it('shares out every cent', () => {
    const odd = wire({ usd_paid: usd(1234.57), splits: ['a', 'b', 'c'].map((fund_id) => ({ fund_id, kes: kes(41_000) })) });
    const cost = wireCost(odd);
    expect(cost.unassigned.kes).toBe(260);
    expect(sumCents([...cost.shares.map((s) => s.usd), cost.fee.usd, cost.unassigned.usd])).toBe(odd.usd_paid);
  });
  it('charges the fee to General Operating if it shares the wire, otherwise to the largest share', () => {
    expect(wireCost(wire()).fee.fund_id).toBe('general');
    const noGeneral = wire({ splits: [{ fund_id: 'student', kes: kes(23_260) }, { fund_id: 'capital', kes: kes(100_000) }] });
    expect(wireCost(noGeneral).fee.fund_id).toBe('capital');
    expect(wireCost({ ...noGeneral, fee_fund_id: 'savings' }).fee.fund_id).toBe('savings');
  });
});

describe('Kenya ledger', () => {
  const at = (fund_id: string, ledger: ReturnType<typeof kenyaLedger>) => ledger.closing.find((c) => c.fund_id === fund_id)!;
  const bridgeHolds = ({ bridge }: ReturnType<typeof kenyaLedger>) => {
    for (const b of [bridge.kes, bridge.usd]) expect(b.start + b.wired - b.fees - b.spent).toBe(b.end);
  };

  it('uses each fund’s own average rate, not one rate for the month', () => {
    const ledger = kenyaLedger({
      opening: [],
      wires: [
        wire({ id: 'a', usd_paid: usd(800), kes_sent: kes(101_740), splits: [{ fund_id: 'general', kes: kes(100_000) }] }),
        wire({ id: 'b', usd_paid: usd(1000), kes_sent: kes(101_740), splits: [{ fund_id: 'capital', kes: kes(100_000) }] }),
      ],
      spending: ['general', 'capital'].map((fund_id) => ({ id: fund_id, month: '2030-02', fund_id, kes: kes(100_000) })),
    });
    expect(ledger.spending.map((s) => s.usd)).toEqual([78632, 98290]);
    expect(at('general', ledger)).toMatchObject({ kes: 0, usd: 0 });
    bridgeHolds(ledger);
  });

  it('averages two wires at different rates', () => {
    const noFee = { kes_bank_fee: kes(0), splits: [{ fund_id: 'general', kes: kes(10_000) }], kes_sent: kes(10_000) };
    const ledger = kenyaLedger({
      opening: [],
      wires: [wire({ ...noFee, id: 'a', usd_paid: usd(80) }), wire({ ...noFee, id: 'b', usd_paid: usd(100) })],
      spending: [{ id: 's', month: '2030-02', fund_id: 'general', kes: kes(10_000) }],
    });
    expect(ledger.spending[0]!.usd).toBe(9000);
    expect(at('general', ledger)).toMatchObject({ kes: 10_000, usd: 9000 });
  });

  it('lets a fund go negative at the latest rate, then recover', () => {
    const splits = [{ fund_id: 'general', kes: kes(123_260) }];
    const overspent = { id: 's', month: '2030-02', fund_id: 'general', kes: kes(124_260) };
    const first = kenyaLedger({ opening: [], wires: [wire({ splits })], spending: [overspent] });
    expect(at('general', first)).toMatchObject({ kes: -1000, usd: -800 });
    bridgeHolds(first);
    const both = kenyaLedger({
      opening: [],
      wires: [wire({ splits }), wire({ id: 'w2', date: '2030-02-25', for_month: '2030-03', splits })],
      spending: [overspent, { id: 't', month: '2030-03', fund_id: 'general', kes: kes(122_260) }],
    });
    expect(at('general', both)).toMatchObject({ kes: 0, usd: 0 });
    bridgeHolds(both);
  });

  it('never applies a later month’s rate to earlier spending', () => {
    const early = { id: 's', month: '2030-01', fund_id: 'general', kes: kes(100) };
    expect(() => kenyaLedger({ opening: [], wires: [wire()], spending: [early] })).toThrow(/2030-01/);
  });

  it('keeps money nobody assigned in view', () => {
    const ledger = kenyaLedger({ opening: [], wires: [wire({ splits: [] })], spending: [] });
    expect(ledger.unassigned.kes).toBe(123_260);
    expect(ledger.bridge.kes.end).toBe(123_260);
    bridgeHolds(ledger);
  });

  it('carries forward money a later report forgets to mention', () => {
    const ledger = kenyaLedger({
      opening: [{ fund_id: 'benevolence', kes: kes(9000), usd: usd(72) }],
      wires: [wire()],
      spending: [{ id: 's', month: '2030-05', fund_id: 'benevolence', kes: kes(3000) }],
    });
    expect(at('benevolence', ledger)).toMatchObject({ kes: 6000, usd: 4800 });
  });
});

describe('funds', () => {
  const fund = (id: string, restricted: boolean): Fund => ({ id, name: id, purpose: '', restricted, target: null, active: true });
  const funds = [fund('general', false), fund('student', true), fund('extra', true)];
  let n = 0;
  const entry = (date: string, fund_id: string, amount: number, kind: FundEntry['kind'] = amount < 0 ? 'out' : 'in', account_id = 'checking'): FundEntry => ({
    id: `e${n++}`, date, fund_id, account_id, amount: usd(amount), kind, source_type: 'test', source_id: '', note: '',
  });
  const entries = [
    entry('2029-12-31', 'general', 500), entry('2029-12-31', 'extra', 50, 'in', 'cia'),
    entry('2030-01-01', 'general', 300), entry('2030-03-31', 'student', -20), entry('2030-04-01', 'general', 9999),
    ...transfer('t', '2030-02-01', { fund_id: 'extra', account_id: 'cia' }, { fund_id: 'general', account_id: 'checking' }, usd(80), 'Shortfall'),
  ];

  it('summarizes a quarter, including its first and last day', () => {
    const rows = summarizeFunds(funds, entries, ['checking', 'cia'], '2030-01-01', '2030-03-31');
    expect(rows[0]).toMatchObject({ start: 50000, in: 30000, out: 0, moved: 8000, end: 88000, by_account: { checking: 88000, cia: 0 } });
    for (const r of rows) expect(r.start + r.in + r.out + r.moved).toBe(r.end);
  });
  it('counts overspent funds in the reserved total', () => {
    expect(reserves(funds, entries, '2030-03-31')).toEqual({ reserved: -5000, not_assigned: 88000, total: 83000 });
  });
  it('nets money in, money out to zero', () => {
    const trip = [entry('2030-01-05', 'travel', 900), entry('2030-01-09', 'travel', -900)];
    expect(sumCents(trip.map((e) => e.amount))).toBe(0);
  });
  it('reports any difference from the bank', () => {
    const result = tieOut(entries, { checking: usd(860), cia: usd(-29) }, '2030-03-31');
    expect(result.map((r) => r.difference)).toEqual([0, -100]);
    expect(tieOut(entries, { checking: usd(860) }, '2030-03-31').find((r) => r.account_id === 'cia')!.difference).toBe(-3000);
  });
  it('finds the shortfall from what was really received', () => {
    const base = { expected: usd(7000), student_share: usd(4500), regular_costs: [usd(2000), usd(2000)] };
    expect(regularGiving({ ...base, received: [usd(6000)] }).shortfall).toBe(250000);
    expect(regularGiving({ ...base, received: [usd(9000)] }).shortfall).toBe(0);
  });
  it('rejects an empty or backwards transfer', () => {
    const here = { fund_id: 'extra', account_id: 'cia' };
    expect(() => transfer('x', '2030-01-01', here, here, cents(0), '')).toThrow();
  });
});

describe('prepaid pledges', () => {
  const pledge: Pledge = { id: 'p', contact_id: 'c', amount_paid: usd(1000), date_paid: '2030-07-10', covers_from: '2030-07', months: 12 };
  it('holds back the unused months, wherever in the year it starts', () => {
    expect(reserved(pledge, '2030-06')).toBe(0);
    expect(reserved(pledge, '2030-09')).toBe(75000);
    expect(reserved(pledge, '2031-06')).toBe(0);
    expect(reserved(pledge, '2035-01')).toBe(0);
  });
  it('holds all of it until the first covered month', () => {
    expect(reserved({ ...pledge, date_paid: '2030-05-01' }, '2030-06')).toBe(100000);
  });
  it.each(['2030-04-02', '2030-07-10', '2030-10-02'])('releases exactly what was paid when paid on %s', (date_paid) => {
    const months = Array.from({ length: 24 }, (_, i) => addMonths('2030-01', i));
    expect(sumCents(months.map((m) => released({ ...pledge, date_paid }, m)))).toBe(pledge.amount_paid);
  });
});

it('legacy: drops a negative Extra Support from the total, as the old sheet did', () => {
  expect(legacyTotalReserved({ student: usd(10), extra: usd(-5), prepaid: usd(1), capital: usd(2) })).toBe(1300);
});
