import { addMonths, monthOf, monthsBetween } from './dates';
import { cents, mulDiv, sumCents, type Cents } from './money';
import type { Pledge } from './tables';

/** Months still to come after the end of `month`. */
export function monthsRemaining(pledge: Pledge, month: string): number {
  const used = monthsBetween(pledge.covers_from, month) + 1;
  return pledge.months - Math.min(pledge.months, Math.max(0, used));
}

/** What must still be held back at the end of `month`. */
export function reserved(pledge: Pledge, month: string): Cents {
  if (!Number.isInteger(pledge.months) || pledge.months < 1) throw new Error(`Pledge ${pledge.id} must cover at least one month`);
  if (month < monthOf(pledge.date_paid)) return cents(0);
  return cents(mulDiv(pledge.amount_paid, monthsRemaining(pledge, month), pledge.months));
}

/**
 * What moves to General Operating at the end of `month`. Over the pledge's life this adds up
 * to exactly what was paid. If it was paid late, the months already past are released at once.
 */
export function released(pledge: Pledge, month: string): Cents {
  const paidMonth = monthOf(pledge.date_paid);
  if (month < paidMonth) return cents(0);
  const before = month === paidMonth ? pledge.amount_paid : reserved(pledge, addMonths(month, -1));
  return cents(before - reserved(pledge, month));
}

export const totalReserved = (pledges: Pledge[], month: string): Cents => sumCents(pledges.map((p) => reserved(p, month)));
