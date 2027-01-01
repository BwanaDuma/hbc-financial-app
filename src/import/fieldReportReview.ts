// The checks a field report must pass, and what gets saved once it does.
import { categorize, POT_IDS, POTS, simplify } from '../model/categories';
import { addMonths } from '../model/dates';
import { kes, sumKes, type Kes } from '../model/money';
import { carriedForward, type SavedReports } from '../model/pots';
import type { CheckNote, FieldLine, FieldPot, Pot, Rule, Wire } from '../model/tables';
import type { Changes } from '../store/store';
import { readFieldReport, type PrintedTotal, type ReadLine } from './fieldReportText';

export interface DraftLine extends ReadLine {
  source: FieldLine['source'];
  /** Remember this category for the same wording next time. */
  remember: boolean;
}
export interface DraftPot {
  opening: Kes; received: Kes;
  /** Printed at the top of the report. Null if it wasn't listed there. */
  withdrawn: Kes | null;
  /** From the section's own summary. Null if it has none. */
  income: Kes | null;
  listed: boolean;
  closing: Kes[];
}
export type Choice = 'held' | 'spent' | 'correction';
export interface Answer { choice?: Choice; note: string; category_id?: string }

export interface Draft {
  sha256: string; file_name: string; rows: string[];
  month: string; other_months: string[];
  lines: DraftLine[]; totals: PrintedTotal[];
  pots: Record<Pot, DraftPot>;
  repeated_opening: { group: number; kes: Kes } | null;
  unread: string[];
  answers: Record<string, Answer>;
}

export function makeDraft(text: string, file: { name: string; sha256: string }, rules: Rule[]): Draft {
  const read = readFieldReport(text);
  const pots = Object.fromEntries(
    POT_IDS.map((pot): [Pot, DraftPot] => {
      const f = read.pots[pot];
      const opening = f?.opening ?? kes(0);
      const withdrawn = f?.withdrawn ?? null;
      const income = f?.income ?? null;
      let received = income ?? withdrawn ?? kes(0);
      // Cash taken out of money that had already arrived is not new money.
      if (opening > 0 && (income === null ? received <= opening : income === opening && (withdrawn ?? 0) <= opening)) received = kes(0);
      return [pot, { opening, received, withdrawn, income, listed: f?.opening != null, closing: f?.closing ?? [] }];
    }),
  ) as Record<Pot, DraftPot>;
  return {
    sha256: file.sha256, file_name: file.name, rows: read.rows, month: read.month ?? '', other_months: read.other_months,
    lines: read.lines.map((line) => ({
      ...line, category_id: line.category_id ?? categorize(line.description, line.pot, rules), source: 'report', remember: false,
    })),
    totals: read.totals, pots, repeated_opening: read.repeated_opening, unread: read.unread, answers: {},
  };
}

export interface Check {
  id: string;
  /** problem: must be fixed or answered before saving. note: worth knowing. ok: ties out. */
  status: 'ok' | 'note' | 'problem';
  message: string;
  /** Explaining it in words is enough to accept it. False means it has to be fixed. */
  can_explain: boolean;
  /** The opening balance differs from ours: what happened to the difference (ours - the report's)? */
  question?: { pot: Pot; difference: Kes };
  answered: boolean;
}
export interface PotResult { pot: Pot; start: Kes; received: Kes; spent: Kes; end: Kes }
export interface Review { checks: Check[]; pots: PotResult[]; ready: boolean }

const n = (value: number) => value.toLocaleString('en-US');

/** A difference the treasurer says was spent, as an extra line of spending. */
function notItemized(draft: Draft, check: Check): { pot: Pot; kes: Kes; category_id: string; note: string } | null {
  const answer = draft.answers[check.id];
  if (!check.question || !check.answered || answer?.choice !== 'spent') return null;
  const { pot, difference } = check.question;
  return { pot, kes: difference, category_id: (answer.category_id || POTS[pot].category)!, note: answer.note.trim() };
}
const correctionFor = (draft: Draft, check: Check): Kes =>
  check.question && check.answered && draft.answers[check.id]?.choice === 'correction' ? kes(-check.question.difference) : kes(0);

