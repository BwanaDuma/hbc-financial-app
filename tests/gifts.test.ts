import { beforeEach, describe, expect, it } from 'vitest';
import { DEMO_APRIL_GIFTS, DEMO_APRIL_STATEMENT } from '../src/demo/bank';
import { demoStore } from '../src/demo/data';
import { changesForBank, makeBankDraft, needsSorting } from '../src/import/bankReview';
import { changesForKeela, makeKeelaDraft, reviewKeela, type KeelaDraft } from '../src/import/keelaReview';
import { isKeela, readKeela } from '../src/import/keelaText';
import { readStatement } from '../src/import/statementText';
import { balance } from '../src/model/balances';
import { lastDay } from '../src/model/dates';
import { bankBalance, onTheWay, withDerived } from '../src/model/derive';
import { cents } from '../src/model/money';
import { changesForOpening, openingTargets } from '../src/model/opening';
import type { Pledge } from '../src/model/tables';
import type { Changes, Store } from '../src/store/store';
import { bankTotals, load } from '../src/ui/data';

const info = { now: '2030-05-01T00:00:00Z', user: 'test', drive_file_id: null };
let store: Store;
const data = () => load(store);
const commit = async (changes: Changes) => store.commit(withDerived(changes, await data()));
const statement = async (text: string, sha: string) => {
  const d = await data();
  const draft = makeBankDraft(readOk(text), { name: sha, sha256: sha }, d.rules, d.bank_txns);
  const txns = draft.txns.map((t) => (needsSorting(t) ? { ...t, category_id: 'software', fund_id: 'general', note: 'test' } : t));
  await commit(changesForBank({ ...draft, txns }, d, info));
};
const readOk = (text: string) => { const s = readStatement(text); if (!s) throw new Error('unreadable'); return s; };
// May: one check given in April, and one deposit that isn't a gift in Keela.
const MAY = `Statement Date: 05/01/30 through 05/31/30
Account XXXX0000
Prior Statement Balance   Total Deposits/Credits   Total Checks/Debits   Ending Statement Balance
$11,040.00   $700.00   $0.00   $11,740.00
Date   Description   Deposits/Credits   Checks/Debits   Balance
05/03 DEPOSIT   400.00   11,440.00
05/20 DEPOSIT   300.00   11,740.00
05/31 ENDING BALANCE   11,740.00`;
const gifts = (over: Partial<KeelaDraft> = {}, text = DEMO_APRIL_GIFTS): KeelaDraft =>
  ({ ...makeKeelaDraft(readKeela(text)!, { name: 'gifts', sha256: 'gifts' }, []), from: '2030-04', to: '2030-04', ...over });
const check = async (draft: KeelaDraft, id: string) => reviewKeela(draft, await data()).checks.find((c) => c.id === id);

beforeEach(async () => { store = await demoStore(); });

describe('Keela’s totals', () => {
  it('read the same however the table is pasted', () => {
    expect(isKeela(DEMO_APRIL_GIFTS)).toBe(true);
    const expected = [{ campaign: 'Sponsorship Support Pledges', amount: 250000, count: 40 }, { campaign: 'New Construction', amount: 62000, count: 2 }];
    for (const space of ['\t', '\n', '   ', ' \t ']) expect(readKeela(DEMO_APRIL_GIFTS.replaceAll('\t', space))).toMatchObject({ campaigns: expected, unread: [] });
    expect(readKeela(`${DEMO_APRIL_GIFTS}Total\t$3,120.00\t42`)!.campaigns).toEqual(expected);
    expect(readKeela(`${DEMO_APRIL_GIFTS}Students 2030\t$1,000.5\t1`)!.campaigns.at(-1)).toEqual({ campaign: 'Students 2030', amount: 100050, count: 1 });
  });
  it('point out anything unreadable, and a campaign without a fund', async () => {
    const draft = gifts({}, `${DEMO_APRIL_GIFTS}Odd one\tabout 50\t1\nNew idea\t$5.00\t1`);
    expect(await check(draft, 'unread')).toMatchObject({ status: 'problem' });
    expect(await check(draft, 'fund')).toMatchObject({ status: 'problem', can_explain: false });
  });
  it('need the months, and the statements that go with them', async () => {
    expect(await check(gifts({ from: '', to: '' }), 'period')).toMatchObject({ can_explain: false });
    expect(await check(gifts(), 'statements')).toMatchObject({ can_explain: false });
  });
});

