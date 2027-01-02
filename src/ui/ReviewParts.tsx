// The parts every review screen shares.
import { useEffect, useRef, useState } from 'preact/hooks';
import type { Answer, Answers, Check, Choice } from '../import/checks';
import { POTS } from '../model/categories';
import { cents, kes, type Cents, type Kes } from '../model/money';
import type { Category } from '../model/tables';
import { explain } from '../problem';

const waitingFor = (checks: Check[]) => checks.filter((c) => c.status === 'problem' && !c.answered).length;

export function Status({ checks }: { checks: Check[] }) {
  const waiting = waitingFor(checks);
  return (
    <p role="status"><strong>
      {waiting ? `${waiting === 1 ? 'One thing needs' : `${waiting} things need`} your attention.` : 'Everything is ready to save.'}
    </strong></p>
  );
}

export function CheckList({ checks, answers, categories, onAnswer }: {
  checks: Check[]; answers: Answers; categories: Category[]; onAnswer: (answers: Answers) => void;
}) {
  const open = checks.filter((c) => c.status === 'problem');
  const notes = checks.filter((c) => c.status === 'note');
  const good = checks.filter((c) => c.status === 'ok');
  return (
    <>
        {open.length > 0 && (
          <section class="card attention">
            <h2>Needs your attention</h2>
            <ul class="checks">
              {open.map((check) => (
                <li key={check.id} class={check.answered ? 'answered' : 'problem'}>
                  <p>{check.message}</p>
                  {(check.question || check.can_explain) && (
                    <AnswerForm
                      check={check} answer={answers[check.id]} categories={categories}
                      onChange={(answer) => onAnswer({ ...answers, [check.id]: answer })}
                    />
                  )}
                </li>
              ))}
            </ul>
          </section>
        )}
        {notes.length > 0 && (
          <section class="card">
            <h2>Worth knowing</h2>
            <ul class="checks">{notes.map((c) => <li key={c.id}><p>{c.message}</p></li>)}</ul>
          </section>
        )}
        {good.length > 0 && (
          <details class="card">
            <summary><strong>{good.length === 1 ? 'One check passed' : `${good.length} checks passed`}</strong><span class="status confirmed">See them</span></summary>
            <ul class="checks">{good.map((c) => <li key={c.id} class="ok"><p>{c.message}</p></li>)}</ul>
          </details>
        )}
    </>
  );
}

export function SaveBar({ checks, label, aside, onSave, onCancel }: { checks: Check[]; label: string; aside?: string; onSave: () => Promise<void>; onCancel: () => void }) {
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState('');
  const waiting = waitingFor(checks);
  return (
    <div class="actions savebar">
      <button
        class="primary" disabled={!checks.every((c) => c.answered) || saving}
        onClick={async () => {
          setSaving(true);
          setFailed('');
          try { await onSave(); } catch (error) { setFailed(explain(error, 'It wasn’t saved. Try again.')); setSaving(false); }
        }}
      >
        {saving ? 'Saving…' : label}
      </button>
      <button disabled={saving} onClick={onCancel}>Discard</button>
      {aside && <strong class="num">{aside}</strong>}
      {failed ? <span role="alert">{failed}</span> : waiting > 0 && <span class="muted">Answer what’s above first.</span>}
    </div>
  );
}

const CHOICES: Record<Choice, string> = {
  held: 'It’s still held. Carry it forward.',
  spent: 'It was spent, but not reported.',
  correction: 'An earlier report was wrong.',
};

