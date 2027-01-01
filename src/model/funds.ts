import { balance } from './balances';
import { cents, sumCents, type Cents } from './money';
import type { Fund, FundEntry } from './tables';

export interface FundSummary {
  fund_id: string;
  start: Cents; in: Cents; out: Cents;
  /** Net moves to and from other funds. Kept apart so they never look like gifts or spending. */
  moved: Cents;
  end: Cents;
  by_account: Record<string, Cents>;
}

/** One row per fund for a period. start + in + out + moved = end; "out" is negative. */
export function summarizeFunds(funds: Fund[], entries: FundEntry[], accountIds: string[], from: string, to: string): FundSummary[] {
  return funds.map(({ id }) => {
    const mine = entries.filter((e) => e.fund_id === id && e.date <= to);
    const during = mine.filter((e) => e.date >= from);
    const total = (kind: FundEntry['kind']) => balance(during.filter((e) => e.kind === kind));
    return {
      fund_id: id,
      start: balance(mine.filter((e) => e.date < from)),
      in: total('in'),
      out: total('out'),
      moved: total('transfer'),
      end: balance(mine),
      by_account: Object.fromEntries(accountIds.map((account) => [account, balance(mine, { account })])),
    };
  });
}

/** Splits all money into reserved and not yet assigned. Overspent funds count, so they can't be missed. */
export function reserves(funds: Fund[], entries: FundEntry[], asOf: string): { reserved: Cents; not_assigned: Cents; total: Cents } {
  const restricted = new Set(funds.filter((f) => f.restricted).map((f) => f.id));
  const current = entries.filter((e) => e.date <= asOf);
  const reserved = balance(current.filter((e) => restricted.has(e.fund_id)));
  const total = balance(current);
  return { reserved, not_assigned: cents(total - reserved), total };
}

export interface TieOut { account_id: string; funds: Cents; bank: Cents; difference: Cents }

/** Compares the funds in each account with what the bank says. Every difference should be zero. */
export function tieOut(entries: FundEntry[], bankBalances: Record<string, Cents>, asOf: string): TieOut[] {
  const current = entries.filter((e) => e.date <= asOf);
  const accounts = new Set([...Object.keys(bankBalances), ...current.map((e) => e.account_id)]);
  return [...accounts].map((account_id) => {
    const funds = balance(current, { account: account_id });
    const bank = bankBalances[account_id] ?? cents(0);
    return { account_id, funds, bank, difference: cents(funds - bank) };
  });
}

export interface Place { fund_id: string; account_id: string }

/** Moving money between funds (or accounts) is always two entries that cancel out. */
export function transfer(id: string, date: string, from: Place, to: Place, amount: Cents, note: string): [FundEntry, FundEntry] {
  if (amount <= 0) throw new Error('A transfer must be more than zero');
  const shared = { date, kind: 'transfer' as const, source_type: 'transfer', source_id: id, note };
  return [
    { ...shared, ...from, id: `${id}:from`, amount: cents(-amount) },
    { ...shared, ...to, id: `${id}:to`, amount },
  ];
}

export interface RegularGiving {
  expected: Cents; received: Cents; student_share: Cents; regular_cost: Cents;
  /** What Extra Support must cover. Zero when regular giving was enough. */
  shortfall: Cents;
}

/** Regular giving against regular costs, using what was actually received rather than what was expected. */
export function regularGiving(input: { expected: Cents; received: Cents[]; student_share: Cents; regular_costs: Cents[] }): RegularGiving {
  const received = sumCents(input.received);
  const regular_cost = sumCents(input.regular_costs);
  return {
    expected: input.expected, received, student_share: input.student_share, regular_cost,
    shortfall: cents(Math.max(0, regular_cost - (received - input.student_share))),
  };
}
