import { POTS } from '../model/categories';
import { monthOf, showDate } from '../model/dates';
import { matchWires, splitsFor, type Books } from '../model/derive';
import { DEFAULT_BANK_FEE, defaultForMonth, effectiveRate, kesReceived } from '../model/kenya';
import { cents, formatUsd, kes, sumKes, type Kes } from '../model/money';
import type { CheckNote, SourceDocument, Wire, WireSplit } from '../model/tables';
import type { Changes } from '../store/store';
import { makeChecks, notesFor, type Answers, type Check, type SaveInfo } from './checks';
import type { ReadXe } from './xeText';

export interface XeDraft {
  kind: 'xe'; sha256: string; file_name: string; read: ReadXe; for_month: string; bank_fee: Kes;
  /** Shillings by fund. Empty means: take it from the field report. */
  splits: Record<string, Kes>;
  answers: Answers;
}
const wireId = (draft: XeDraft) => `xe:${draft.read.reference}`;

export function makeXeDraft(read: ReadXe, file: { name: string; sha256: string }, books: Books): XeDraft {
  const id = `xe:${read.reference}`;
  const before = books.wires.find((w) => w.id === id);
  return {
    kind: 'xe', sha256: file.sha256, file_name: file.name, read, answers: {},
    for_month: before?.for_month ?? defaultForMonth(read.date), bank_fee: before?.kes_bank_fee ?? DEFAULT_BANK_FEE,
    splits: Object.fromEntries(books.wire_splits.filter((s) => s.wire_id === id).map((s) => [s.fund_id, s.kes])),
  };
}

const toWire = (draft: XeDraft): Wire => ({
  id: wireId(draft), method: 'xe', date: draft.read.date, account: 'checking', usd_paid: draft.read.total, kes_sent: draft.read.kes, kes_bank_fee: draft.bank_fee,
  kes_received: kesReceived(draft.read.kes, draft.bank_fee), effective_rate: effectiveRate(draft.read.total, draft.read.kes),
  for_month: draft.for_month, xe_reference: draft.read.reference,
});
const toSplits = (draft: XeDraft): WireSplit[] =>
  Object.entries(draft.splits).filter(([, amount]) => amount).map(([fund_id, amount]) => ({ id: `${wireId(draft)}:${fund_id}`, wire_id: wireId(draft), fund_id, kes: amount }));

const n = (value: number) => value.toLocaleString('en-US');

