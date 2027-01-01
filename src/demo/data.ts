// Everything here is made up. Round numbers and the year 2030 are deliberate,
// so demo figures can never be mistaken for real ones.
import { changesFor, makeDraft, reviewDraft } from '../import/fieldReportReview';
import { KENYA_CATEGORIES, US_CATEGORIES } from '../model/categories';
import { effectiveRate } from '../model/kenya';
import { readBooks, withDerived } from '../model/derive';
import { cents, kes, sumCents, type Cents } from '../model/money';
import { STARTING_FUNDS } from '../model/starting';
import type { Account, BankTxn, FundEntry, SourceDocument, Statement, Wire, WireSplit } from '../model/tables';
import { MemoryStore } from '../store/memory';
import type { Store } from '../store/store';
import { DEMO_FEBRUARY } from './fieldReports';

export const DEMO_MONTH = '2030-03';

const usd = (dollars: number): Cents => cents(dollars * 100);

const accounts: Account[] = [
  { id: 'checking', name: 'Checking', last4: '0000', opening_date: '2030-01-01', opening_balance: usd(10_000) },
  { id: 'cia', name: 'Community Impact Account', last4: '1111', opening_date: '2030-01-01', opening_balance: usd(20_000) },
];

const openings: [fund: string, account: string, dollars: number][] = [
  ['general', 'checking', 1_000], ['student', 'checking', 3_000], ['extra', 'checking', 4_000], ['prepaid', 'checking', 1_200], ['capital', 'checking', 800],
  ['capital', 'cia', 5_000], ['extra', 'cia', 5_000], ['savings', 'cia', 10_000],
];

type Row = [date: string, account: string, dollars: number, type: BankTxn['type'], fund: string | null, category: string | null, description: string];

const rows: Row[] = [
  ['2030-01-10', 'checking', 2_500, 'deposit', 'general', null, 'Sponsorship gifts'],
  ['2030-01-23', 'checking', -2_000, 'wire', null, null, 'CONTINENTAL EXC 1'],
  ['2030-01-31', 'cia', 50, 'interest', 'savings', null, 'Interest Paid'],
  ['2030-02-10', 'checking', 2_500, 'deposit', 'general', null, 'Sponsorship gifts'],
  ['2030-02-12', 'checking', 600, 'deposit', 'benevolence', null, 'Gifts for benevolence'],
  ['2030-02-15', 'checking', 400, 'deposit', 'student', null, 'Gifts for student fees'],
  ['2030-02-23', 'checking', -3_500, 'wire', null, null, 'CONTINENTAL EXC 2'],
  ['2030-02-28', 'cia', 50, 'interest', 'savings', null, 'Interest Paid'],
  ['2030-03-05', 'checking', 900, 'deposit', 'travel', null, 'Traveler payments'],
  ['2030-03-10', 'checking', 2_500, 'deposit', 'general', null, 'Sponsorship gifts'],
  ['2030-03-12', 'checking', -1_000, 'payment', 'travel', 'travel', 'EXAMPLE AIRLINES'],
  ['2030-03-14', 'cia', -2_000, 'payment', 'capital', 'us_other', 'EXAMPLE BUILDERS'],
  ['2030-03-23', 'checking', -2_000, 'wire', null, null, 'CONTINENTAL EXC 3'],
];
const bank_txns = rows.map(([date, account, dollars, type, fund_id, category_id, description], i): BankTxn => ({
  id: `demo-${i}`, account, date, description, amount: usd(dollars), type, document_id: account === 'cia' ? 'doc-4' : 'doc-3', matched_to: null, category_id, fund_id, note: '',
}));
const statements = accounts.map((a): Statement => ({
  id: `${a.id}:2030-03-31`, account: a.id, from: '2030-01-01', to: '2030-03-31', opening: a.opening_balance,
  ending: cents(a.opening_balance + sumCents(bank_txns.filter((t) => t.account === a.id).map((t) => t.amount))), document_id: a.id === 'cia' ? 'doc-4' : 'doc-3',
}));

const transfers: [date: string, from: string, to: string, dollars: number, note: string][] = [
  ['2030-03-31', 'prepaid', 'general', 300, 'Three months of prepaid pledges'],
  ['2030-03-31', 'general', 'student', 4_000, 'Quarterly share for students'],
  ['2030-03-31', 'extra', 'general', 2_000, 'Covers the quarter’s shortfall'],
];

const entries: FundEntry[] = [
  ...openings.map(([fund_id, account_id, dollars], i): FundEntry => ({
    id: `open-${i}`, date: '2030-01-01', fund_id, account_id, amount: usd(dollars), kind: 'in', source_type: 'opening', source_id: `open-${i}`, note: 'Opening balance',
  })),
  ...transfers.flatMap(([date, from, to, dollars, note], i): FundEntry[] => {
    const shared = { date, account_id: 'checking', kind: 'transfer' as const, source_type: 'transfer', source_id: `move-${i}`, note };
    return [
      { ...shared, id: `move-${i}-from`, fund_id: from, amount: usd(-dollars) },
      { ...shared, id: `move-${i}-to`, fund_id: to, amount: usd(dollars) },
    ];
  }),
];

const documents: SourceDocument[] = [
  { id: 'doc-2', type: 'xe', period: DEMO_MONTH, drive_file_id: null, sha256: 'demo-2', status: 'confirmed' },
  { id: 'doc-3', type: 'checking_statement', period: DEMO_MONTH, drive_file_id: null, sha256: 'demo-3', status: 'confirmed' },
  { id: 'doc-4', type: 'cia_statement', period: DEMO_MONTH, drive_file_id: null, sha256: 'demo-4', status: 'confirmed' },
];

const DEMO_FEE = 2000;
const wire = (id: string, date: string, for_month: string, dollars: number, sent: number): Wire => ({
  id, method: 'xe', date, account: 'checking', usd_paid: usd(dollars), kes_sent: kes(sent), kes_bank_fee: kes(DEMO_FEE),
  kes_received: kes(sent - DEMO_FEE), effective_rate: effectiveRate(usd(dollars), kes(sent)), for_month, xe_reference: null,
});
const wires: Wire[] = [
  wire('wire-feb', '2030-01-23', '2030-02', 2_000, 202_000),
  wire('wire-mar', '2030-02-23', '2030-03', 3_500, 352_000),
  wire('wire-apr', '2030-03-23', '2030-04', 2_000, 202_000),
];
const share = (wire_id: string, fund_id: string, amount: number): WireSplit => ({ id: `${wire_id}:${fund_id}`, wire_id, fund_id, kes: kes(amount) });
const wire_splits = [share('wire-mar', 'general', 120_000), share('wire-mar', 'student', 230_000), share('wire-apr', 'general', 200_000)];

export async function demoStore(): Promise<Store> {
  const store = new MemoryStore();
  const now = `${DEMO_MONTH}-01T00:00:00.000Z`;
  await store.commit({ save: {
    accounts, funds: STARTING_FUNDS, categories: [...KENYA_CATEGORIES, ...US_CATEGORIES], fund_entries: entries, documents, wires, wire_splits, bank_txns, statements,
  } });
  // February is saved already, so March has something to be checked against.
  const draft = makeDraft(DEMO_FEBRUARY, { name: 'February report', sha256: 'demo-february' }, []);
  const nothing = { reports: [], pots: [], lines: [], notes: [] };
  const february = changesFor(draft, reviewDraft(draft, nothing, wires), nothing, { now, user: 'demo', drive_file_id: null });
  await store.commit(withDerived(february, await readBooks(store)));
  return store;
}
