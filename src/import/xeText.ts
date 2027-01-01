import { cents, kes, type Cents, type Kes } from '../model/money';

export interface ReadXe {
  reference: string; date: string; last4: string | null;
  sent: Cents; fee: Cents; taxes: Cents; total: Cents;
  /** As printed, for checking the shillings. */
  rate: number;
  kes: Kes;
  rows: string[];
}

export const isXe = (text: string): boolean => /Contract Number:\s*C?\d+/.test(text) && /\bXe\b/i.test(text);

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const usd = (text: string | undefined): Cents | null => (text === undefined ? null : cents(Number(text.replace(/[,.]/g, ''))));

/** Null if any figure the app needs isn't there. */
export function readXe(text: string): ReadXe | null {
  const find = (pattern: RegExp) => pattern.exec(text)?.[1];
  const date = /Contract Date:\s*(\d{1,2})\/([A-Za-z]{3})[a-z]*\/(\d{4})/.exec(text);
  const month = date ? MONTHS.indexOf(date[2]!.toLowerCase()) + 1 : 0;
  const reference = find(/Contract Number:\s*(C?\d+)/);
  const sent = usd(find(/^\s*Transfer Amount:\s*([\d,]+\.\d\d)\s*USD/m));
  const fee = usd(find(/Transfer Fee\(s\):\s*([\d,]+\.\d\d)\s*USD/));
  const taxes = usd(find(/Transfer Taxes:\s*([\d,]+\.\d\d)\s*USD/));
  const total = usd(find(/^\s*Total:\s*([\d,]+\.\d\d)\s*USD/m));
  const rate = find(/1\s*USD\s*=\s*([\d.,]+)\s*KES/);
  const received = find(/Total to Recipient\(s\):\s*([\d,]+)\.00\s*KES/);
  if (!date || !month || !reference || sent === null || total === null || !rate || !received) return null;
  return {
    reference, date: `${date[3]}-${String(month).padStart(2, '0')}-${date[1]!.padStart(2, '0')}`,
    last4: find(/Bank Account Number:\s*[*X]+(\d{4})\b/) ?? null,
    sent, fee: fee ?? cents(0), taxes: taxes ?? cents(0), total,
    rate: Number(rate.replace(/,/g, '')), kes: kes(Number(received.replace(/,/g, ''))), rows: text.split('\n'),
  };
}