export function reviewXe(draft: XeDraft, books: Books): { checks: Check[]; ready: boolean; shares: { fund_id: string; kes: Kes }[]; received: Kes } {
  const { checks, add } = makeChecks(draft.answers);
  const { read } = draft;
  const wire = toWire(draft);
  const received = wire.kes_received!;
  const monthOk = /^20\d\d-(0[1-9]|1[0-2])$/.test(draft.for_month);
  if (!monthOk) add('month', 'problem', 'Which month does this wire pay for?', { can_explain: false });

  const sum = cents(read.sent + read.fee + read.taxes);
  add('total', sum === read.total ? 'ok' : 'problem', sum === read.total
    ? `${formatUsd(read.sent)} sent plus ${formatUsd(cents(read.fee + read.taxes))} in fees and taxes is the ${formatUsd(read.total)} taken from the bank.`
    : `The amounts add up to ${formatUsd(sum)}, but the total is ${formatUsd(read.total)}.`);
  // The printed rate has four decimals, so the shillings can be out by a few.
  const expected = (read.sent / 100) * read.rate;
  const close = Math.abs(expected - read.kes) <= 1 + (read.sent / 100) * 0.0001;
  add('rate', close ? 'ok' : 'problem', close
    ? `${formatUsd(read.sent)} at ${read.rate} is KES ${n(read.kes)}.`
    : `${formatUsd(read.sent)} at ${read.rate} would be about KES ${n(Math.round(expected))}, but the confirmation says ${n(read.kes)}.`);

  const wires = [...books.wires.filter((w) => w.id !== wire.id), wire];
  const wire_splits = [...books.wire_splits.filter((s) => s.wire_id !== wire.id), ...toSplits(draft)];
  const payment = matchWires(wires, books.bank_txns).get(wire.id);
  if (payment) add('bank', 'ok', `The bank shows the same ${formatUsd(read.total)} leaving on ${showDate(payment.date)}.`);
  else {
    const covered = books.statements.some((s) => s.account === 'checking' && s.from <= read.date && s.to >= read.date);
    // It can leave the bank a few days later, on the next statement.
    add('bank', 'note', `${covered ? 'The bank statement for that date doesn’t show' : 'No bank statement saved yet shows'} ${formatUsd(read.total)} leaving. The app will match it when it turns up.`);
  }

  const known = books.accounts.find((a) => a.id === 'checking');
  if (known && read.last4 && known.last4 !== read.last4) add('account', 'problem', `XE took this from an account ending in ${read.last4}, but Checking ends in ${known.last4}.`);

  const report = books.field_reports.find((r) => r.month === draft.for_month);
  const reported = report ? sumKes(books.field_pots.filter((p) => p.report_id === report.id).map((p) => p.received)) : null;
  const sent = sumKes(wires.filter((w) => w.method === 'xe' && w.for_month === draft.for_month).map((w) => w.kes_received ?? kes(0)));
  if (reported === null) add('report', 'note', 'The field report for that month isn’t saved yet. The app will compare them when it is.');
  else if (reported === sent) add('report', 'ok', `KES ${n(sent)} arrived after the bank’s fee, and the field report says the same.`);
  else if (sent < reported) add('report', 'note', `The field report says KES ${n(reported)} came in, and ${n(sent)} is accounted for so far. Another wire may still be missing.`);
  else add('report', 'problem', `KES ${n(sent)} was sent for that month after the bank’s fee, but the field report says ${n(reported)} came in. The difference is ${n(sent - reported)}.`);

  const entered = sumKes(Object.values(draft.splits));
  const shares = splitsFor(wire, { ...books, wires, wire_splits });
  if (entered) {
    add('split', entered === received ? 'ok' : 'problem', entered === received
      ? `The shares add up to KES ${n(received)}.`
      : `The shares add up to KES ${n(entered)}, but ${n(received)} arrived.`, entered === received ? {} : { can_explain: false });
  } else if (!shares.length) {
    add('split', 'note', 'How this wire is shared between funds isn’t known yet. Enter it below, or leave it for the field report to settle.');
  }
  return { checks, ready: checks.every((c) => c.answered), shares, received };
}

export function changesForXe(draft: XeDraft, books: Books & { documents: SourceDocument[]; check_notes: CheckNote[] }, info: SaveInfo): Changes {
  const { checks, ready } = reviewXe(draft, books);
  if (!ready) throw new Error('This confirmation still has questions to answer');
  const wire = toWire(draft);
  const splits = toSplits(draft);
  const document_id = `doc-${draft.sha256}`;
  const notes = notesFor(wire.id, checks, draft.answers, info.now);
  const old = books.wires.find((w) => w.id === wire.id);
  return {
    save: {
      wires: [wire], wire_splits: splits, check_notes: notes,
      documents: [{ id: document_id, type: 'xe', period: monthOf(wire.date), drive_file_id: info.drive_file_id, sha256: draft.sha256, status: 'confirmed' }],
      audit: [{ id: `${info.now}:${wire.id}`, timestamp: info.now, user: info.user, action: old ? 'replace' : 'add', record: wire.id, before: old ? JSON.stringify(old) : null, after: document_id }],
    },
    remove: {
      wire_splits: books.wire_splits.filter((s) => s.wire_id === wire.id && !splits.some((m) => m.id === s.id)).map((s) => s.id),
      check_notes: books.check_notes.filter((c) => c.report_id === wire.id && !notes.some((m) => m.id === c.id)).map((c) => c.id),
    },
  };
}
/** The funds a wire can be shared between. */
export const KENYA_FUNDS = [...new Set(Object.values(POTS).map((p) => p.fund_id))];
