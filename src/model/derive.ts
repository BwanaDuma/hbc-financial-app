// Everything the app can work out for itself from what was entered. Run on every save, so documents can be
// added in any order: a wire finds its bank payment, and a field report shares out the wire that paid for it.
import type { Changes, Store } from '../store/store';
import { CASH_TO_KENYA, POTS } from './categories';
import { businessDaysBetween, monthOf } from './dates';
import { kenyaLedger, wireCost, type FundKes, type FundMoney, type KenyaLedger, type KenyaSpending, type KenyaWire } from './kenya';
import { cents, kes, mulDiv, type Cents } from './money';
import { carriedForward } from './pots';
import type { Account, BankTxn, FieldLine, FieldPot, FieldReport, FundEntry, Statement, TableName, Tables, Wire, WireSplit } from './tables';

export interface Books {
  accounts: Account[]; statements: Statement[]; bank_txns: BankTxn[]; wires: Wire[]; wire_splits: WireSplit[];
  field_reports: FieldReport[]; field_pots: FieldPot[]; field_lines: FieldLine[]; fund_entries: FundEntry[];
}

export async function readBooks(store: Store): Promise<Books> {
  const [accounts, statements, bank_txns, wires, wire_splits, field_reports, field_pots, field_lines, fund_entries] = await Promise.all([
    store.list('accounts'), store.list('statements'), store.list('bank_txns'), store.list('wires'), store.list('wire_splits'),
    store.list('field_reports'), store.list('field_pots'), store.list('field_lines'), store.list('fund_entries'),
  ]);
  return { accounts, statements, bank_txns, wires, wire_splits, field_reports, field_pots, field_lines, fund_entries };
}

/** How XE's withdrawals are labelled by the bank. */
export const isXePayment = (description: string): boolean => /CONTINENTAL EXC/i.test(description);

/** Pairs each XE wire with the bank payment of the same amount within five business days. */
export function matchWires(wires: Wire[], txns: BankTxn[]): Map<string, BankTxn> {
  const matches = new Map<string, BankTxn>();
  const free = new Set(txns.filter((t) => t.amount < 0 && isXePayment(t.description)));
  for (const wire of wires.filter((w) => w.method === 'xe').sort((a, b) => a.date.localeCompare(b.date))) {
    const payment = [...free]
      .filter((t) => t.amount === -wire.usd_paid && t.date >= wire.date && businessDaysBetween(wire.date, t.date) <= 5)
      .sort((a, b) => a.date.localeCompare(b.date))[0];
    if (!payment) continue;
    free.delete(payment);
    matches.set(wire.id, payment);
  }
  return matches;
}

const byFund = (rows: FundKes[]): FundKes[] => {
  const totals = new Map<string, number>();
  for (const row of rows) totals.set(row.fund_id, (totals.get(row.fund_id) ?? 0) + row.kes);
  return [...totals].filter(([, amount]) => amount).map(([fund_id, amount]) => ({ fund_id, kes: kes(amount) }));
};

/**
 * How a wire is shared between funds: as he entered it, or else as its field report says it arrived.
 * The report can only settle it when one wire that month is still unshared and the amounts agree exactly.
 */
export function splitsFor(wire: Wire, books: Pick<Books, 'wires' | 'wire_splits' | 'field_reports' | 'field_pots'>): FundKes[] {
  const entered = (id: string) => books.wire_splits.filter((s) => s.wire_id === id);
  if (entered(wire.id).length) return byFund(entered(wire.id));
  const report = books.field_reports.find((r) => r.month === wire.for_month);
  if (!report) return [];
  const others = books.wires.filter((w) => w.method === 'xe' && w.for_month === wire.for_month && w.id !== wire.id);
  if (others.some((w) => !entered(w.id).length)) return [];
  const left = byFund([
    ...books.field_pots.filter((p) => p.report_id === report.id).map((p) => ({ fund_id: POTS[p.pot].fund_id, kes: p.received })),
    ...others.flatMap((w) => entered(w.id).map((s) => ({ fund_id: s.fund_id, kes: kes(-s.kes) }))),
  ]);
  return left.reduce((sum, s) => sum + s.kes, 0) === wire.kes_received && left.every((s) => s.kes > 0) ? left : [];
}

