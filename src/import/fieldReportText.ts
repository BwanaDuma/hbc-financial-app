// Reads the text of a monthly field report. It never guesses silently: money it can't place goes in `unread`.
import { POTS } from '../model/categories';
import { kes, type Kes } from '../model/money';
import type { Pot } from '../model/tables';

export interface ReadLine {
  id: string;
  /** Lines counted together by one printed total. */
  group: number;
  pot: Pot | null;
  date: string | null;
  description: string;
  kes: Kes;
  category_id: string | null;
  /** Row in the document, for showing where it came from. */
  row: number;
}
export interface PrintedTotal { label: string; printed: Kes; groups: number[] }
export interface PotFigures {
  opening: Kes | null;
  withdrawn: Kes | null;
  /** From the section's own summary, without any balance brought forward. */
  income: Kes | null;
  closing: Kes[];
}
export interface ReadReport {
  rows: string[];
  month: string | null;
  /** Other months named in headings, which are usually leftovers from an earlier report. */
  other_months: string[];
  lines: ReadLine[];
  totals: PrintedTotal[];
  pots: Partial<Record<Pot, PotFigures>>;
  /** Last month's overspending, listed again as the first expense. Not new spending. */
  repeated_opening: { group: number; kes: Kes } | null;
  /** Rows with an amount that the reader could not place. */
  unread: string[];
}

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const MONTH_YEAR = new RegExp(`\\b(${MONTHS.join('|')})\\.?,?\\s+(20\\d\\d)\\b`, 'i');
const DATE = new RegExp(`^(\\d{1,2})\\s*(?:st|nd|rd|th)?\\s+(?:of\\s+)?(${MONTHS.join('|')})\\b\\.?,?\\s*(20\\d\\d)?\\W*$`, 'i');

const NUMBER = '\\d{1,3}(?:,\\d{3})+|\\d+';
const AMOUNT = `(?:(?:ksh?s?|kes)\\.?\\s*)?(-\\s*ve|-)?\\s*(${NUMBER})(?:\\.00)?(?:\\s*/\\s*[=-])?`;
const AMOUNT_ONLY = new RegExp(`^\\s*${AMOUNT}[\\s.]*$`, 'i');
const AMOUNT_FIRST = new RegExp(`^${AMOUNT}(?:\\s*=\\s*|\\s+)(\\D.*)$`, 'i');
// Not the "=" of "500/=".
const LEADER = /\.{2,}|(?<!\/\s*)=|_{2,}/g;

// Old Word files can leave raw Windows codes where dashes and quotes should be.
const WINDOWS: Record<string, string> = { '\x85': '...', '\x91': "'", '\x92': "'", '\x93': '"', '\x94': '"', '\x96': '-', '\x97': '-' };
const clean = (row: string) =>
  row.replace(/[\x85\x91-\x94\x96\x97]/g, (c) => WINDOWS[c]!).replace(/[\u00a0\u2007\u202f]/g, ' ').replace(/\t/g, '   ').replace(/[\u2010-\u2015\u2212]/g, '-').replace(/\u2026/g, '...').replace(/[\u2018\u2019]/g, "'").trimEnd();

const toKes = (sign: string | undefined, digits: string): Kes => kes(Number(digits.replaceAll(',', '')) * (sign ? -1 : 1));

function amountOnly(text: string): Kes | null {
  const match = AMOUNT_ONLY.exec(text);
  return match ? toKes(match[1], match[2]!) : null;
}

interface Row { label: string; /** Everything between the label and the amount. */ working: string; amounts: (Kes | null)[] }