describe('gifts and deposits', () => {
  it('give each fund its gifts in full, and call the difference fees', async () => {
    await statement(DEMO_APRIL_STATEMENT, 'april');
    const before = await data();
    expect(bankTotals(before).unsorted).not.toBe(0);
    expect(reviewKeela(gifts(), before)).toMatchObject({ given: 312000, banked: 310000, gap: 2000, ready: true });
    await commit(changesForKeela(gifts(), before, info));
    const after = await data();
    const entries = after.fund_entries.filter((e) => e.source_type === 'gifts');
    expect(entries.map((e) => [e.fund_id, e.amount, e.date])).toEqual([['general', 250000, '2030-04-30'], ['capital', 62000, '2030-04-30'], ['general', -2000, '2030-04-30']]);
    await commit(changesForKeela(gifts(), after, info));
    expect((await data()).fund_entries).toEqual(after.fund_entries);
  });
  it('count a check banked the next month, and money that isn’t in Keela', async () => {
    await statement(DEMO_APRIL_STATEMENT, 'april');
    await statement(MAY, 'may');
    const more = DEMO_APRIL_GIFTS.replace('$2500.00', '$2900.00');
    expect(await check(gifts({}, more), 'gap')).toMatchObject({ status: 'problem' });
    const late = (await data()).bank_txns.find((t) => t.date === '2030-05-03')!.id;
    const draft = gifts({ uses: { [late]: { what: 'gifts' } } }, more);
    expect(await check(draft, 'gap')).toMatchObject({ status: 'ok' });
    await commit(changesForKeela(draft, await data(), info));
    expect(onTheWay(await data(), '2030-04-30')).toBe(40000);
    expect(onTheWay(await data(), '2030-05-31')).toBe(0);

    const other = (await data()).bank_txns.find((t) => t.date === '2030-05-20')!.id;
    const may = gifts({ from: '2030-05', to: '2030-05', uses: { [other]: { what: 'fund', fund_id: 'travel' } }, answers: { gap: { note: 'test' } } }, DEMO_APRIL_GIFTS);
    await commit(changesForKeela(may, await data(), info));
    const d = await data();
    expect(d.fund_entries.find((e) => e.source_id === other)).toMatchObject({ fund_id: 'travel', amount: 30000 });
    expect(d.gift_deposits.filter((g) => g.txn_id === late)).toMatchObject([{ period_id: 'gifts:2030-04:2030-04', fund_id: null, amount: 40000 }]);
  });
  it('split a deposit that holds these gifts, another month’s, and money that isn’t in Keela', async () => {
    await statement(DEMO_APRIL_STATEMENT, 'april');
    await statement(MAY, 'may');
    const first = (await data()).bank_txns.find((t) => t.date === '2030-05-03')!.id;
    const other = (await data()).bank_txns.find((t) => t.date === '2030-05-20')!.id;
    const part = (gifts: number, fund_id: string | null) => ({ what: 'part' as const, gifts: cents(gifts), fund_id });
    for (const bad of [0, 40000, 50000]) expect(await check(gifts({ uses: { [first]: part(bad, 'travel') } }), 'parts')).toMatchObject({ can_explain: false });
    // $400: $100 from April and the rest, still unsorted, from May.
    const april = gifts({ uses: { [first]: part(10000, null) } }, DEMO_APRIL_GIFTS.replace('$2500.00', '$2600.00'));
    expect(await check(april, 'gap')).toMatchObject({ status: 'ok' });
    await commit(changesForKeela(april, await data(), info));
    expect(onTheWay(await data(), '2030-04-30')).toBe(10000);

    const may = gifts({ from: '2030-05', to: '2030-05', uses: { [first]: part(25000, 'travel'), [other]: { what: 'gifts' } } }, DEMO_APRIL_GIFTS.replace('$2500.00', '$0.00'));
    const review = reviewKeela(may, await data());
    expect(review.rows.find((r) => r.txn.id === first)).toMatchObject({ available: 30000 });
    expect(review).toMatchObject({ banked: 55000 });
    await commit(changesForKeela({ ...may, answers: { gap: { note: 'test' } } }, await data(), info));
    const d = await data();
    expect(d.fund_entries.filter((e) => e.source_id === first)).toMatchObject([{ fund_id: 'travel', amount: 5000 }]);
    expect(d.gift_deposits.filter((g) => g.txn_id === first).reduce((sum, g) => sum + g.amount, 0)).toBe(40000);
    // Opened again, it shows what was saved.
    expect(reviewKeela(gifts({ from: '2030-05', to: '2030-05' }), d).rows.find((r) => r.txn.id === first)!.use).toEqual(part(25000, 'travel'));
  });
  it('won’t count the same months twice', async () => {
    await statement(DEMO_APRIL_STATEMENT, 'april');
    await commit(changesForKeela(gifts(), await data(), info));
    expect(await check(gifts({ from: '2030-03', to: '2030-04' }), 'overlap')).toMatchObject({ can_explain: false });
    expect(await check(gifts(), 'overlap')).toBeUndefined();
  });
});