export function reviewDraft(draft: Draft, saved: SavedReports, wires: Wire[]): Review {
  const checks: Check[] = [];
  const add = (id: string, status: Check['status'], message: string, extra: Partial<Check> = {}) => {
    const can_explain = extra.can_explain ?? true;
    const answer = draft.answers[id];
    const answered = status !== 'problem' || (!extra.question && can_explain && !!answer?.note.trim());
    checks.push({ id, status, message, can_explain, answered, ...extra });
    return checks.at(-1)!;
  };
  const fix = { can_explain: false };
  const has = (pot: Pot) => draft.lines.some((l) => l.pot === pot) || draft.pots[pot].opening !== 0 || draft.pots[pot].received !== 0;

  // The report itself
  if (!/^20\d\d-(0[1-9]|1[0-2])$/.test(draft.month)) add('month', 'problem', 'Which month is this report for? It isn’t clear from the title.', fix);
  else if (draft.other_months.length) add('month', 'note', `A heading inside mentions a different month. The title’s month is used: check that it’s right.`);
  if (!draft.lines.length) add('lines', 'problem', 'No spending was found. Check that the whole report was pasted or uploaded.', fix);
  const named = (lines: DraftLine[]) => lines.map((l) => `“${l.description || 'New line'}”`).join(', ');
  const noCategory = draft.lines.filter((l) => !l.category_id);
  if (noCategory.length) add('category', 'problem', `Choose a category below for ${named(noCategory)}.`, fix);
  const noPot = draft.lines.filter((l) => !l.pot);
  if (noPot.length) add('pot', 'problem', `Which money paid for ${named(noPot)}? Choose “Paid from” below, under More.`, fix);
  if (draft.lines.some((l) => !l.description.trim())) add('description', 'problem', 'A line you added doesn’t say what it was for.', fix);
  if (draft.unread.length) add('unread', 'problem', `The app couldn’t place ${draft.unread.length === 1 ? 'this line' : 'these lines'}: “${draft.unread.join('”, “')}”. Add any spending it missed, then say what you did.`);

  // 1 and 2. Printed totals
  draft.totals.forEach((total, i) => {
    const repeated = draft.repeated_opening && total.groups.includes(draft.repeated_opening.group) ? draft.repeated_opening.kes : 0;
    const sum = sumKes(draft.lines.filter((l) => total.groups.includes(l.group)).map((l) => l.kes)) + repeated;
    const extra = repeated ? ` That includes ${n(repeated)} overspent last month, which isn’t new spending.` : '';
    add(`total-${i}`, sum === total.printed ? 'ok' : 'problem',
      sum === total.printed
        ? `${total.label}: the list adds up to ${n(sum)}, and the report says ${n(total.printed)}.${extra}`
        : `${total.label}: the list adds up to ${n(sum)}, but the report says ${n(total.printed)}. The difference is ${n(Math.abs(sum - total.printed))}.${extra}`);
  });

  // 3. Each pot, within the report
  for (const pot of POT_IDS) {
    const p = draft.pots[pot];
    const { name } = POTS[pot];
    if (p.income !== null && p.withdrawn !== null && p.income !== p.withdrawn) {
      add(`received-${pot}`, 'note', `${name}: the list at the top says ${n(p.withdrawn)} was withdrawn, but the section’s summary says ${n(p.income)} came in. The app uses ${n(p.received)}.`);
    } else if (p.withdrawn && p.received === 0) {
      add(`received-${pot}`, 'note', `${name}: the ${n(p.withdrawn)} withdrawn came out of the ${n(p.opening)} already there, so it isn’t counted as new money.`);
    }
    const spent = sumKes(draft.lines.filter((l) => l.pot === pot).map((l) => l.kes));
    const end = p.opening + p.received - spent;
    const printed = [...new Set(p.closing)];
    if (!printed.length) continue;
    if (!printed.includes(kes(end))) {
      add(`closing-${pot}`, 'problem', `${name}: ${n(p.opening)} at the start, plus ${n(p.received)} received, less ${n(spent)} spent leaves ${n(end)}. The report says ${printed.map(n).join(' and ')}.`);
    } else if (printed.length > 1) {
      add(`closing-${pot}`, 'note', `${name}: the report gives two different balances, ${printed.map(n).join(' and ')}. The correct one is ${n(end)}.`);
    } else add(`closing-${pot}`, 'ok', `${name}: what’s left works out to ${n(end)}, and the report agrees.`);
  }

  // 4. Against last month
  const carried = draft.month ? carriedForward(saved, draft.month) : null;
  if (carried) {
    if (carried.from !== addMonths(draft.month, -1)) {
      add('gap', 'problem', `The last report saved before this one is for ${carried.from}. If a month is missing, add it first, or say why it’s missing.`);
    }
    for (const pot of POT_IDS) {
      const ours = carried.pots.get(pot) ?? kes(0);
      const { opening, listed } = draft.pots[pot];
      const difference = kes(ours - opening);
      const { name } = POTS[pot];
      if (!difference) {
        if (ours || listed) add(`opening-${pot}`, 'ok', `${name}: starts with ${n(ours)}, the same as last month’s end.`);
        continue;
      }
      const check = add(`opening-${pot}`, 'problem',
        listed
          ? `${name}: last month ended with ${n(ours)}, but this report starts with ${n(opening)}. What happened to the difference of ${n(Math.abs(difference))}?`
          : ours > 0
            ? `${name}: last month ended with ${n(ours)}, but this report doesn’t mention it. What happened to it?`
            : `${name}: last month was overspent by ${n(-ours)}, but this report doesn’t mention it. What happened?`,
        { question: { pot, difference } });
      const answer = draft.answers[check.id];
      check.answered =
        answer?.choice === 'held' ||
        (answer?.choice === 'correction' && !!answer.note.trim()) ||
        (answer?.choice === 'spent' && difference > 0 && !!answer.note.trim() && !!(answer.category_id || POTS[pot].category));
    }
  } else if (draft.month && draft.lines.length) {
    add('first', 'note', 'No earlier report is saved, so the starting balances come from this report.');
  }

  // 5. Against the wires
  const received = sumKes(POT_IDS.map((pot) => draft.pots[pot].received));
  const mine = wires.filter((w) => w.method === 'xe' && w.for_month === draft.month);
  if (!mine.length) {
    if (draft.lines.length) add('wires', 'note', `${n(received)} came in. No wire is saved for this month yet, so that hasn’t been checked.`);
  } else {
    const wired = sumKes(mine.map((w) => w.kes_received ?? kes(0)));
    add('wires', wired === received ? 'ok' : 'problem',
      wired === received
        ? `The report says ${n(received)} came in, and that matches the wires after the bank’s fee.`
        : `The report says ${n(received)} came in, but the wires delivered ${n(wired)}. The difference is ${n(Math.abs(wired - received))}.`);
  }

  const extras = checks.map((c) => notItemized(draft, c)).filter((x) => x !== null);
  const pots = POT_IDS.map((pot): PotResult => {
    const correction = sumKes(checks.filter((c) => c.question?.pot === pot).map((c) => correctionFor(draft, c)));
    const start = kes((carried ? (carried.pots.get(pot) ?? 0) : draft.pots[pot].opening) + correction);
    const spent = sumKes([...draft.lines, ...extras].filter((l) => l.pot === pot).map((l) => l.kes));
    return { pot, start, received: draft.pots[pot].received, spent, end: kes(start + draft.pots[pot].received - spent) };
  }).filter((r) => has(r.pot) || r.start || r.spent);

  return { checks, pots, ready: checks.every((c) => c.answered) };
}