/** Takes the amounts after the last leader, so numbers inside a description are never mistaken for money. */
function readRow(row: string, twoColumns = false): Row | null {
  const text = row.trim().replace(/^\d{1,2}\s*[.)](?!\d)\s*/, '');
  const leaders = [...text.matchAll(LEADER)];
  const last = leaders.at(-1);
  const split = (rest: string): (Kes | null)[] | null => {
    // Columns can sit close together, so where two are expected one space is enough.
    const parts = rest.trim().split(twoColumns && !/-\s*ve/i.test(rest) ? /\s+/ : /\s{2,}/);
    const amounts = parts.map(amountOnly);
    return amounts.every((a, i) => a !== null || /^-\.?$/.test(parts[i]!)) && amounts.some((a) => a !== null) ? amounts : null;
  };
  if (last) {
    const amounts = split(text.slice(last.index + last[0].length));
    if (amounts) {
      const first = leaders[0]!;
      const label = text.slice(0, first.index).replace(/[\s.:]+$/, '');
      if (label) return { label, working: text.slice(first.index + first[0].length, last.index), amounts };
    }
  }
  const before = AMOUNT_FIRST.exec(text);
  if (before && !DATE.test(text)) return { label: before[3]!.replace(/[\s.]+$/, ''), working: '', amounts: [toKes(before[1], before[2]!)] };
  // No leader: only trust amounts set apart by a wide gap, as in a table.
  const columns = /^(.*?\S)\s{2,}(\S.*)$/.exec(text);
  const amounts = columns && split(columns[2]!);
  return amounts ? { label: columns![1]!.replace(/[\s.:]+$/, ''), working: '', amounts } : null;
}

/** "Income = XE withdrawal 5,000": in a summary the amount may follow words instead of a leader. */
function looseSummaryRow(row: string): Row | null {
  const match = /^(?:\d{1,2}\s*[.)]\s*)?([^=]+?)\s*=\s*(.*\D\s)(\S+)$/.exec(row);
  const amount = match && amountOnly(match[3]!);
  return amount ? { label: match![1]!, working: match![2]!, amounts: [amount] } : null;
}

export function potOf(label: string): Pot | null {
  const found = ([
    [/benevol/i, 'benevolence'],
    [/high\s*-?\s*school|secondary/i, 'high_school'],
    [/college|universit|tuition|accomm?odation|exam/i, 'college'],
    [/audit/i, 'audit'],
    [/build|construct|housing|classroom/i, 'building'],
    [/hbc|hba|month|salar|regular/i, 'monthly'],
  ] as [RegExp, Pot][]).find(([pattern]) => pattern.test(label));
  return found ? found[1] : null;
}

type Mode = 'start' | 'opening' | 'withdrawals' | 'items' | 'salaries' | 'summary' | 'closing';
const FORWARD = /balance\s+(brought|carried)\s+(forward|down)|\bb\.?c\.?f\b|\bb\/f\b|\bc\/f\b/i;

