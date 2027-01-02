// The funds' starting balances: what each fund held, in each account, at the end of one day.
import type { Changes } from '../store/store';
import { bankBalance, onTheWay, type Books } from './derive';
import { cents, type Cents } from './money';
import type { FundEntry } from './tables';

export interface Opening { fund_id: string; account_id: string; amount: Cents }

/** What the starting balances in each account have to add up to. Null if no statement covers that day. */
export function openingTargets(books: Books, date: string): { account_id: string; bank: Cents; waiting: Cents; total: Cents }[] | null {
  const rows = books.accounts.map((a) => {
    const mine = books.statements.filter((s) => s.account === a.id);
    // The day before the first statement counts: that is the balance it starts from.
    const first = mine.map((s) => s.from).sort()[0];
    if (!first || date < new Date(Date.parse(first) - 86_400_000).toISOString().slice(0, 10)) return null;
    const bank = bankBalance(books, a.id, date)!;
    const waiting = a.id === 'checking' ? onTheWay(books, date) : cents(0);
    return { account_id: a.id, bank, waiting, total: cents(bank + waiting) };
  });
  return rows.length && rows.every((r) => r !== null) ? rows : null;
}

export function changesForOpening(books: Books, date: string, rows: Opening[], info: { now: string; user: string }): Changes {
  const targets = openingTargets(books, date);
  if (!targets) throw new Error('No statements cover that day');
  for (const t of targets) {
    const sum = rows.filter((r) => r.account_id === t.account_id).reduce((total, r) => total + r.amount, 0);
    if (sum !== t.total) throw new Error(`The funds in ${t.account_id} don’t add up to its balance`);
  }
  const entries = rows.filter((r) => r.amount).map((r): FundEntry => ({
    id: `open:${r.account_id}:${r.fund_id}`, date, fund_id: r.fund_id, account_id: r.account_id, amount: r.amount, kind: 'in', source_type: 'opening', source_id: 'opening', note: 'Starting balance',
  }));
  const old = books.fund_entries.filter((e) => e.source_type === 'opening');
  return {
    save: {
      fund_entries: entries,
      audit: [{ id: `${info.now}:opening`, timestamp: info.now, user: info.user, action: old.length ? 'replace' : 'add', record: 'opening', before: old.length ? JSON.stringify(old) : null, after: JSON.stringify(entries) }],
    },
    remove: { fund_entries: old.filter((e) => !entries.some((n) => n.id === e.id)).map((e) => e.id) },
  };
}
