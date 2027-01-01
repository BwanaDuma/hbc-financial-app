import { balance } from '../model/balances';
import { showDate } from '../model/dates';
import { bankBalance, isXePayment, matchWires, readBooks, type Books } from '../model/derive';
import type { SavedReports } from '../model/pots';
import { cents, formatUsd, type Cents } from '../model/money';
import type { Category, CheckNote, Fund, Rule, SourceDocument } from '../model/tables';
import type { Store } from '../store/store';
import { monthName } from './text';

export interface AppData extends Books {
  funds: Fund[]; documents: SourceDocument[]; categories: Category[]; rules: Rule[]; check_notes: CheckNote[];
}

export async function load(store: Store): Promise<AppData> {
  await store.refresh();
  const [books, funds, documents, categories, rules, check_notes] = await Promise.all([
    readBooks(store), store.list('funds'), store.list('documents'), store.list('categories'), store.list('rules'), store.list('check_notes'),
  ]);
  return { ...books, funds, documents, categories, rules, check_notes };
}

export const savedReports = (data: AppData): SavedReports => ({ reports: data.field_reports, pots: data.field_pots, lines: data.field_lines });

export function bankTotals(data: AppData): { total: Cents; started: boolean; unsorted: Cents } {
  const total = cents(data.accounts.reduce((sum, a) => sum + (bankBalance(data, a.id) ?? 0), 0));
  return {
    total,
    // Until the funds have starting balances, adding up their entries says nothing about what they hold.
    started: data.fund_entries.some((e) => e.source_type === 'opening'),
    unsorted: cents(total - balance(data.fund_entries)),
  };
}

/** Wires the bank hasn't confirmed, and XE payments without a confirmation. */
export function toMatch(data: AppData): string[] {
  const matches = matchWires(data.wires, data.bank_txns);
  const paid = new Set([...matches.values()].map((t) => t.id));
  return [
    ...data.bank_txns.filter((t) => t.amount < 0 && isXePayment(t.description) && !paid.has(t.id))
      .map((t) => `The bank shows ${formatUsd(cents(-t.amount))} to XE on ${showDate(t.date)}. Its XE confirmation isn’t here yet.`),
    ...data.wires.filter((w) => w.method === 'xe' && !matches.has(w.id))
      .map((w) => `The ${formatUsd(w.usd_paid)} wire of ${showDate(w.date)}, for ${monthName(w.for_month)}, isn’t on a saved bank statement yet.`),
  ];
}
