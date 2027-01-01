// Shillings to dollars: what each wire cost, what each fund holds in Kenya, and what its spending cost.
import { addMonths, monthOf } from './dates';
import { cents, kes, mulDiv, type Cents, type Kes } from './money';

/** What the receiving bank takes from each wire. Editable in Settings. */
export const DEFAULT_BANK_FEE = kes(1740);

/** KES per USD, over the full amount that left the bank. For display; sums use exact arithmetic. */
export const effectiveRate = (usdPaid: Cents, kesSent: Kes): number => (kesSent * 100) / usdPaid;

export const kesReceived = (kesSent: Kes, bankFee: Kes = DEFAULT_BANK_FEE): Kes => kes(kesSent - bankFee);

/** A wire sent on or after the 20th normally pays for the next month. */
export const defaultForMonth = (dateSent: string): string =>
  Number(dateSent.slice(8, 10)) >= 20 ? addMonths(monthOf(dateSent), 1) : monthOf(dateSent);

export interface FundKes { fund_id: string; kes: Kes }
export interface FundMoney extends FundKes { usd: Cents }

export interface KenyaWire {
  id: string; date: string; for_month: string;
  usd_paid: Cents; kes_sent: Kes; kes_bank_fee: Kes;
  splits: FundKes[];
  /** Fund that bears the transfer fee. If left out, see feeFund below. */
  fee_fund_id?: string;
}

/** General Operating bears the fee if it shares the wire; otherwise the largest share does. */
function feeFund(wire: KenyaWire): string {
  if (wire.fee_fund_id) return wire.fee_fund_id;
  if (wire.splits.length === 0 || wire.splits.some((s) => s.fund_id === 'general')) return 'general';
  return wire.splits.reduce((a, b) => (b.kes > a.kes ? b : a)).fund_id;
}

export interface WireCost {
  shares: FundMoney[];
  fee: FundMoney;
  /** Received but not given to any fund. Zero when the wire ties out; negative if too much was given. */
  unassigned: { kes: Kes; usd: Cents };
}

/** Shares out a wire's dollar cost. The parts always add up to exactly what left the bank. */
export function wireCost(wire: KenyaWire): WireCost {
  if (wire.kes_sent <= 0 || wire.usd_paid <= 0) throw new Error(`Wire ${wire.id} needs both a dollar and a shilling amount`);
  let kesSoFar = 0;
  let usdSoFar = 0;
  const nextPart = (amount: number): Cents => {
    kesSoFar += amount;
    const upToHere = mulDiv(wire.usd_paid, kesSoFar, wire.kes_sent);
    const part = upToHere - usdSoFar;
    usdSoFar = upToHere;
    return cents(part);
  };
  const shares = wire.splits.map((s) => ({ ...s, usd: nextPart(s.kes) }));
  const left = kes(wire.kes_sent - wire.kes_bank_fee - kesSoFar);
  const unassigned = { kes: left, usd: nextPart(left) };
  const fee = { fund_id: feeFund(wire), kes: wire.kes_bank_fee, usd: nextPart(wire.kes_bank_fee) };
  return { shares, fee, unassigned };
}

export interface KenyaSpending { id: string; month: string; fund_id: string; kes: Kes }
export interface CostedSpending extends KenyaSpending { usd: Cents; /** KES per USD */ rate_used: number }

export interface Bridge<T> { start: T; wired: T; fees: T; spent: T; end: T }

export interface KenyaLedger {
  spending: CostedSpending[];
  fees: (FundMoney & { wire_id: string; month: string })[];
  /** What each fund holds in Kenya at the end. */
  closing: FundMoney[];
  /** Received but never given to a fund. Included in the bridge's end, and must be shown. */
  unassigned: { kes: Kes; usd: Cents };
  /** start + wired - fees - spent = end */
  bridge: { kes: Bridge<Kes>; usd: Bridge<Cents> };
}

interface Pool { kes: number; usd: number }