function AnswerForm({ check, answer = { note: '' }, categories, onChange }: {
  check: Check; answer: Answer | undefined; categories: Category[]; onChange: (answer: Answer) => void;
}) {
  const { question } = check;
  const choices = (Object.keys(CHOICES) as Choice[]).filter((c) => c !== 'spent' || (question && question.difference > 0));
  const label = !question ? 'Why is it still right to save?' : answer.choice === 'spent' ? 'What was it spent on, and about when?' : 'What was the mistake?';
  return (
    <>
      {question && (
        <fieldset>
          <legend class="hidden">What happened?</legend>
          {choices.map((choice) => (
            <label key={choice} class="choice">
              <input type="radio" name={check.id} checked={answer.choice === choice} onChange={() => onChange({ ...answer, choice })} />
              {choice === 'held' && question.difference < 0 ? 'The app’s balance is right. Keep it.' : CHOICES[choice]}
            </label>
          ))}
        </fieldset>
      )}
      {question && answer.choice === 'spent' && !POTS[question.pot].category && (
        <label class="field">Category
          <CategorySelect value={answer.category_id ?? null} categories={categories} onChange={(category_id) => onChange({ ...answer, category_id })} />
        </label>
      )}
      {(!question || answer.choice === 'spent' || answer.choice === 'correction') && (
        <label class="field">{label}
          <input type="text" value={answer.note} onInput={(e) => onChange({ ...answer, note: e.currentTarget.value })} />
        </label>
      )}
    </>
  );
}

export function CategorySelect({ value, categories, onChange, label }: {
  value: string | null; categories: Category[]; onChange: (id: string) => void; label?: string;
}) {
  const groups = [...new Set(categories.map((c) => c.group))];
  return (
    <select aria-label={label} class={value ? '' : 'empty'} value={value ?? ''} onChange={(e) => onChange(e.currentTarget.value)}>
      <option value="" disabled>Choose a category</option>
      {groups.map((group) => (
        <optgroup key={group} label={group}>
          {categories.filter((c) => c.group === group && (c.active || c.id === value)).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </optgroup>
      ))}
    </select>
  );
}

/** Keeps what is being typed until it is a whole number, and puts the old amount back if it never is. */
export function Shillings({ value, onChange, label }: { value: Kes; onChange: (value: Kes) => void; label: string }) {
  const [typed, setTyped] = useState<string | null>(null);
  return (
    <input
      class="amount" type="text" inputMode="numeric" aria-label={label} value={typed ?? value.toLocaleString('en-US')}
      onInput={(e) => {
        const text = e.currentTarget.value;
        setTyped(text);
        if (/^\s*-?\d[\d,]{0,12}\s*$/.test(text)) onChange(kes(Number(text.replaceAll(',', ''))));
      }}
      onBlur={() => setTyped(null)}
    />
  );
}

/** Like Shillings, but in dollars and cents. */
export function Dollars({ value, onChange, label }: { value: Cents; onChange: (value: Cents) => void; label: string }) {
  const [typed, setTyped] = useState<string | null>(null);
  return (
    <input
      class="amount dollars" type="text" inputMode="decimal" aria-label={label} value={typed ?? (value / 100).toLocaleString('en-US', { minimumFractionDigits: 2 })}
      onInput={(e) => {
        const text = e.currentTarget.value;
        setTyped(text);
        const match = /^\s*(-?)\$?(\d[\d,]{0,11})(?:\.(\d{1,2}))?\s*$/.exec(text);
        if (match) onChange(cents((match[1] ? -1 : 1) * (Number(match[2]!.replaceAll(',', '')) * 100 + Number((match[3] ?? '').padEnd(2, '0')))));
        else if (!text.trim()) onChange(cents(0));
      }}
      onBlur={() => setTyped(null)}
    />
  );
}

export function Document({ rows, row, title }: { rows: string[]; row: number | null; title: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(() => matchMedia('(min-width: 64rem)').matches);
  useEffect(() => {
    const line = box.current?.querySelector<HTMLElement>('.here');
    // Scrolls the document only, never the page.
    if (line && box.current) box.current.scrollTop = line.offsetTop - box.current.clientHeight / 3;
  }, [row]);
  return (
    <details class="card document" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary><strong>{title}</strong></summary>
      <div class="paper" ref={box} tabIndex={0}>
        {rows.map((text, i) => <div key={i} class={i === row ? 'here' : ''}>{text || ' '}</div>)}
      </div>
    </details>
  );
}
