// Reads the two bank statements. Whether a row is money in or out comes from how the balance moves,
// which also proves that the amount was read correctly.
import { cents, type Cents } from '../model/money';

export interface ReadTxn { date: string; description: string; amount: Cents; balance: Cents; row: number; /** False if the balance didn't move by this amount. */ follows: boolean }
export interface ReadStatement {
  account: 'checking' | 'cia'; last4: string; from: string; to: string;
  opening: Cents; credits: Cents; debits: Cents; ending: Cents;
  txns: ReadTxn[]; unread: string[]; rows: string[];
}

const MONEY = '-?\\$?[\\d,]*\\.\\d\\d-?';
const toCents = (text: string): Cents => {
  const size = Number(text.replace(/[$,-]/g, '').replace('.', ''));
  return cents(text.includes('-') && size ? -size : size);
};
const isoDate = (month: string, day: string, year: string) => `${year.length === 2 ? `20${year}` : year}-${month.padStart(2, '0')}-${day}`;

export const isStatement = (text: string): boolean => /Total Checks\/Debits|DEBITS & CREDITS LEDGER/.test(text);

/** Null if something every statement has is missing. */
export function readStatement(text: string): ReadStatement | null {
  const rows = text.split('\n');
  const cia = /DEBITS & CREDITS LEDGER/.test(text);
  const header = cia ? readCiaHeader(text) : readCheckingHeader(text);
  if (!header) return null;

  const statement: ReadStatement = { account: cia ? 'cia' : 'checking', ...header, txns: [], unread: [], rows };
  const row = new RegExp(`^(\\d{1,2})/(\\d\\d)\\s+(.*\\S)\\s{2,}(${MONEY})\\s{2,}(${MONEY})$`);
  let inside = false;
  let balance = header.opening;
  rows.forEach((raw, index) => {
    const line = raw.trim();
    if (/^Date\s+Description\s/.test(line)) return void (inside = true);
    if (/ENDING BALANCE\s{2,}/.test(line) || /^FEE RECAP/.test(line)) return void (inside = false);
    if (!inside || /ENDING BALANCE FROM PRIOR/.test(line)) return;
    const match = row.exec(line);
    if (!match) {
      // Wrapped descriptions have no date. A dated row that doesn't fit must not be lost.
      if (/^\d{1,2}\/\d\d\s/.test(line)) statement.unread.push(line);
      return;
    }
    const [, month, day, description, amountText, balanceText] = match as unknown as [string, string, string, string, string, string];
    const size = Math.abs(toCents(amountText));
    const next = toCents(balanceText);
    const out = next - balance === -size;
    // A statement from December into January has two years in it.
    const end = statement.to;
    const sameYear = isoDate(month, day, end.slice(0, 4));
    const date = sameYear <= end ? sameYear : isoDate(month, day, String(Number(end.slice(0, 4)) - 1));
    statement.txns.push({
      date, description: description.replace(/\s+/g, ' '), amount: cents(out ? -size : size), balance: next, row: index,
      follows: out || next - balance === size,
    });
    balance = next;
  });
  return statement;
}

type Header = Pick<ReadStatement, 'last4' | 'from' | 'to' | 'opening' | 'credits' | 'debits' | 'ending'>;

function readCheckingHeader(text: string): Header | null {
  const dates = /Statement Date:\s*(\d\d)\/(\d\d)\/(\d\d)\s+through\s+(\d\d)\/(\d\d)\/(\d\d)/.exec(text);
  const account = /Account\s+[X*]+(\d{4})\b/.exec(text);
  const totals = new RegExp(`Ending Statement Balance\\s*\\n\\s*(${MONEY})\\s+(${MONEY})\\s+(${MONEY})\\s+(${MONEY})`).exec(text);
  if (!dates || !account || !totals) return null;
  const [opening, credits, debits, ending] = totals.slice(1).map(toCents) as [Cents, Cents, Cents, Cents];
  return { last4: account[1]!, from: isoDate(dates[1]!, dates[2]!, dates[3]!), to: isoDate(dates[4]!, dates[5]!, dates[6]!), opening, credits, debits, ending };
}

function readCiaHeader(text: string): Header | null {
  const account = /Account Number:\s*[X*]+(\d{4})\b/.exec(text);
  const begin = new RegExp(`Beginning Balance as of\\s+(\\d\\d)/(\\d\\d)/(\\d{4})\\s+(${MONEY})`).exec(text);
  const end = new RegExp(`Ending Balance as of\\s+(\\d\\d)/(\\d\\d)/(\\d{4})\\s+(${MONEY})`).exec(text);
  const credits = new RegExp(`Deposits and Credits\\s+\\d+\\s+(${MONEY})`).exec(text);
  const debits = new RegExp(`Withdrawals and Debits\\s+\\d+\\s+(${MONEY})`).exec(text);
  if (!account || !begin || !end || !credits || !debits) return null;
  return {
    last4: account[1]!, from: isoDate(begin[1]!, begin[2]!, begin[3]!), to: isoDate(end[1]!, end[2]!, end[3]!),
    opening: toCents(begin[4]!), ending: toCents(end[4]!), credits: toCents(credits[1]!), debits: toCents(debits[1]!),
  };
}