export function readFieldReport(text: string): ReadReport {
  const rows = text.split(/\r\n|\r|\n|\f/).map(clean);
  const report: ReadReport = { rows, month: null, other_months: [], lines: [], totals: [], pots: {}, repeated_opening: null, unread: [] };
  let mode: Mode = 'start';
  let pot: Pot | null = null;
  let date: string | null = null;
  let twoColumns = false;
  let lodgingOnly = false;
  let groups: number[] = [];
  let sinceTotal: number[] = [];
  let nextGroup = 0;
  let sectionTotals = 0;
  let salaries = { staff: 0, pay: 0, nssf: 0 };

  const figures = (p: Pot) => (report.pots[p] ??= { opening: null, withdrawn: null, income: null, closing: [] });
  const openGroup = (): number => {
    const group = nextGroup++;
    groups.push(group);
    sinceTotal.push(group);
    return group;
  };
  const startSection = (next: Mode, nextPot: Pot | null) => {
    mode = next;
    pot = nextPot;
    date = null;
    twoColumns = false;
    lodgingOnly = false;
    groups = [];
    sinceTotal = [];
    sectionTotals = 0;
  };
  const addLine = (group: number, description: string, amount: Kes, row: number, category_id: string | null = null) =>
    report.lines.push({ id: String(report.lines.length + 1), group, pot, date, description, kes: amount, category_id, row });
  const columnGroup = (index: number): number => {
    while (sinceTotal.length <= index) openGroup();
    return sinceTotal[index]!;
  };

  rows.forEach((row, index) => {
    const text = row.trim();
    if (!text) return;

    const day = DATE.exec(text);
    if (day) {
      const year = day[3] ?? report.month?.slice(0, 4);
      const month = String(MONTHS.indexOf(day[2]!.toLowerCase()) + 1).padStart(2, '0');
      if (mode !== 'items') startSection('items', 'monthly');
      date = year ? `${year}-${month}-${day[1]!.padStart(2, '0')}` : null;
      return;
    }

    const named = MONTH_YEAR.exec(text);
    const item = readRow(text, twoColumns) ?? (mode === 'summary' ? looseSummaryRow(text) : null);
    if (named && !item) {
      const month = `${named[2]}-${String(MONTHS.indexOf(named[1]!.toLowerCase()) + 1).padStart(2, '0')}`;
      if (!report.month) report.month = month;
      // "September - December" describes a term, not the report's month.
      else if (month !== report.month && !new RegExp(`(${MONTHS.join('|')})\\s*(-|to)\\s*(${MONTHS.join('|')})`, 'i').test(text)) report.other_months.push(month);
    }

    if (!item) return heading(text);
    const first = item.amounts[0] ?? null;
    const amount = item.amounts.findLast((a) => a !== null)!;

    if (mode === 'opening' || mode === 'closing') {
      const where = potOf(item.label);
      if (!where) return void report.unread.push(text);
      if (mode === 'opening') figures(where).opening = kes((figures(where).opening ?? 0) + amount);
      else figures(where).closing.push(amount);
      return;
    }
    if (mode === 'withdrawals') {
      const where = potOf(item.label);
      if (!where) return void report.unread.push(text);
      figures(where).withdrawn = kes((figures(where).withdrawn ?? 0) + amount);
      return;
    }
    if (mode === 'summary') {
      if (!pot) return void report.unread.push(text);
      if (/^income/i.test(item.label)) {
        const withOpening = FORWARD.test(item.working) || /balance/i.test(item.working);
        figures(pot).income = kes(amount - (withOpening ? (figures(pot).opening ?? 0) : 0));
      } else if (FORWARD.test(item.label)) {
        figures(pot).closing.push(amount);
      } else if (/^expenditure/i.test(item.label) && sectionTotals === 0 && groups.length) {
        report.totals.push({ label: POTS[pot].name, printed: amount, groups: [...groups] });
      }
      return;
    }
    if (/^(grand\s+)?total/i.test(item.label)) {
      if (!groups.length) return void report.unread.push(text);
      if (mode === 'salaries') finishSalaries(index);
      sectionTotals++;
      const label = mode === 'salaries' ? 'Salaries and NSSF' : pot ? POTS[pot].name : 'Other';
      if (/^grand/i.test(item.label)) report.totals.push({ label: `${label}, grand total`, printed: amount, groups: [...groups] });
      else if (mode === 'salaries') {
        // "265 | 15 = 280": two column totals, then both together.
        const columns = item.working.trim() ? [] : item.amounts;
        const before = /^\D*([\d,]+)\s+([\d,]+)\s*=/.exec(text);
        if (before) {
          report.totals.push({ label: 'Salaries', printed: toKes(undefined, before[1]!), groups: [groups[0]!] });
          report.totals.push({ label: 'NSSF', printed: toKes(undefined, before[2]!), groups: [groups[1]!] });
        }
        if (before || columns.length < 2) report.totals.push({ label, printed: amount, groups: [...groups] });
        else columns.forEach((c, i) => c !== null && groups[i] !== undefined && report.totals.push({ label: i ? 'NSSF' : 'Salaries', printed: c, groups: [groups[i]!] }));
      } else if (item.amounts.length > 1) {
        const names = ['tuition', 'accommodation'];
        item.amounts.forEach((a, i) => a !== null && report.totals.push({ label: `${label} ${names[i] ?? ''}`.trim(), printed: a, groups: [columnGroup(i)] }));
      } else report.totals.push({ label, printed: amount, groups: [...sinceTotal] });
      sinceTotal = [];
      return;
    }
    if (mode === 'salaries') {
      // Names and individual pay are not kept: only the two totals.
      const pay = /^(.*?\D)\s+([\d,]+)\s+([\d,]+)[\s.]*$/.exec(text.replace(/^\d{1,2}\s*[.)]\s*/, ''));
      const [payAmount, nssf] = pay ? [amountOnly(pay[2]!), amountOnly(pay[3]!)] : [first, null];
      if (payAmount === null) return void report.unread.push(text);
      while (groups.length < 2) openGroup();
      salaries = { staff: salaries.staff + 1, pay: salaries.pay + payAmount, nssf: salaries.nssf + (nssf ?? 0) };
      return;
    }
    if (mode === 'start') return void report.unread.push(text);

    // An ordinary expense.
    if (pot === 'monthly' && FORWARD.test(item.label)) {
      report.repeated_opening = { group: columnGroup(0), kes: amount };
      return;
    }
    if (twoColumns || item.amounts.length === 2) {
      if (item.amounts.length > 2) return void report.unread.push(text);
      item.amounts.forEach((a, i) => {
        const group = columnGroup(i);
        if (a) addLine(group, item.label, a, index, pot === 'college' ? (i ? 'lodging' : 'college') : null);
      });
      return;
    }
    if (item.amounts.length > 2) return void report.unread.push(text);
    addLine(columnGroup(0), item.label, amount, index, lodgingOnly ? 'lodging' : null);
  });
  if (salaries.staff) finishSalaries(rows.length - 1);
  return report;

  function finishSalaries(row: number) {
    if (!salaries.staff) return;
    addLine(groups[0]!, `Salaries, ${salaries.staff} staff`, kes(salaries.pay), row, 'salaries');
    if (salaries.nssf) addLine(groups[1]!, 'NSSF for staff', kes(salaries.nssf), row, 'salaries');
    salaries = { staff: 0, pay: 0, nssf: 0 };
  }

  function heading(text: string) {
    if (/tuition/i.test(text) && /accomm?odation/i.test(text) && !/^[A-Z]\s*[.)]/.test(text) && /\s{2,}/.test(text)) {
      twoColumns = true;
      return;
    }
    if (mode === 'salaries' && salaries.staff) finishSalaries(rows.length - 1);
    if (/^summary/i.test(text)) return void (mode = 'summary');
    if (/^balance\s+brought/i.test(text)) return startSection('opening', null);
    if (/^balance\s+carried/i.test(text)) return startSection('closing', null);
    if (/withdrawal/i.test(text) && !/\d/.test(text)) return startSection('withdrawals', null);
    if (/^expenditures?\W*$/i.test(text)) return startSection('items', 'monthly');
    if (/^expenditure/i.test(text)) return; // the report's title
    if (/salar/i.test(text)) return startSection('salaries', 'monthly');
    const lettered = /^[A-Z]\s*[.)]\s/.test(text);
    const shouted = text === text.toUpperCase() && /[A-Z]{3}/.test(text);
    if (!lettered && !shouted && !/^(high school|college|benevolence|building|audit)/i.test(text)) {
      // Never drop something that looks like money without saying so.
      if (/\d,\d{3}|\d{3}/.test(text.replace(MONTH_YEAR, ''))) report.unread.push(text);
      return;
    }
    const next = potOf(text);
    // A sub-heading such as "OTHER ITEMS" stays in the section it is in.
    if (!next && !lettered && mode === 'items' && pot !== 'monthly') return;
    startSection('items', next);
    lodgingOnly = next === 'college' && /accomm?odation/i.test(text) && !/fee|tuition/i.test(text);
  }
}