const toKenyaWire = (wire: Wire, books: Books): KenyaWire => ({
  id: wire.id, date: wire.date, for_month: wire.for_month, usd_paid: wire.usd_paid,
  kes_sent: wire.kes_sent!, kes_bank_fee: wire.kes_bank_fee!, splits: splitsFor(wire, books),
});

/** Dollars for the spending in Kenya, from the first month that has both a report and a wire. Null until then. */
export function kenyaCosts(books: Books): (KenyaLedger & { from: string }) | null {
  const xe = books.wires.filter((w) => w.method === 'xe' && w.kes_sent);
  const firstReport = books.field_reports.map((r) => r.month).sort()[0];
  const firstWire = xe.map((w) => w.for_month).sort()[0];
  if (!firstReport || !firstWire) return null;
  const from = firstReport > firstWire ? firstReport : firstWire;
  const wires = xe.filter((w) => w.for_month >= from).map((w) => toKenyaWire(w, books));
  // What was already in Kenya was bought before our records start, so its cost is taken at the nearest known rate.
  const known = (wires.length ? wires : xe.map((w) => toKenyaWire(w, books))).sort((a, b) => a.for_month.localeCompare(b.for_month) || a.date.localeCompare(b.date));
  const rate = known[0]!;
  if (!wires.length || rate.for_month !== from) return null;

  const saved = { reports: books.field_reports, pots: books.field_pots, lines: books.field_lines };
  const carried = carriedForward(saved, from);
  const first = books.field_reports.find((r) => r.month === from);
  const held = carried
    ? [...carried.pots].map(([pot, amount]) => ({ fund_id: POTS[pot].fund_id, kes: amount }))
    : books.field_pots.filter((p) => p.report_id === first?.id).map((p) => ({ fund_id: POTS[p.pot].fund_id, kes: p.opening }));
  const opening = byFund(held).map((h): FundMoney => ({ ...h, usd: cents(mulDiv(rate.usd_paid, h.kes, rate.kes_sent)) }));

  const months = new Map(books.field_reports.filter((r) => r.month >= from).map((r) => [r.id, r.month]));
  const spending: KenyaSpending[] = [
    ...books.field_lines.filter((l) => months.has(l.report_id)).map((l) => ({ id: l.id, month: months.get(l.report_id)!, fund_id: l.fund_id, kes: l.kes })),
  ];
  // A correction moves the balance without being spending, so it only changes what is held.
  const corrections = books.field_pots.filter((p) => p.correction && months.has(p.report_id))
    .map((p) => ({ fund_id: POTS[p.pot].fund_id, kes: p.correction, usd: cents(mulDiv(rate.usd_paid, p.correction, rate.kes_sent)) }));
  return { ...kenyaLedger({ opening: [...opening, ...corrections], wires, spending }), from };
}

/** What a bank account holds at the end of a day, from its statements. Null if no statement is loaded. */
export function bankBalance(books: Pick<Books, 'accounts' | 'statements' | 'bank_txns'>, account: string, asOf = '9999-12-31'): Cents | null {
  const first = books.statements.filter((s) => s.account === account).sort((a, b) => a.from.localeCompare(b.from))[0];
  if (!first) return null;
  return cents(books.bank_txns.filter((t) => t.account === account && t.date <= asOf).reduce((sum, t) => sum + t.amount, first.opening as number));
}

const DERIVED = ['accounts', 'wires', 'bank_txns', 'field_lines', 'fund_entries'] as const;

