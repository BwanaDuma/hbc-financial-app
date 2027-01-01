import { sumCents, type Cents } from './money';
import type { FundEntry } from './tables';

/** Balances are always added up from entries, never stored. */
export function balance(entries: FundEntry[], where: { fund?: string; account?: string } = {}): Cents {
  return sumCents(
    entries
      .filter((e) => where.fund === undefined || e.fund_id === where.fund)
      .filter((e) => where.account === undefined || e.account_id === where.account)
      .map((e) => e.amount),
  );
}
