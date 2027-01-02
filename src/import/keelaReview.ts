import { simplify } from '../model/categories';
import { addMonths, lastDay, showDate } from '../model/dates';
import { startedOn, type Books } from '../model/derive';
import { cents, formatUsd, sumCents, type Cents } from '../model/money';
import type { BankTxn, CheckNote, Gift, GiftDeposit, Rule, SourceDocument } from '../model/tables';
import type { Changes } from '../store/store';
import { makeChecks, notesFor, type Answers, type Check, type SaveInfo } from './checks';
import type { CampaignTotal, ReadKeela } from './keelaText';

export interface DraftCampaign extends CampaignTotal { fund_id: string | null }
/** gifts: all of it was these gifts. other: gifts from another period. part: `gifts` of it was, and the rest was `rest`. */
export interface DepositUse {
  what: 'gifts' | 'other' | 'part' | 'fund';
  /** How much of it was these gifts, when only part was. */
  gifts?: Cents;
  /** The fund for money that isn't in Keela. Null for gifts from another period. */
  fund_id?: string | null;
}
export interface KeelaDraft {
  kind: 'keela'; sha256: string; file_name: string; rows: string[]; unread: string[];
  from: string; to: string; campaigns: DraftCampaign[];
  /** Only the deposits he has changed. The rest follow the app's guess. */
  uses: Record<string, DepositUse>;
  answers: Answers;
}

const FUNDS: [RegExp, string][] = [
  [/sponsor/, 'general'], [/student|school|college/, 'student'], [/deficit|main mission/, 'extra'],
  [/construction|building|capital/, 'capital'], [/benevolence/, 'benevolence'], [/travel|trip/, 'travel'],
];
const fundFor = (campaign: string, rules: Rule[]): string | null => {
  const words = simplify(campaign);
  return rules.find((r) => r.source === 'keela' && r.pattern === words)?.fund_id ?? FUNDS.find(([pattern]) => pattern.test(words))?.[1] ?? null;
};

export function makeKeelaDraft(read: ReadKeela, file: { name: string; sha256: string }, rules: Rule[]): KeelaDraft {
  return {
    // The table doesn't say which dates it covers, so that is always asked.
    kind: 'keela', sha256: file.sha256, file_name: file.name, rows: read.rows, unread: read.unread, from: '', to: '', uses: {}, answers: {},
    campaigns: read.campaigns.map((c) => ({ ...c, fund_id: fundFor(c.campaign, rules) })),
  };
}

const MONTH = /^20\d\d-(0[1-9]|1[0-2])$/;
export const periodId = (draft: Pick<KeelaDraft, 'from' | 'to'>): string => `gifts:${draft.from}:${draft.to}`;
const periodOk = (draft: KeelaDraft) => MONTH.test(draft.from) && MONTH.test(draft.to) && draft.from <= draft.to;
/** Checks can wait a few weeks to be banked. */
const DAYS_AFTER = 31;
const online = (t: BankTxn) => !/^deposit\b/i.test(t.description);

/** `available` leaves out anything already sorted while reviewing another period. */
export interface DepositRow { txn: BankTxn; available: Cents; use: DepositUse }

export const giftPart = ({ use, available }: DepositRow): Cents => (use.what === 'gifts' ? available : use.what === 'part' ? use.gifts ?? cents(0) : cents(0));

/** The deposits that could belong to this period, and what each is taken to be. */
export function deposits(draft: KeelaDraft, books: Books): DepositRow[] {
  if (!periodOk(draft)) return [];
  const id = periodId(draft);
  const first = `${draft.from}-01`;
  const end = lastDay(draft.to);
  const until = new Date(Date.parse(end) + DAYS_AFTER * 86_400_000).toISOString().slice(0, 10);
  const again = books.gifts.some((g) => g.period_id === id);
  return books.bank_txns
    .filter((t) => t.type === 'deposit' && t.account === 'checking' && !t.fund_id && t.date >= first && t.date <= until)
    .sort((a, b) => a.date.localeCompare(b.date))
    .flatMap((txn): DepositRow[] => {
      const parts = books.gift_deposits.filter((d) => d.txn_id === txn.id);
      const available = cents(txn.amount - sumCents(parts.filter((d) => d.period_id !== id).map((d) => d.amount)));
      if (available <= 0) return [];
      const mine = parts.filter((d) => d.period_id === id);
      const gifts = mine.find((d) => !d.fund_id)?.amount ?? cents(0);
      const fund_id = mine.find((d) => d.fund_id)?.fund_id ?? null;
      const saved: DepositUse = gifts === available ? { what: 'gifts' } : gifts ? { what: 'part', gifts, fund_id } : fund_id ? { what: 'fund', fund_id } : { what: 'other' };
      // Online gifts take a day or three to arrive, so the first days of a month belong to the month before.
      const early = online(txn) && Number(txn.date.slice(8)) <= 3;
      const belongs = txn.date > end ? early && txn.date.startsWith(addMonths(draft.to, 1)) : !(early && txn.date.startsWith(draft.from));
      return [{ txn, available, use: draft.uses[txn.id] ?? (again ? saved : { what: belongs ? 'gifts' : 'other' }) }];
    });
}

export interface KeelaReview { checks: Check[]; ready: boolean; rows: DepositRow[]; given: Cents; banked: Cents; gap: Cents }

