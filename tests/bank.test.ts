import { beforeEach, describe, expect, it } from 'vitest';
import { DEMO_APRIL_STATEMENT, DEMO_APRIL_WIRE } from '../src/demo/bank';
import { demoStore } from '../src/demo/data';
import { DEMO_MARCH } from '../src/demo/fieldReports';
import { changesForBank, makeBankDraft, needsSorting, reviewBank, type BankDraft } from '../src/import/bankReview';
import { readStatement } from '../src/import/statementText';
import { changesForXe, makeXeDraft, reviewXe } from '../src/import/xeReview';
import { readXe } from '../src/import/xeText';
import { balance } from '../src/model/balances';
import { CASH_TO_KENYA } from '../src/model/categories';
import { businessDaysBetween } from '../src/model/dates';
import { bankBalance, kenyaCosts, matchWires, withDerived } from '../src/model/derive';
import { cents, kes } from '../src/model/money';
import { STARTING } from '../src/model/starting';
import type { BankTxn, Wire } from '../src/model/tables';
import { MemoryStore } from '../src/store/memory';
import type { Store } from '../src/store/store';
import { load } from '../src/ui/data';

const CIA = `COMMUNITY IMPACT ACCOUNT
Account Number:   ***1111
Earnings Summary   Balance Summary
Interest Paid Year to Date   9.00   Beginning Balance as of   12/17/2029   1,000.00
Interest for Cycle Ending   01/16/2030   5.00   + Deposits and Credits   2   5.01
Average   1.00   - Withdrawals and Debits   1   200.00
Annual   1.00   Ending Balance as of   01/16/2030   805.01
DEBITS & CREDITS LEDGER
Date   Description   Deposits   Withdrawals   Balance
12/31   EXAMPLE PRINTER   200.00   800.00
1/09   RTP-FROM-Example   .01   800.01
.
1/16   Interest Paid   5.00   805.01
FEE RECAP
1/16   Not a transaction   5.00   805.01`;

const info = { now: '2030-05-01T00:00:00Z', user: 'test', drive_file_id: null };
const file = (sha256: string) => ({ name: sha256, sha256 });
let store: Store;
const data = () => load(store);
const draftOf = async (text: string, sha = 'april') => makeBankDraft(readStatement(text)!, file(sha), await store.list('rules'), await store.list('bank_txns'));
const answered = (draft: BankDraft, category_id = 'software'): BankDraft => ({
  ...draft, txns: draft.txns.map((t) => (needsSorting(t) ? { ...t, category_id, fund_id: 'general', note: 'For the test' } : t)),
});
const saveBank = async (draft: BankDraft) => store.commit(withDerived(changesForBank(draft, await data(), info), await data()));
const saveWire = async (text = DEMO_APRIL_WIRE, for_month?: string) => {
  const draft = makeXeDraft(readXe(text)!, file('wire'), await data());
  await store.commit(withDerived(changesForXe(for_month ? { ...draft, for_month } : draft, await data(), info), await data()));
};

beforeEach(async () => { store = await demoStore(); });

describe('reading statements', () => {
  it('reads checking, across pages and wrapped descriptions', () => {
    const s = readStatement(DEMO_APRIL_STATEMENT)!;
    expect(s).toMatchObject({ account: 'checking', last4: '0000', from: '2030-04-01', to: '2030-04-30', opening: 1090000, ending: 1104000, unread: [] });
    expect(s.txns.map((t) => t.amount)).toEqual([60000, 250000, -90000, -1000, -5000, -200000]);
    expect(s.txns.every((t) => t.follows)).toBe(true);
  });
  it('reads the other bank: no leading zeros, cents only, and a cycle that crosses the new year', () => {
    const s = readStatement(CIA)!;
    expect(s).toMatchObject({ account: 'cia', last4: '1111', from: '2029-12-17', to: '2030-01-16', credits: 501, debits: 20000 });
    expect(s.txns.map((t) => [t.date, t.amount])).toEqual([['2029-12-31', -20000], ['2030-01-09', 1], ['2030-01-16', 500]]);
  });
  it('gives up when the header is missing, rather than guessing', () => {
    expect(readStatement(DEMO_APRIL_STATEMENT.replace('Ending Statement Balance', ''))).toBeNull();
    expect(readXe(DEMO_APRIL_WIRE.replace('Exchange Rate', ''))).not.toBeNull();
    expect(readXe(DEMO_APRIL_WIRE.replace('Total to Recipient(s)', ''))).toBeNull();
  });
  it('won’t save a statement with a wrong, missing or unreadable row', async () => {
    for (const bad of [
      DEMO_APRIL_STATEMENT.replace('2,500.00   14,000.00', '2,400.00   14,000.00'),
      DEMO_APRIL_STATEMENT.replace('04/08 STRIPE   TRANSFER   600.00   11,500.00\n', ''),
      DEMO_APRIL_STATEMENT.replace('04/15 MONTHLY SERVICE FEE   10.00   13,090.00', '04/15 MONTHLY SERVICE FEE   1O.00   13,090.00'),
    ]) {
      const draft = answered(await draftOf(bad));
      draft.answers = Object.fromEntries(reviewBank(draft, await data()).checks.map((c) => [c.id, { note: 'fine' }]));
      expect(reviewBank(draft, await data()).ready).toBe(false);
    }
  });
});

