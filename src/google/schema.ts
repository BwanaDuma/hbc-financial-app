// How each table looks in the Google Sheet. Money is shown in dollars there, so people can read it.
import type { TableName, Tables } from '../model/tables';
import { Problem } from '../problem';

type Type = 'text' | 'text?' | 'date' | 'date?' | 'usd' | 'usd?' | 'kes' | 'kes?' | 'number' | 'number?' | 'yes/no';
export type Cell = string | number | boolean;

export const SCHEMA: { [T in TableName]: Record<keyof Tables[T], Type> } = {
  accounts: { id: 'text', name: 'text', last4: 'text', opening_date: 'date', opening_balance: 'usd' },
  funds: { id: 'text', name: 'text', purpose: 'text', restricted: 'yes/no', target: 'usd?', active: 'yes/no' },
  categories: { id: 'text', name: 'text', group: 'text', active: 'yes/no' },
  documents: { id: 'text', type: 'text', period: 'text', drive_file_id: 'text?', sha256: 'text', status: 'text' },
  bank_txns: { id: 'text', account: 'text', date: 'date', description: 'text', amount: 'usd', type: 'text', document_id: 'text', matched_to: 'text?', category_id: 'text?', fund_id: 'text?', note: 'text' },
  statements: { id: 'text', account: 'text', from: 'date', to: 'date', opening: 'usd', ending: 'usd', document_id: 'text' },
  donations: { id: 'text', external_key: 'text', date: 'date', contact_id: 'text', gross_amount: 'usd', campaign: 'text', method: 'text', fund_id: 'text', batch_id: 'text?' },
  gifts: { id: 'text', period_id: 'text', from: 'text', to: 'text', campaign: 'text', fund_id: 'text', gross_amount: 'usd', count: 'number', document_id: 'text' },
  gift_deposits: { id: 'text', txn_id: 'text', period_id: 'text', fund_id: 'text?', amount: 'usd' },
  wires: {
    id: 'text', method: 'text', date: 'date', account: 'text', usd_paid: 'usd', kes_sent: 'kes?', kes_bank_fee: 'kes?', kes_received: 'kes?',
    effective_rate: 'number?', for_month: 'text', xe_reference: 'text?',
  },
  wire_splits: { id: 'text', wire_id: 'text', fund_id: 'text', kes: 'kes' },
  field_reports: { id: 'text', month: 'text', document_id: 'text', status: 'text' },
  field_lines: {
    id: 'text', report_id: 'text', date: 'date?', description: 'text', kes: 'kes', category_id: 'text', pot: 'text', fund_id: 'text', source: 'text',
    usd: 'usd?', rate_used: 'number?',
  },
  field_pots: { id: 'text', report_id: 'text', pot: 'text', opening: 'kes', received: 'kes', correction: 'kes', note: 'text' },
  check_notes: { id: 'text', report_id: 'text', check: 'text', message: 'text', explanation: 'text', date: 'date' },
  fund_entries: { id: 'text', date: 'date', fund_id: 'text', account_id: 'text', amount: 'usd', kind: 'text', source_type: 'text', source_id: 'text', note: 'text' },
  pledges: { id: 'text', contact_id: 'text', amount_paid: 'usd', date_paid: 'date', covers_from: 'text', months: 'number' },
  rules: { id: 'text', pattern: 'text', category_id: 'text?', fund_id: 'text?', source: 'text' },
  periods: { id: 'text', quarter: 'text', status: 'text', closed_at: 'text?', snapshot: 'text?' },
  audit: { id: 'text', timestamp: 'text', user: 'text', action: 'text', record: 'text', before: 'text?', after: 'text?' },
};
export const TABLES = Object.keys(SCHEMA) as TableName[];
export const columnsOf = (table: TableName): [string, Type][] => Object.entries(SCHEMA[table]) as [string, Type][];

export const numberFormat = (type: Type): { type: string; pattern: string } | null =>
  type.startsWith('usd') ? { type: 'NUMBER', pattern: '#,##0.00' }
    : type.startsWith('kes') ? { type: 'NUMBER', pattern: '#,##0' }
      // Plain text, so Sheets never turns "2030-03" or an account's "0042" into something else.
      : type.startsWith('text') || type.startsWith('date') ? { type: 'TEXT', pattern: '@' }
        : null;

export function toCell(value: unknown, type: Type): Cell | null {
  if (value === null || value === undefined || value === '') return null;
  return type.startsWith('usd') ? (value as number) / 100 : (value as Cell);
}

function fromCell(cell: Cell | undefined, type: Type, where: string): unknown {
  const optional = type.endsWith('?');
  const empty = cell === undefined || cell === '';
  if (empty) {
    if (optional) return null;
    if (type === 'text') return '';
    throw new Problem(`${where} is empty in the Google Sheet. Fix it there, or undo the change with File > Version history.`);
  }
  const wrong = () => new Problem(`${where} has “${cell}” in the Google Sheet, which the app can’t use. Fix it there, or undo the change with File > Version history.`);
  switch (type.replace('?', '')) {
    case 'text': return String(cell);
    case 'date':
      if (!/^\d{4}-\d\d-\d\d$/.test(String(cell))) throw wrong();
      return cell;
    case 'yes/no':
      if (typeof cell !== 'boolean') throw wrong();
      return cell;
    case 'usd': {
      const value = typeof cell === 'number' ? Math.round(cell * 100) : NaN;
      if (!Number.isSafeInteger(value) || Math.abs(value / 100 - (cell as number)) > 1e-6) throw wrong();
      return value;
    }
    case 'kes':
      if (!Number.isSafeInteger(cell)) throw wrong();
      return cell;
    default:
      if (typeof cell !== 'number') throw wrong();
      return cell;
  }
}

/** Finds columns by their heading, so their order in the sheet doesn't matter. */
export function readTable<T extends TableName>(table: T, values: Cell[][]): Tables[T][] {
  const [head = [], ...rows] = values;
  const columns = columnsOf(table).map(([name, type]) => {
    const at = head.indexOf(name);
    if (at < 0 && rows.length) throw new Problem(`The “${table}” tab in the Google Sheet has lost its “${name}” column. Undo that with File > Version history.`);
    return { name, type, at };
  });
  return rows.flatMap((row, i) => {
    if (row.every((cell) => cell === '')) return [];
    return [Object.fromEntries(columns.map(({ name, type, at }) =>
      [name, fromCell(row[at], type, `“${name}” in row ${i + 2} of the “${table}” tab`)])) as unknown as Tables[T]];
  });
}