export function reviewKeela(draft: KeelaDraft, books: Books): KeelaReview {
  const { checks, add } = makeChecks(draft.answers);
  const fix = { can_explain: false };
  const ok = periodOk(draft);
  if (!ok) add('period', 'problem', 'Which months do these totals cover? Keela’s table doesn’t say.', fix);
  if (!draft.campaigns.length) add('campaigns', 'problem', 'No campaigns were found. Copy the whole table from Keela, with its headings.', fix);
  if (draft.unread.length) add('unread', 'problem', `The app couldn’t read: “${draft.unread.join('”, “')}”. Check that no campaign is missing below.`);
  const noFund = draft.campaigns.filter((c) => !c.fund_id);
  if (noFund.length) add('fund', 'problem', `Choose a fund below for ${noFund.map((c) => `“${c.campaign}”`).join(', ')}.`, fix);

  const id = periodId(draft);
  const overlap = ok && books.gifts.find((g) => g.period_id !== id && g.from <= draft.to && g.to >= draft.from);
  if (overlap) add('overlap', 'problem', `Totals are already saved for ${overlap.from} to ${overlap.to}, which covers some of the same months. Gifts would be counted twice.`, fix);

  const start = startedOn(books.fund_entries);
  if (ok && start && start >= `${draft.from}-01` && start < lastDay(draft.to)) {
    add('start', 'problem', `Your starting balances are for ${showDate(start)}, in the middle of these months. Paste totals for the months after it on their own.`, fix);
  }

  const rows = deposits(draft, books);
  const given = sumCents(draft.campaigns.map((c) => c.amount));
  const banked = sumCents(rows.map(giftPart));
  const gap = cents(given - banked);
  const wrong = rows.filter((r) => r.use.what === 'part' && (giftPart(r) <= 0 || giftPart(r) >= r.available));
  if (wrong.length) add('parts', 'problem', `Say how much of the ${wrong.map((r) => `${formatUsd(r.txn.amount)} deposit of ${showDate(r.txn.date)}`).join(', and the ')} was these gifts. It has to be more than zero and less than the whole deposit.`, fix);
  if (ok && draft.campaigns.length) {
    const end = lastDay(draft.to);
    const last = books.statements.filter((s) => s.account === 'checking').map((s) => s.to).sort().at(-1);
    if (!last || last < end) add('statements', 'problem', `The checking statements saved so far end ${last ? showDate(last) : 'before they begin'}. Add the ones up to ${showDate(end)} first, so the gifts can be compared with the deposits.`, fix);
    else {
      if (last < lastDay(addMonths(draft.to, 1))) add('later', 'note', 'Checks given near the end are often banked the next month. If that statement isn’t saved yet, add it first.');
      if (gap < 0) add('gap', 'problem', `${formatUsd(banked)} was banked, which is ${formatUsd(cents(-gap))} more than the gifts in Keela. Some deposits below may not be Keela gifts, or may belong to another period.`);
      else if (gap > given * 0.05) add('gap', 'problem', `${formatUsd(gap)} of these gifts hasn’t been found in the bank, which is too much to be fees. Look below for checks banked later.`);
      else add('gap', 'ok', `${formatUsd(given)} was given and ${formatUsd(banked)} was banked. The other ${formatUsd(gap)} is taken to be card and online giving fees.`);
    }
  }
  return { checks, ready: checks.every((c) => c.answered), rows, given, banked, gap };
}

export function changesForKeela(draft: KeelaDraft, books: Books & { documents: SourceDocument[]; check_notes: CheckNote[] }, info: SaveInfo): Changes {
  const { checks, ready, rows } = reviewKeela(draft, books);
  if (!ready) throw new Error('These totals still have questions to answer');
  const id = periodId(draft);
  const document_id = `doc-${draft.sha256}-${draft.to}`;
  const old = books.gifts.filter((g) => g.period_id === id);
  const gifts = draft.campaigns.map((c, i): Gift => ({
    id: `${id}:${i}`, period_id: id, from: draft.from, to: draft.to, campaign: c.campaign, fund_id: c.fund_id!, gross_amount: c.amount, count: c.count, document_id,
  }));
  const notes = notesFor(id, checks, draft.answers, info.now);
  const parts = rows.flatMap((r): GiftDeposit[] => {
    const part = (fund_id: string | null, amount: Cents): GiftDeposit[] =>
      (amount ? [{ id: `${r.txn.id}|${id}|${fund_id ?? 'gifts'}`, txn_id: r.txn.id, period_id: id, fund_id, amount }] : []);
    const gift = giftPart(r);
    return [...part(null, gift), ...(r.use.fund_id && (r.use.what === 'part' || r.use.what === 'fund') ? part(r.use.fund_id, cents(r.available - gift)) : [])];
  });
  const rules = draft.campaigns.map((c): Rule => ({ id: `rule:keela:${simplify(c.campaign)}`, pattern: simplify(c.campaign), category_id: null, fund_id: c.fund_id, source: 'keela' }));
  return {
    save: {
      gifts, rules, check_notes: notes,
      gift_deposits: parts,
      documents: [{ id: document_id, type: 'keela', period: draft.to, drive_file_id: info.drive_file_id, sha256: draft.sha256, status: 'confirmed' }],
      audit: [{ id: `${info.now}:${id}`, timestamp: info.now, user: info.user, action: old.length ? 'replace' : 'add', record: id, before: old.length ? JSON.stringify(old) : null, after: document_id }],
    },
    remove: {
      gifts: old.filter((g) => !gifts.some((n) => n.id === g.id)).map((g) => g.id),
      gift_deposits: books.gift_deposits.filter((d) => d.period_id === id && !parts.some((p) => p.id === d.id)).map((d) => d.id),
      documents: [...new Set(old.map((g) => g.document_id))].filter((d) => d !== document_id),
      check_notes: books.check_notes.filter((n) => n.report_id === id && !notes.some((m) => m.id === n.id)).map((n) => n.id),
    },
  };
}