describe('saving statements', () => {
  it('asks what checks and new payments were for, and remembers payments', async () => {
    const draft = await draftOf(DEMO_APRIL_STATEMENT);
    expect(draft.txns.filter(needsSorting).map((t) => t.description)).toEqual(['CHECK #101', 'EXAMPLE TEXTING CO']);
    expect(reviewBank(draft, await data()).ready).toBe(false);
    await saveBank(answered(draft));
    const next = await draftOf(DEMO_APRIL_STATEMENT.replaceAll('04/', '05/'), 'may');
    expect(next.txns.filter(needsSorting).map((t) => t.description)).toEqual(['CHECK #101']);
  });
  it('gives the bank’s balance on any day, and saving twice changes nothing', async () => {
    await saveBank(answered(await draftOf(DEMO_APRIL_STATEMENT)));
    const once = await data();
    expect(bankBalance(once, 'checking')).toBe(1104000);
    expect(bankBalance(once, 'checking', '2030-04-12')).toBe(1310000);
    await saveBank(await draftOf(DEMO_APRIL_STATEMENT));
    const twice = await data();
    expect(twice.bank_txns).toEqual(once.bank_txns);
    expect(twice.fund_entries).toEqual(once.fund_entries);
  });
  it('points out a missing statement in between', async () => {
    const may = DEMO_APRIL_STATEMENT.replaceAll('04/', '05/').replaceAll('10,900.00', '10,800.00');
    const { checks } = reviewBank(await draftOf(may, 'may'), await data());
    expect(checks.find((c) => c.id === 'before')).toMatchObject({ status: 'problem', can_explain: true });
  });
  it('records a check cashed for Kenya, and takes it back if that was a mistake', async () => {
    const draft = await draftOf(DEMO_APRIL_STATEMENT);
    const cash = (on: boolean) => ({
      ...answered(draft),
      txns: answered(draft).txns.map((t) => (t.type === 'check' ? { ...t, category_id: on ? CASH_TO_KENYA : 'us_other', fund_id: 'benevolence' } : t)),
    });
    await saveBank(cash(true));
    const carried = (await store.list('wires')).filter((w) => w.method === 'hand_carried');
    expect(carried).toMatchObject([{ usd_paid: 90000, kes_sent: null, date: '2030-04-12' }]);
    expect((await store.list('bank_txns')).find((t) => t.type === 'check')!.matched_to).toBe(carried[0]!.id);
    await saveBank(cash(false));
    expect((await store.list('wires')).some((w) => w.method === 'hand_carried')).toBe(false);
  });
});

