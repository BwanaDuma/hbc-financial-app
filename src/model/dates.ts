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

const DAY = 86_400_000;
const utc = (date: string): number => Date.parse(`${date}T00:00:00Z`);

/** Weekdays from one date to another. Bank holidays aren't known, so they count. */
export function businessDaysBetween(a: string, b: string): number {
  const [from, to] = [utc(a), utc(b)].sort((x, y) => x - y) as [number, number];
  let days = 0;
  for (let day = from + DAY; day <= to; day += DAY) if (![0, 6].includes(new Date(day).getUTCDay())) days++;
  return days;
}

/** For messages: "Mar 4, 2030". */
export const showDate = (date: string): string =>
  new Date(utc(date)).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

/** The last day of a month: "2030-02" gives "2030-02-28". */
export const lastDay = (month: string): string => new Date(utc(`${addMonths(month, 1)}-01`) - DAY).toISOString().slice(0, 10);