/** Adds everything that follows from `changes` to the same save, so the two can never get out of step. */
export function withDerived(changes: Changes, before: Books): Changes {
  // Only the tables it needs: callers may pass more.
  const { accounts, statements, bank_txns, wires, wire_splits, field_reports, field_pots, field_lines, fund_entries } = before;
  const after: Books = structuredClone({ accounts, statements, bank_txns, wires, wire_splits, field_reports, field_pots, field_lines, fund_entries });
  for (const table of Object.keys(after) as (keyof Books)[]) {
    const gone = new Set(changes.remove?.[table] ?? []);
    const rows = new Map((after[table] as { id: string }[]).filter((r) => !gone.has(r.id)).map((r) => [r.id, r]));
    for (const row of (changes.save?.[table] ?? []) as { id: string }[]) rows.set(row.id, structuredClone(row));
    (after as unknown as Record<string, unknown>)[table] = [...rows.values()];
  }

  // Each account starts from its earliest statement.
  for (const account of after.accounts) {
    const first = after.statements.filter((s) => s.account === account.id).sort((a, b) => a.from.localeCompare(b.from))[0];
    if (first) Object.assign(account, { opening_date: first.from, opening_balance: first.opening });
  }

  // Checks cashed and carried to Kenya.
  const carried = after.bank_txns.filter((t) => t.category_id === CASH_TO_KENYA && t.amount < 0).map((t): Wire => ({
    id: `cash:${t.id}`, method: 'hand_carried', date: t.date, account: t.account, usd_paid: cents(-t.amount),
    kes_sent: null, kes_bank_fee: null, kes_received: null, effective_rate: null, for_month: monthOf(t.date), xe_reference: null,
  }));
  after.wires = [...after.wires.filter((w) => !w.id.startsWith('cash:')), ...carried];

  const matches = matchWires(after.wires, after.bank_txns);
  const wireOf = new Map([...matches].map(([wire, txn]) => [txn.id, wire]));
  for (const wire of after.wires) wire.account = matches.get(wire.id)?.account ?? wire.account;
  for (const txn of after.bank_txns) txn.matched_to = wireOf.get(txn.id) ?? (txn.category_id === CASH_TO_KENYA ? `cash:${txn.id}` : null);

  const costs = kenyaCosts(after);
  const spent = new Map(costs?.spending.map((s) => [s.id, s]));
  for (const line of after.field_lines) Object.assign(line, { usd: spent.get(line.id)?.usd ?? null, rate_used: spent.get(line.id)?.rate_used ?? null });

  // One entry per fund for every bank transaction whose fund is known.
  const entries = after.bank_txns.flatMap((txn): FundEntry[] => {
    const entry = (fund_id: string, amount: Cents, note: string): FundEntry => ({
      id: `bank:${txn.id}:${fund_id}`, date: txn.date, fund_id, account_id: txn.account, amount,
      kind: amount < 0 ? 'out' : 'in', source_type: 'bank', source_id: txn.id, note,
    });
    const wire = after.wires.find((w) => w.id === wireOf.get(txn.id));
    if (!wire) return txn.fund_id && !isXePayment(txn.description) ? [entry(txn.fund_id, txn.amount, txn.note || txn.description)] : [];
    const { shares, fee } = wireCost(toKenyaWire(wire, after));
    if (!shares.length) return [];
    const totals = new Map<string, number>();
    for (const part of [...shares, fee]) totals.set(part.fund_id, (totals.get(part.fund_id) ?? 0) + part.usd);
    return [...totals].map(([fund, amount]) => entry(fund, cents(-amount), `Wire to Kenya for ${wire.for_month}`));
  });
  after.fund_entries = [...after.fund_entries.filter((e) => e.source_type !== 'bank'), ...entries];

  const save: Record<string, unknown[]> = { ...changes.save };
  const remove: Record<string, string[]> = { ...changes.remove };
  for (const table of DERIVED) {
    const old = new Map((before[table] as { id: string }[]).map((r) => [r.id, JSON.stringify(r)]));
    const now = after[table] as { id: string }[];
    const changed = now.filter((r) => old.get(r.id) !== JSON.stringify(r));
    const ids = new Set(now.map((r) => r.id));
    const gone = [...old.keys()].filter((id) => !ids.has(id));
    if (changed.length || save[table]) save[table] = changed;
    // Worked out from both sides, so a row that was replaced is never also deleted.
    if (gone.length) remove[table] = gone;
    else delete remove[table];
  }
  return { save: save as { [T in TableName]?: Tables[T][] }, remove };
}