/** Everything to save, replacing whatever was saved for the same month. */
export function changesFor(draft: Draft, review: Review, saved: SavedReports & { notes: CheckNote[] }, save: { now: string; user: string; drive_file_id: string | null }): Changes {
  if (!review.ready) throw new Error('This report still has questions to answer');
  const report_id = `field-${draft.month}`;
  const document_id = `doc-${draft.sha256}`;
  const { now, user, drive_file_id } = save;
  const day = now.slice(0, 10);
  const before = saved.reports.find((r) => r.id === report_id);

  const line = (id: string, l: Pick<DraftLine, 'date' | 'description' | 'kes' | 'source'> & { pot: Pot; category_id: string }): FieldLine => ({
    id: `${report_id}:${id}`, report_id, date: l.date, description: l.description, kes: l.kes, category_id: l.category_id,
    pot: l.pot, fund_id: POTS[l.pot].fund_id, source: l.source, usd: null, rate_used: null,
  });
  const lines = [
    ...draft.lines.map((l) => line(l.id, { ...l, pot: l.pot!, category_id: l.category_id! })),
    ...review.checks.flatMap((c) => {
      const extra = notItemized(draft, c);
      return extra ? [line(c.id, { ...extra, date: null, source: 'not_itemized', description: `Not itemized in field report: ${extra.note}` })] : [];
    }),
  ];
  const pots = POT_IDS.flatMap((pot): FieldPot[] => {
    const { opening, received } = draft.pots[pot];
    const check = review.checks.find((c) => c.question?.pot === pot);
    const correction = check ? correctionFor(draft, check) : kes(0);
    if (!opening && !received && !correction) return [];
    const note = correction ? `Corrected ${day}: ${draft.answers[check!.id]!.note.trim()}` : '';
    return [{ id: `${report_id}:${pot}`, report_id, pot, opening, received, correction, note }];
  });
  const choices: Record<Choice, string> = { held: 'Still held', spent: 'Spent, not reported', correction: 'Mistake in an earlier report' };
  const notes = review.checks.filter((c) => c.status === 'problem').map((c): CheckNote => {
    const answer = draft.answers[c.id]!;
    return {
      id: `${report_id}:${c.id}`, report_id, check: c.id, message: c.message, date: day,
      explanation: [answer.choice && c.question ? choices[answer.choice] : '', answer.note.trim()].filter(Boolean).join(': '),
    };
  });
  const rules = draft.lines.filter((l) => l.remember && l.category_id && simplify(l.description)).map((l): Rule => {
    const pattern = simplify(l.description);
    return { id: `rule:${pattern}`, pattern, category_id: l.category_id, fund_id: null, source: 'treasurer' };
  });

  const gone = (old: { id: string; report_id: string }[], kept: { id: string }[]) =>
    old.filter((o) => o.report_id === report_id && !kept.some((k) => k.id === o.id)).map((o) => o.id);
  return {
    save: {
      documents: [{ id: document_id, type: 'field_report', period: draft.month, drive_file_id, sha256: draft.sha256, status: 'confirmed' }],
      field_reports: [{ id: report_id, month: draft.month, document_id, status: 'confirmed' }],
      field_lines: lines, field_pots: pots, check_notes: notes, rules,
      audit: [{ id: `${now}:${report_id}`, timestamp: now, user, action: before ? 'replace' : 'add', record: report_id, before: before?.document_id ?? null, after: document_id }],
    },
    remove: {
      field_lines: gone(saved.lines, lines), field_pots: gone(saved.pots, pots), check_notes: gone(saved.notes, notes),
      documents: before && before.document_id !== document_id ? [before.document_id] : [],
    },
  };
}
