import { useState } from 'preact/hooks';
import { reviewDraft, type Draft, type DraftLine } from '../import/fieldReportReview';
import { POT_IDS, POTS, US_GROUP } from '../model/categories';
import { kes } from '../model/money';
import type { Category, Pot } from '../model/tables';
import { savedReports, type AppData } from './data';
import { CategorySelect, CheckList, Document, SaveBar, Shillings, Status } from './ReviewParts';
import { monthName } from './text';

interface Props {
  draft: Draft; data: AppData;
  onChange: (draft: Draft) => void;
  onSave: () => Promise<void>;
  onCancel: () => void;
}

export function Review({ draft, data, onChange, onSave, onCancel }: Props) {
  const [row, setRow] = useState<number | null>(null);
  const review = reviewDraft(draft, savedReports(data), data.wires);
  const categories = data.categories.filter((c) => c.group !== US_GROUP);
  const replacing = data.field_reports.find((r) => r.month === draft.month);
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
          <Status checks={review.checks} />
        </section>

        <CheckList checks={review.checks} answers={draft.answers} categories={categories} onAnswer={(answers) => change({ answers })} />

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
          <Lines title="Which money paid for these?" lines={homeless} categories={categories} onLine={changeLine} onShow={setRow}
            onDelete={(id) => change({ lines: draft.lines.filter((l) => l.id !== id) })} />
        )}
        {shown.map((pot) => (
          <Lines key={pot} title={POTS[pot].name} lines={draft.lines.filter((l) => l.pot === pot)} categories={categories}
            onLine={changeLine} onShow={setRow} onAdd={() => addLine(pot)}
            onDelete={(id) => change({ lines: draft.lines.filter((l) => l.id !== id) })} />
        ))}

        <SaveBar checks={review.checks} label={replacing && !same ? 'Replace saved report' : 'Save report'} onSave={onSave} onCancel={onCancel} />
      </div>
      <Document rows={draft.rows} row={row} title="The report as sent" />
    </div>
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
