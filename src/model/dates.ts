// Dates are 'YYYY-MM-DD', months 'YYYY-MM', quarters '2030-Q1'. Plain text, so no time zone can shift them.

function monthNumber(month: string): number {
  const match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(month);
  if (!match) throw new Error(`Not a month: ${month}`);
  return Number(match[1]) * 12 + Number(match[2]) - 1;
}

export const monthOf = (date: string): string => date.slice(0, 7);

export function addMonths(month: string, count: number): string {
  const n = monthNumber(month) + count;
  return `${Math.floor(n / 12)}-${String((n % 12) + 1).padStart(2, '0')}`;
}

export const monthsBetween = (from: string, to: string): number => monthNumber(to) - monthNumber(from);

export function quarterDates(quarter: string): { from: string; to: string; months: string[] } {
  const match = /^(\d{4})-Q([1-4])$/.exec(quarter);
  if (!match) throw new Error(`Not a quarter: ${quarter}`);
  const first = `${match[1]}-${String(Number(match[2]) * 3 - 2).padStart(2, '0')}`;
  const last = addMonths(first, 2);
  const lastDay = match[2] === '1' || match[2] === '4' ? 31 : 30;
  return { from: `${first}-01`, to: `${last}-${lastDay}`, months: [first, addMonths(first, 1), last] };
}