/**
 * Works through the months in order. Within a month, wires arrive before spending.
 * Spending costs the fund's own average rate. Any part beyond the fund's balance uses
 * the latest wire for that month or earlier, and the fund goes negative.
 *
 * Hand-carried cash is not in here: it is recorded in dollars and listed on its own.
 */
export function kenyaLedger(input: { opening: FundMoney[]; wires: KenyaWire[]; spending: KenyaSpending[] }): KenyaLedger {
  const pools = new Map<string, Pool>();
  const pool = (fund: string): Pool => {
    let found = pools.get(fund);
    if (!found) pools.set(fund, (found = { kes: 0, usd: 0 }));
    return found;
  };
  for (const o of input.opening) {
    pool(o.fund_id).kes += o.kes;
    pool(o.fund_id).usd += o.usd;
  }
  const held = (): Pool => [...pools.values()].reduce((a, b) => ({ kes: a.kes + b.kes, usd: a.usd + b.usd }), { kes: 0, usd: 0 });
  const start = held();

  const spending: CostedSpending[] = [];
  const fees: KenyaLedger['fees'] = [];
  const unassigned = { kes: 0, usd: 0 };
  let latest: KenyaWire | undefined;

  const byMonthThenDate = (a: KenyaWire, b: KenyaWire) => a.for_month.localeCompare(b.for_month) || a.date.localeCompare(b.date);
  const wires = [...input.wires].sort(byMonthThenDate);
  const months = [...new Set([...wires.map((w) => w.for_month), ...input.spending.map((s) => s.month)])].sort();

  for (const month of months) {
    for (const wire of wires.filter((w) => w.for_month === month)) {
      const cost = wireCost(wire);
      for (const share of cost.shares) {
        pool(share.fund_id).kes += share.kes;
        pool(share.fund_id).usd += share.usd;
      }
      unassigned.kes += cost.unassigned.kes;
      unassigned.usd += cost.unassigned.usd;
      fees.push({ ...cost.fee, wire_id: wire.id, month });
      latest = wire;
    }
    for (const item of input.spending.filter((s) => s.month === month)) {
      const from = pool(item.fund_id);
      const covered = Math.max(0, Math.min(item.kes, from.kes));
      const beyond = item.kes - covered;
      let usd = covered > 0 ? mulDiv(from.usd, covered, from.kes) : 0;
      if (beyond !== 0) {
        if (!latest) throw new Error(`No exchange rate is known yet for spending in ${month}`);
        usd += mulDiv(latest.usd_paid, beyond, latest.kes_sent);
      }
      from.kes -= item.kes;
      from.usd -= usd;
      const rate = usd !== 0 ? effectiveRate(cents(usd), item.kes) : latest ? effectiveRate(latest.usd_paid, latest.kes_sent) : 0;
      spending.push({ ...item, usd: cents(usd), rate_used: rate });
    }
  }

  const end = held();
  const total = <T>(rows: T[], pick: (row: T) => number): number => rows.reduce((sum, row) => sum + pick(row), 0);
  return {
    spending,
    fees,
    closing: [...pools].map(([fund_id, p]) => ({ fund_id, kes: kes(p.kes), usd: cents(p.usd) })),
    unassigned: { kes: kes(unassigned.kes), usd: cents(unassigned.usd) },
    bridge: {
      kes: {
        start: kes(start.kes),
        wired: kes(total(wires, (w) => w.kes_sent)),
        fees: kes(total(fees, (f) => f.kes)),
        spent: kes(total(spending, (s) => s.kes)),
        end: kes(end.kes + unassigned.kes),
      },
      usd: {
        start: cents(start.usd),
        wired: cents(total(wires, (w) => w.usd_paid)),
        fees: cents(total(fees, (f) => f.usd)),
        spent: cents(total(spending, (s) => s.usd)),
        end: cents(end.usd + unassigned.usd),
      },
    },
  };
}
