import { CASH_TO_KENYA, simplify, sortPayment } from '../model/categories';
import { monthOf, showDate } from '../model/dates';
import { isXePayment, matchWires, type Books } from '../model/derive';
import { cents, formatUsd, sumCents } from '../model/money';
import type { Account, BankTxn, CheckNote, Rule, SourceDocument, Statement } from '../model/tables';
import type { Changes } from '../store/store';
import { makeChecks, notesFor, type Answers, type Check, type SaveInfo } from './checks';
import type { ReadStatement, ReadTxn } from './statementText';

export interface DraftTxn extends ReadTxn {
  id: string; type: BankTxn['type']; category_id: string | null; fund_id: string | null; note: string; remember: boolean;
}
export interface BankDraft {
  kind: 'bank'; sha256: string; file_name: string; statement: ReadStatement; txns: DraftTxn[]; answers: Answers;
}
export const ACCOUNT_NAMES = { checking: 'Checking', cia: 'Community Impact Account' };

export function makeBankDraft(statement: ReadStatement, file: { name: string; sha256: string }, rules: Rule[], saved: BankTxn[]): BankDraft {
  const seen = new Map<string, number>();
  return {
    kind: 'bank', sha256: file.sha256, file_name: file.name, statement, answers: {},
    txns: statement.txns.map((t): DraftTxn => {
      // The balance after each row makes this unique, and the same on every copy of the statement.
      const same = `${statement.account}:${t.date}:${t.amount}:${t.balance}`;
      const times = (seen.get(same) ?? 0) + 1;
      seen.set(same, times);
      const id = times > 1 ? `${same}:${times}` : same;
      const type = t.amount > 0 ? (/interest/i.test(t.description) ? 'interest' : 'deposit')
        : isXePayment(t.description) ? 'wire' : /^check\b/i.test(t.description) ? 'check' : 'payment';
      const before = saved.find((s) => s.id === id);
      const sorted = before ?? (type === 'interest' ? { category_id: null, fund_id: 'savings' }
        : type === 'payment' ? sortPayment(t.description, rules) : { category_id: null, fund_id: null });
      return { ...t, id, type, category_id: sorted.category_id, fund_id: sorted.fund_id, note: before?.note ?? '', remember: type === 'payment' && !before };
    }),
  };
}

export const needsSorting = (t: DraftTxn): boolean =>
  (t.type === 'payment' || t.type === 'check') && (!t.category_id || !t.fund_id || (t.type === 'check' && !t.note.trim()));

export function reviewBank(draft: BankDraft, books: Books): { checks: Check[]; ready: boolean; matched: Map<string, string> } {
  const { checks, add } = makeChecks(draft.answers);
  const s = draft.statement;
  const name = ACCOUNT_NAMES[s.account];
  const fix = { can_explain: false };
  if (s.unread.length) add('unread', 'problem', `The app couldn’t read ${s.unread.length === 1 ? 'this row' : 'these rows'}: “${s.unread.join('”, “')}”.`, fix);

  const unsorted = draft.txns.filter(needsSorting);
  if (unsorted.length) add('sort', 'problem', `Say what ${unsorted.length === 1 ? 'this payment was' : `these ${unsorted.length} payments were`} for, below: ${unsorted.map((t) => `“${t.description}”`).join(', ')}.`, fix);

  // 1. Each running balance
  const broken = draft.txns.filter((t) => !t.follows);
  if (broken.length) add('running', 'problem', `The balance doesn’t follow from the row before at: ${broken.map((t) => `${showDate(t.date)} “${t.description}”`).join(', ')}.`, fix);
  else add('running', 'ok', 'Every balance follows from the one before it.');

  // 2. The totals at the top
  const credits = sumCents(draft.txns.filter((t) => t.amount > 0).map((t) => t.amount));
  const debits = cents(-sumCents(draft.txns.filter((t) => t.amount < 0).map((t) => t.amount)));
  const same = credits === s.credits && debits === s.debits && s.opening + credits - debits === s.ending;
  add('totals', same ? 'ok' : 'problem', same
    ? `${formatUsd(s.opening)} at the start, plus ${formatUsd(credits)} in, less ${formatUsd(debits)} out is ${formatUsd(s.ending)}, as the statement says.`
    : `The rows add up to ${formatUsd(credits)} in and ${formatUsd(debits)} out, but the statement says ${formatUsd(s.credits)} in and ${formatUsd(s.debits)} out.`, same ? {} : fix);

  // 3. The statements on either side
  const others = books.statements.filter((o) => o.account === s.account && o.to !== s.to).sort((a, b) => a.to.localeCompare(b.to));
  const before = others.findLast((o) => o.to < s.from);
  const after = others.find((o) => o.from > s.to);
  if (before) add('before', before.ending === s.opening ? 'ok' : 'problem', before.ending === s.opening
    ? `It starts with ${formatUsd(s.opening)}, where the last statement ended.`
    : `It starts with ${formatUsd(s.opening)}, but the last statement saved ended ${showDate(before.to)} with ${formatUsd(before.ending)}. A statement in between may be missing. Add that one first if you can.`);
  if (after) add('after', after.opening === s.ending ? 'ok' : 'problem', after.opening === s.ending
    ? `It ends with ${formatUsd(s.ending)}, where the next statement starts.`
    : `It ends with ${formatUsd(s.ending)}, but the next statement saved starts ${showDate(after.from)} with ${formatUsd(after.opening)}. A statement in between may be missing.`);
  if (!before && !after) add('first', 'note', `This is the first ${name} statement, so the balance starts from it.`);
  const known = books.accounts.find((a) => a.id === s.account);
  if (known?.last4 && known.last4 !== s.last4) add('account', 'problem', `This statement is for an account ending in ${s.last4}, but ${name} ends in ${known.last4}.`);

  // Wires
  const txns = draft.txns.map((t) => toTxn(draft, t));
  const matched = new Map([...matchWires(books.wires, [...books.bank_txns.filter((t) => !txns.some((m) => m.id === t.id)), ...txns])].map(([wire, t]) => [t.id, wire]));
  const lonely = draft.txns.filter((t) => t.type === 'wire' && !matched.has(t.id));
  if (lonely.length) add('wires', 'note', `${lonely.length === 1 ? 'One XE payment has' : `${lonely.length} XE payments have`} no XE confirmation yet: ${lonely.map((t) => `${formatUsd(cents(-t.amount))} on ${showDate(t.date)}`).join(', ')}. Upload ${lonely.length === 1 ? 'it' : 'them'} whenever you like; the app will match ${lonely.length === 1 ? 'it' : 'them'} up.`);
  const gifts = draft.txns.filter((t) => t.type === 'deposit' && !t.fund_id);
  if (gifts.length) add('gifts', 'note', `${formatUsd(sumCents(gifts.map((t) => t.amount)))} of deposits will be sorted into funds when Keela gifts are added.`);
  return { checks, ready: checks.every((c) => c.answered), matched };
}

