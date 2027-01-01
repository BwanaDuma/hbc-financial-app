// What every review screen has in common.
import type { Kes } from '../model/money';
import type { CheckNote, Pot } from '../model/tables';

export type Choice = 'held' | 'spent' | 'correction';
export interface Answer { choice?: Choice; note: string; category_id?: string }
export type Answers = Record<string, Answer>;
export interface SaveInfo { now: string; user: string; drive_file_id: string | null }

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

export function makeChecks(answers: Answers) {
  const checks: Check[] = [];
  const add = (id: string, status: Check['status'], message: string, extra: Partial<Check> = {}): Check => {
    const can_explain = extra.can_explain ?? true;
    const answered = status !== 'problem' || (!extra.question && can_explain && !!answers[id]?.note.trim());
    const check: Check = { id, status, message, can_explain, answered, ...extra };
    checks.push(check);
    return check;
  };
  return { checks, add };
}

const CHOICES: Record<Choice, string> = { held: 'Still held', spent: 'Spent, not reported', correction: 'Mistake in an earlier report' };

/** Keeps every explanation, for the notes in the board report. */
export const notesFor = (source: string, checks: Check[], answers: Answers, now: string): CheckNote[] =>
  checks.filter((c) => c.status === 'problem').map((c) => {
    const answer = answers[c.id]!;
    return {
      id: `${source}:${c.id}`, report_id: source, check: c.id, message: c.message, date: now.slice(0, 10),
      explanation: [answer.choice && c.question ? CHOICES[answer.choice] : '', answer.note.trim()].filter(Boolean).join(': '),
    };
  });
