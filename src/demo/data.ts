// Everything here is made up. Round numbers and the year 2030 are deliberate,
// so demo figures can never be mistaken for real ones.
import { changesFor, makeDraft, reviewDraft } from '../import/fieldReportReview';
import { KENYA_CATEGORIES } from '../model/categories';
import { effectiveRate } from '../model/kenya';
import { cents, kes, type Cents } from '../model/money';
import type { Account, Fund, FundEntry, SourceDocument, Wire } from '../model/tables';
import { MemoryStore } from '../store/memory';
import type { Store } from '../store/store';
import { DEMO_FEBRUARY } from './fieldReports';

export const DEMO_MONTH = '2030-03';

const usd = (dollars: number): Cents => cents(dollars * 100);

const accounts: Account[] = [
  { id: 'checking', name: 'Checking', last4: '0000', opening_date: '2030-01-01', opening_balance: usd(10_000) },
  { id: 'cia', name: 'Community Impact Account', last4: '1111', opening_date: '2030-01-01', opening_balance: usd(20_000) },
];

const fund = (id: string, name: string, purpose: string): Fund => ({
  id, name, purpose, restricted: id !== 'general', target: null, active: true,
});

const funds: Fund[] = [
  fund('general', 'General Operating', 'Regular monthly costs'),
  fund('student', 'Student Fund', 'High school and college fees, lodging and supplies'),
  fund('extra', 'Extra Support', 'Covers months when regular giving falls short'),
  fund('capital', 'Capital Projects', 'Construction'),
  fund('benevolence', 'Benevolence', 'Help for families outside the program'),
  fund('travel', 'Group Travel', 'Trip costs, paid by travelers'),
  fund('prepaid', 'Prepaid Pledges', 'Gifts paid early for later months'),
  fund('savings', 'General Savings', 'Interest and money the board has set aside'),
];

type Row = [date: string, fund: string, account: string, dollars: number, kind: FundEntry['kind'], note: string];

const rows: Row[] = [
  ['2030-01-01', 'general', 'checking', 1_000, 'in', 'Opening balance'],
  ['2030-01-01', 'student', 'checking', 3_000, 'in', 'Opening balance'],
  ['2030-01-01', 'extra', 'checking', 4_000, 'in', 'Opening balance'],
  ['2030-01-01', 'prepaid', 'checking', 1_200, 'in', 'Opening balance'],
  ['2030-01-01', 'capital', 'checking', 800, 'in', 'Opening balance'],
  ['2030-01-01', 'capital', 'cia', 5_000, 'in', 'Opening balance'],
  ['2030-01-01', 'extra', 'cia', 5_000, 'in', 'Opening balance'],
  ['2030-01-01', 'savings', 'cia', 10_000, 'in', 'Opening balance'],
  ['2030-01-10', 'general', 'checking', 2_500, 'in', 'Sponsorship gifts'],
  ['2030-01-23', 'general', 'checking', -2_000, 'out', 'Regular wire to Kenya'],
  ['2030-01-31', 'savings', 'cia', 50, 'in', 'Interest'],
  ['2030-02-10', 'general', 'checking', 2_500, 'in', 'Sponsorship gifts'],
  ['2030-02-12', 'benevolence', 'checking', 600, 'in', 'Gifts for benevolence'],
  ['2030-02-15', 'student', 'checking', 400, 'in', 'Gifts for student fees'],
  ['2030-02-23', 'general', 'checking', -2_000, 'out', 'Regular wire to Kenya'],
  ['2030-02-23', 'student', 'checking', -1_500, 'out', 'College fees wire'],
  ['2030-02-28', 'savings', 'cia', 50, 'in', 'Interest'],
  ['2030-03-05', 'travel', 'checking', 900, 'in', 'Traveler payments'],
  ['2030-03-10', 'general', 'checking', 2_500, 'in', 'Sponsorship gifts'],
  ['2030-03-12', 'travel', 'checking', -1_000, 'out', 'Trip deposit'],
  ['2030-03-14', 'capital', 'cia', -2_000, 'out', 'Building wire'],
  ['2030-03-23', 'general', 'checking', -2_000, 'out', 'Regular wire to Kenya'],
];

const transfers: [date: string, from: string, to: string, dollars: number, note: string][] = [
  ['2030-03-31', 'prepaid', 'general', 300, 'Three months of prepaid pledges'],
  ['2030-03-31', 'general', 'student', 4_000, 'Quarterly share for students'],
  ['2030-03-31', 'extra', 'general', 2_000, 'Covers the quarter’s shortfall'],
];

const entries: FundEntry[] = [
  ...rows.map(([date, fund_id, account_id, dollars, kind, note], i): FundEntry => ({
    id: `demo-${i}`, date, fund_id, account_id, amount: usd(dollars), kind,
    source_type: 'demo', source_id: `demo-${i}`, note,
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
];

const DEMO_FEE = 2000;
const wire = (id: string, date: string, for_month: string, dollars: number, sent: number): Wire => ({
  id, method: 'xe', date, account: 'checking', usd_paid: usd(dollars), kes_sent: kes(sent), kes_bank_fee: kes(DEMO_FEE),
  kes_received: kes(sent - DEMO_FEE), effective_rate: effectiveRate(usd(dollars), kes(sent)), for_month, xe_reference: null,
});
const wires: Wire[] = [
  wire('wire-feb', '2030-01-23', '2030-02', 2_000, 202_000),
  wire('wire-mar', '2030-02-23', '2030-03', 3_500, 352_000),
];

export async function demoStore(): Promise<Store> {
  const store = new MemoryStore();
  const now = `${DEMO_MONTH}-01T00:00:00.000Z`;
  await store.commit({ save: { accounts, funds, categories: KENYA_CATEGORIES, fund_entries: entries, documents, wires } });
  // February is saved already, so March has something to be checked against.
  const draft = makeDraft(DEMO_FEBRUARY, { name: 'February report', sha256: 'demo-february' }, []);
  const nothing = { reports: [], pots: [], lines: [], notes: [] };
  await store.commit(changesFor(draft, reviewDraft(draft, nothing, wires), nothing, now));
  return store;
}