describe('wires', () => {
  const wire = (id: string, date: string, usd: number): Wire => ({
    id, method: 'xe', date, account: 'checking', usd_paid: cents(usd), kes_sent: kes(100), kes_bank_fee: kes(0), kes_received: kes(100), effective_rate: 1, for_month: '2030-01', xe_reference: null,
  });
  const paid = (id: string, date: string, usd: number, description = 'CONTINENTAL EXC'): BankTxn => ({
    id, account: 'checking', date, description, amount: cents(-usd), type: 'wire', document_id: '', matched_to: null, category_id: null, fund_id: null, note: '',
  });
  it('match the same amount within five business days, each payment once', () => {
    expect(businessDaysBetween('2030-01-04', '2030-01-07')).toBe(1); // Friday to Monday
    const ids = (wires: Wire[], txns: BankTxn[]) => [...matchWires(wires, txns)].map(([w, t]) => [w, t.id]);
    expect(ids([wire('a', '2030-01-04', 500)], [paid('x', '2030-01-11', 500)])).toEqual([['a', 'x']]);
    expect(ids([wire('a', '2030-01-04', 500)], [paid('x', '2030-01-14', 500)])).toEqual([]);
    expect(ids([wire('a', '2030-01-04', 500)], [paid('x', '2030-01-03', 500)])).toEqual([]);
    expect(ids([wire('a', '2030-01-04', 500)], [paid('x', '2030-01-07', 501), paid('y', '2030-01-07', 500, 'OTHER')])).toEqual([]);
    expect(ids([wire('a', '2030-01-04', 500), wire('b', '2030-01-04', 500)], [paid('x', '2030-01-07', 500)])).toHaveLength(1);
  });
  it('find their bank payment whichever is saved first, and the same totals follow', async () => {
    const results = [];
    for (const order of [['bank', 'wire', 'report'], ['wire', 'report', 'bank'], ['report', 'bank', 'wire']]) {
      store = await demoStore();
      for (const step of order) {
        if (step === 'bank') await saveBank(answered(await draftOf(DEMO_APRIL_STATEMENT)));
        else if (step === 'wire') await saveWire();
        else {
          const { changesFor, makeDraft, reviewDraft } = await import('../src/import/fieldReportReview');
          const draft = makeDraft(DEMO_MARCH, file('march'), []);
          const d = await data();
          const saved = { reports: d.field_reports, pots: d.field_pots, lines: d.field_lines };
          for (let pass = 0; pass < 2; pass++) {
            for (const c of reviewDraft(draft, saved, d.wires).checks) if (!c.answered) draft.answers[c.id] = { choice: 'held', note: 'ok' };
            for (const l of draft.lines) l.category_id ??= 'repairs';
          }
          await store.commit(withDerived(changesFor(draft, reviewDraft(draft, saved, d.wires), { ...saved, notes: [] }, info), d));
        }
      }
      const d = await data();
      const costs = kenyaCosts(d)!;
      for (const b of [costs.bridge.kes, costs.bridge.usd]) expect(b.start + b.wired - b.fees - b.spent).toBe(b.end);
      expect(d.bank_txns.find((t) => t.date === '2030-04-24')!.matched_to).toBe('xe:C1000004');
      expect(d.field_lines.every((l) => l.usd !== null)).toBe(true);
      results.push({ bridge: costs.bridge, total: balance(d.fund_entries), entries: d.fund_entries.map((e) => `${e.id} ${e.amount}`).sort() });
    }
    expect(results[1]).toEqual(results[0]);
    expect(results[2]).toEqual(results[0]);
  });
  it('compare with the field report, and have to be shared out exactly', async () => {
    const draft = { ...makeXeDraft(readXe(DEMO_APRIL_WIRE)!, file('wire'), await data()), bank_fee: kes(2000), for_month: '2030-02' };
    // February already has its wire, so this one is too much.
    expect(reviewXe(draft, await data()).checks.find((c) => c.id === 'report')).toMatchObject({ status: 'problem' });
    const april = { ...draft, for_month: '2030-05' };
    expect(reviewXe({ ...april, splits: { general: kes(199_999) } }, await data()).ready).toBe(false);
    expect(reviewXe({ ...april, splits: { general: kes(150_000), student: kes(50_000) } }, await data()).ready).toBe(true);
  });
  it('adds up in the demo: funds equal the bank', async () => {
    const d = await data();
    expect(balance(d.fund_entries)).toBe(bankBalance(d, 'checking')! + bankBalance(d, 'cia')!);
  });
});

it('a brand-new file has no balances to get wrong', async () => {
  store = new MemoryStore();
  await store.commit(STARTING);
  const d = await data();
  expect(kenyaCosts(d)).toBeNull();
  expect(bankBalance(d, 'checking')).toBeNull();
  await saveBank(answered(await draftOf(DEMO_APRIL_STATEMENT)));
  expect(bankBalance(await data(), 'checking')).toBe(1104000);
  expect((await store.list('accounts'))[0]).toMatchObject({ id: 'checking', opening_balance: 1090000, opening_date: '2030-04-01' });
});
