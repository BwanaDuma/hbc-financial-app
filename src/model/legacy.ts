// How the old spreadsheet calculated reserves. For regression tests only: the app never uses these.
import { cents, mulDiv, sumCents, type Cents } from './money';

const STUDENT_SHARE = 450_000;

export const quarterlyDifference = (expectedExpense: Cents, sponsorship: Cents): Cents =>
  cents(expectedExpense - (sponsorship - STUDENT_SHARE));

export const studentFund = (prior: Cents, wired: Cents): Cents => cents(prior + STUDENT_SHARE - wired);

export const extraSupport = (i: { prior: Cents; received: Cents; otherExpenses: Cents; difference: Cents; wiredOrMoved: Cents }): Cents =>
  cents(i.prior + i.received - (i.otherExpenses + i.difference + i.wiredOrMoved));

export const prepaidLeft = (total: Cents, quarterNumber: number): Cents => cents(total - mulDiv(total, quarterNumber, 4));

/** The old sheet left a negative Extra Support out of the total. The app does not. */
export const legacyTotalReserved = (i: { student: Cents; extra: Cents; prepaid: Cents; capital: Cents }): Cents =>
  sumCents([i.student, cents(Math.max(0, i.extra)), i.prepaid, i.capital]);

export const unallocated = (bankEnding: Cents, totalReserved: Cents): Cents => cents(bankEnding - totalReserved);