describe('starting balances and pledges', () => {
  const share = async (date: string) => openingTargets(await data(), date)!.map((t) => ({ account_id: t.account_id, fund_id: 'general', amount: t.total }));
  it('have to equal the bank, and nothing before them is counted again', async () => {
    await statement(DEMO_APRIL_STATEMENT, 'april');
    await commit(changesForKeela(gifts(), await data(), info));
    expect(openingTargets(await data(), '2029-06-30')).toBeNull();
    const rows = await share('2030-04-30');
    expect(() => changesForOpening({} as never, '2030-04-30', rows, info)).toThrow();
    const d = await data();
    expect(() => changesForOpening(d, '2030-04-30', [{ ...rows[0]!, amount: cents(1) }, rows[1]!], info)).toThrow(/add up/);
    // The demo's own transfers belong to its first months.
    await store.commit({ remove: { fund_entries: d.fund_entries.filter((e) => e.source_type === 'transfer').map((e) => e.id) } });
    await commit(changesForOpening(await data(), '2030-04-30', rows, info));
    const after = await data();
    expect(after.fund_entries.every((e) => e.source_type === 'opening')).toBe(true);
    expect(balance(after.fund_entries)).toBe(bankBalance(after, 'checking')! + bankBalance(after, 'cia')!);
  });
  it('include checks given before but banked after, so the funds equal the bank once they arrive', async () => {
    await statement(DEMO_APRIL_STATEMENT, 'april');
    await statement(MAY, 'may');
    const late = (await data()).bank_txns.filter((t) => t.date > '2030-05-01' && t.type === 'deposit').map((t) => t.id);
    const more = DEMO_APRIL_GIFTS.replace('$2500.00', '$3200.00');
    await commit(changesForKeela(gifts({ uses: Object.fromEntries(late.map((id) => [id, { what: 'gifts' } as const])) }, more), await data(), info));
    const d = await data();
    expect(openingTargets(d, '2030-04-30')![0]).toMatchObject({ bank: 1104000, waiting: 70000 });
    await store.commit({ remove: { fund_entries: d.fund_entries.filter((e) => e.source_type === 'transfer').map((e) => e.id) } });
    await commit(changesForOpening(await data(), '2030-04-30', await share('2030-04-30'), info));
    expect(bankTotals(await data())).toMatchObject({ started: true, unsorted: 0 });
  });
  it('a pledge is set aside when paid, then released month by month, up to the latest statement', async () => {
    const pledge: Pledge = { id: 'p', contact_id: 'A. B.', amount_paid: cents(10000), date_paid: '2030-02-10', covers_from: '2030-02', months: 3 };
    const prepaid = async (asOf: string) => balance((await data()).fund_entries.filter((e) => e.source_type === 'pledge' && e.fund_id === 'prepaid' && e.date <= asOf));
    await commit({ save: { pledges: [pledge] } });
    expect([await prepaid('2030-02-10'), await prepaid('2030-02-28'), await prepaid('2030-12-31')]).toEqual([10000, 6667, 3333]);
    await statement(DEMO_APRIL_STATEMENT, 'april');
    expect(await prepaid('2030-12-31')).toBe(0);
    expect(balance((await data()).fund_entries.filter((e) => e.source_type === 'pledge'))).toBe(0);
    // Paid before the start: only what is still to come is released, out of the starting balance.
    await commit({ save: { pledges: [{ ...pledge, date_paid: '2029-12-15', covers_from: '2029-12', months: 4 }] } });
    expect(await prepaid('2030-12-31')).toBe(-7500);
    await commit({ remove: { pledges: ['p'] } });
    expect((await data()).fund_entries.some((e) => e.source_type === 'pledge')).toBe(false);
  });
  it('knows the last day of a month', () => {
    expect(['2030-02', '2028-02', '2030-12'].map(lastDay)).toEqual(['2030-02-28', '2028-02-29', '2030-12-31']);
  });
});
