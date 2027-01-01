import { useEffect, useRef, useState } from 'preact/hooks';
import {
  reviewDraft, type Answer, type Check, type Choice, type Draft, type DraftLine, type Review as Result,
} from '../import/fieldReportReview';
import { POT_IDS, POTS } from '../model/categories';
import { kes, type Kes } from '../model/money';
import type { Category, Pot } from '../model/tables';
import { explain } from '../problem';
import type { AppData } from './App';
import { monthName } from './text';

interface Props {
  draft: Draft; data: AppData;
  onChange: (draft: Draft) => void;
  onSave: (review: Result) => Promise<void>;
  onCancel: () => void;
}

export function Review({ draft, data, onChange, onSave, onCancel }: Props) {
  const [row, setRow] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState('');
  const review = reviewDraft(draft, { reports: data.reports, pots: data.pots, lines: data.lines }, data.wires);
  const replacing = data.reports.find((r) => r.month === draft.month);
  const same = replacing?.document_id === `doc-${draft.sha256}`;

  const change = (part: Partial<Draft>) => onChange({ ...draft, ...part });
  const changeLine = (id: string, part: Partial<DraftLine>) =>
    change({ lines: draft.lines.map((l) => (l.id === id ? { ...l, ...part } : l)) });
  const changePot = (pot: Pot, part: Partial<Draft['pots'][Pot]>) =>
    change({ pots: { ...draft.pots, [pot]: { ...draft.pots[pot], ...part } } });
  const addLine = (pot: Pot) => {
    const last = draft.lines.findLast((l) => l.pot === pot && l.category_id !== 'salaries') ?? draft.lines.findLast((l) => l.pot === pot);
    const id = `added-${Math.max(0, ...draft.lines.map((l) => Number(/\d+/.exec(l.id)?.[0] ?? 0))) + 1}`;
    change({
      lines: [...draft.lines, {
        id, group: last?.group ?? -1, pot, date: null, description: '', kes: kes(0), category_id: POTS[pot].category,
        row: -1, source: 'added', remember: false,
      }],
    });
  };

  const open = review.checks.filter((c) => c.status === 'problem');
  const waiting = open.filter((c) => !c.answered).length;
  const notes = review.checks.filter((c) => c.status === 'note');
  const good = review.checks.filter((c) => c.status === 'ok');
  const shown = POT_IDS.filter((pot) => review.pots.some((p) => p.pot === pot));
  const homeless = draft.lines.filter((l) => !l.pot);

  return (
    <div class="review">
      <div>
        <section class="card">
          <h2>{draft.file_name}</h2>
          <label class="field">This report is for
            <input type="month" value={draft.month} placeholder="2030-03" onInput={(e) => change({ month: e.currentTarget.value })} />
          </label>
          {replacing && (
            <p class="notice">
              {same ? 'This same report is already saved. Saving it again only updates your changes.'
                : `A report for ${monthName(draft.month)} is already saved. Saving this one replaces it.`}
            </p>
          )}
          <p role="status"><strong>
            {waiting ? `${waiting === 1 ? 'One thing needs' : `${waiting} things need`} your attention.` : 'Everything is ready to save.'}
          </strong></p>
        </section>

        {open.length > 0 && (
          <section class="card attention">
            <h2>Needs your attention</h2>
            <ul class="checks">
              {open.map((check) => (
                <li key={check.id} class={check.answered ? 'answered' : 'problem'}>
                  <p>{check.message}</p>
                  {(check.question || check.can_explain) && (
                    <AnswerForm
                      check={check} answer={draft.answers[check.id]} categories={data.categories}
                      onChange={(answer) => change({ answers: { ...draft.answers, [check.id]: answer } })}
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

        <section class="card">
          <h2>Money in Kenya, in shillings</h2>
          <div class="scroll">
            <table>
              <thead><tr><th scope="col">For</th><th scope="col">Start</th><th scope="col">Came in</th><th scope="col">Spent</th><th scope="col">Left</th></tr></thead>
              <tbody>
                {review.pots.map((p) => (
                  <tr key={p.pot}>
                    <th scope="row">{POTS[p.pot].name}</th>
                    <td>{p.start.toLocaleString('en-US')}</td>
                    <td><Shillings label={`Came in for ${POTS[p.pot].name}`} value={p.received} onChange={(received) => changePot(p.pot, { received })} /></td>
                    <td>{p.spent.toLocaleString('en-US')}</td>
                    <td class={p.end < 0 ? 'negative' : ''}><strong>{p.end.toLocaleString('en-US')}</strong></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {homeless.length > 0 && (
          <Lines title="Which money paid for these?" lines={homeless} categories={data.categories} onLine={changeLine} onShow={setRow}
            onDelete={(id) => change({ lines: draft.lines.filter((l) => l.id !== id) })} />
        )}
        {shown.map((pot) => (
          <Lines key={pot} title={POTS[pot].name} lines={draft.lines.filter((l) => l.pot === pot)} categories={data.categories}
            onLine={changeLine} onShow={setRow} onAdd={() => addLine(pot)}
            onDelete={(id) => change({ lines: draft.lines.filter((l) => l.id !== id) })} />
        ))}

        <div class="actions savebar">
          <button
            class="primary" disabled={!review.ready || saving}
            onClick={async () => {
              setSaving(true);
              setFailed('');
              try { await onSave(review); } catch (error) { setFailed(explain(error, 'It wasn’t saved. Try again.')); setSaving(false); }
            }}
          >
            {saving ? 'Saving…' : replacing && !same ? 'Replace saved report' : 'Save report'}
          </button>
          <button disabled={saving} onClick={onCancel}>Discard</button>
          {failed ? <span role="alert">{failed}</span> : waiting > 0 && <span class="muted">Answer what’s above first.</span>}
        </div>
      </div>
      <Document rows={draft.rows} row={row} />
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

function Lines({ title, lines, categories, onLine, onDelete, onAdd, onShow }: {
  title: string; lines: DraftLine[]; categories: Category[];
  onLine: (id: string, part: Partial<DraftLine>) => void; onDelete: (id: string) => void; onAdd?: () => void; onShow: (row: number) => void;
}) {
  return (
    <section class="card">
      <h2>{title}</h2>
      {!lines.length && <p class="muted">Nothing spent.</p>}
      <ul class="rows lines">
        {lines.map((line) => (
          <li key={line.id} onFocusIn={() => line.row >= 0 && onShow(line.row)} onMouseEnter={() => line.row >= 0 && onShow(line.row)}>
            <input class="what" type="text" aria-label="What it was for" placeholder="What it was for" value={line.description}
              onInput={(e) => onLine(line.id, { description: e.currentTarget.value })} />
            <Shillings label={`Shillings for ${line.description || 'this line'}`} value={line.kes} onChange={(amount) => onLine(line.id, { kes: amount })} />
            <CategorySelect label={`Category for ${line.description || 'this line'}`} value={line.category_id} categories={categories}
              onChange={(category_id) => onLine(line.id, { category_id, remember: false })} />
            <details class="more">
              <summary>{line.date ? `${line.date} · ` : ''}More</summary>
              {line.source === 'report' && line.category_id && line.category_id !== 'salaries' && (
                <label class="choice"><input type="checkbox" checked={line.remember} onChange={(e) => onLine(line.id, { remember: e.currentTarget.checked })} />
                  Use this category next time “{line.description}” appears</label>
              )}
              <label class="field">Paid from
                <select value={line.pot ?? ''} onChange={(e) => onLine(line.id, { pot: (e.currentTarget.value || null) as Pot | null })}>
                  <option value="">Choose…</option>
                  {POT_IDS.map((pot) => <option key={pot} value={pot}>{POTS[pot].name}</option>)}
                </select>
              </label>
              <button onClick={() => onDelete(line.id)}>Remove this line</button>
            </details>
          </li>
        ))}
      </ul>
      {onAdd && <button onClick={onAdd}>Add a line</button>}
    </section>
  );
}

function CategorySelect({ value, categories, onChange, label }: {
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
function Shillings({ value, onChange, label }: { value: Kes; onChange: (value: Kes) => void; label: string }) {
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

function Document({ rows, row }: { rows: string[]; row: number | null }) {
  const box = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(() => matchMedia('(min-width: 64rem)').matches);
  useEffect(() => {
    const line = box.current?.querySelector<HTMLElement>('.here');
    // Scrolls the document only, never the page.
    if (line && box.current) box.current.scrollTop = line.offsetTop - box.current.clientHeight / 3;
  }, [row]);
  return (
    <details class="card document" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary><strong>The report as sent</strong></summary>
      <div class="paper" ref={box} tabIndex={0}>
        {rows.map((text, i) => <div key={i} class={i === row ? 'here' : ''}>{text || ' '}</div>)}
      </div>
    </details>
  );
}