const toTxn = (draft: BankDraft, t: DraftTxn): BankTxn => ({
  id: t.id, account: draft.statement.account, date: t.date, description: t.description, amount: t.amount, type: t.type,
  document_id: `doc-${draft.sha256}`, matched_to: null, category_id: t.category_id, fund_id: t.fund_id, note: t.note.trim(),
});

export function changesForBank(draft: BankDraft, books: Books & { documents: SourceDocument[]; check_notes: CheckNote[] }, info: SaveInfo): Changes {
  const { checks, ready } = reviewBank(draft, books);
  if (!ready) throw new Error('This statement still has questions to answer');
  const s = draft.statement;
  const id = `${s.account}:${s.to}`;
  const document_id = `doc-${draft.sha256}`;
  const old = books.statements.find((o) => o.id === id);
  const txns = draft.txns.map((t) => toTxn(draft, t));
  const notes = notesFor(id, checks, draft.answers, info.now);
  const account: Account = {
    ...(books.accounts.find((a) => a.id === s.account) ?? { id: s.account, name: ACCOUNT_NAMES[s.account], opening_date: s.from, opening_balance: s.opening }), last4: s.last4,
  };
  const statement: Statement = { id, account: s.account, from: s.from, to: s.to, opening: s.opening, ending: s.ending, document_id };
  const rules = draft.txns.filter((t) => t.remember && t.type === 'payment' && t.category_id !== CASH_TO_KENYA).map((t): Rule => {
    const pattern = simplify(t.description);
    return { id: `rule:bank:${pattern}`, pattern, category_id: t.category_id, fund_id: t.fund_id, source: 'bank' };
  });
  return {
    save: {
      accounts: [account], statements: [statement], bank_txns: txns, check_notes: notes,
      rules: [...new Map(rules.map((r) => [r.id, r])).values()],
      documents: [{ id: document_id, type: s.account === 'cia' ? 'cia_statement' : 'checking_statement', period: monthOf(s.to), drive_file_id: info.drive_file_id, sha256: draft.sha256, status: 'confirmed' }],
      audit: [{ id: `${info.now}:${id}`, timestamp: info.now, user: info.user, action: old ? 'replace' : 'add', record: id, before: old?.document_id ?? null, after: document_id }],
    },
    remove: {
      bank_txns: old ? books.bank_txns.filter((t) => t.document_id === old.document_id && !txns.some((n) => n.id === t.id)).map((t) => t.id) : [],
      documents: old && old.document_id !== document_id ? [old.document_id] : [],
      check_notes: books.check_notes.filter((n) => n.report_id === id && !notes.some((m) => m.id === n.id)).map((n) => n.id),
    },
  };
}
