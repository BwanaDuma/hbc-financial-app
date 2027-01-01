import { useState } from 'preact/hooks';
import { ACCOUNT_NAMES, reviewBank, type BankDraft, type DraftTxn } from '../import/bankReview';
import { CASH_TO_KENYA, US_GROUP } from '../model/categories';
import { showDate } from '../model/dates';
import { formatUsd } from '../model/money';
import type { AppData } from './data';
import { CategorySelect, CheckList, Document, SaveBar, Status } from './ReviewParts';

interface Props { draft: BankDraft; data: AppData; onChange: (draft: BankDraft) => void; onSave: () => Promise<void>; onCancel: () => void }

export function BankReview({ draft, data, onChange, onSave, onCancel }: Props) {
  const [row, setRow] = useState<number | null>(null);
  const { statement } = draft;
  const { checks, matched } = reviewBank(draft, data);
  const categories = data.categories.filter((c) => c.group === US_GROUP);
  const replacing = data.statements.some((s) => s.id === `${statement.account}:${statement.to}`);
  const change = (id: string, part: Partial<DraftTxn>) => onChange({ ...draft, txns: draft.txns.map((t) => (t.id === id ? { ...t, ...part } : t)) });
  const sorted = draft.txns.filter((t) => t.type === 'payment' || t.type === 'check');
  const rest = draft.txns.filter((t) => t.type !== 'payment' && t.type !== 'check');
  const look = (t: DraftTxn) => ({ onFocusIn: () => setRow(t.row), onMouseEnter: () => setRow(t.row) });

  return (
    <div class="review">
      <div>
        <section class="card">
          <h2>{ACCOUNT_NAMES[statement.account]}, ending in {statement.last4}</h2>
          <p class="muted">{showDate(statement.from)} to {showDate(statement.to)}</p>
          {replacing && <p class="notice">This statement is already saved. Saving it again only updates your changes.</p>}
          <ul class="rows">
            <li><span>Started with</span><span class="num">{formatUsd(statement.opening)}</span></li>
            <li><span>Came in</span><span class="num">{formatUsd(statement.credits)}</span></li>
            <li><span>Went out</span><span class="num">{formatUsd(statement.debits)}</span></li>
            <li><strong>Ended with</strong><strong class="num">{formatUsd(statement.ending)}</strong></li>
          </ul>
          <Status checks={checks} />
        </section>
        <CheckList checks={checks} answers={draft.answers} categories={categories} onAnswer={(answers) => onChange({ ...draft, answers })} />

        {sorted.length > 0 && (
          <section class="card">
            <h2>What were these for?</h2>
            <ul class="rows payments">
              {sorted.map((t) => {
                const cash = t.category_id === CASH_TO_KENYA;
                return (
                  <li key={t.id} {...look(t)}>
                    <p><strong>{t.description}</strong><strong class="num">{formatUsd(t.amount)}</strong></p>
                    <span class="muted">{showDate(t.date)}</span>
                    <div class="pair">
                      <CategorySelect label={`Category for ${t.description}`} value={t.category_id} categories={categories}
                        onChange={(category_id) => change(t.id, {
                          // Cash for Kenya can come from any fund, so that is always asked.
                          category_id, fund_id: t.fund_id ?? (category_id === CASH_TO_KENYA ? null : category_id === 'travel' ? 'travel' : 'general'),
                        })} />
                      <select aria-label={`Fund that paid for ${t.description}`} class={t.fund_id ? '' : 'empty'} value={t.fund_id ?? ''}
                        onChange={(e) => change(t.id, { fund_id: e.currentTarget.value })}>
                        <option value="" disabled>Choose a fund</option>
                        {data.funds.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
                      </select>
                    </div>
                    <label class="field">{cash ? 'What was the cash for?' : t.type === 'check' ? 'Who was it to, and what for?' : 'Note, if you like'}
                      <input type="text" value={t.note} onInput={(e) => change(t.id, { note: e.currentTarget.value })} />
                    </label>
                    {t.type === 'payment' && !cash && (
                      <label class="choice"><input type="checkbox" checked={t.remember} onChange={(e) => change(t.id, { remember: e.currentTarget.checked })} />
                        Use the same category and fund next time</label>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        )}
        {rest.length > 0 && (
          <section class="card">
            <h2>Deposits and wires</h2>
            <ul class="rows">
              {rest.map((t) => (
                <li key={t.id} {...look(t)}>
                  <span>{t.type === 'wire' ? 'Wire through XE' : t.description}
                    <span class="muted">{showDate(t.date)}{t.type === 'wire' && (matched.has(t.id) ? ' · Matched to its XE confirmation' : ' · No XE confirmation yet')}
                      {t.type === 'interest' && ' · Goes to General Savings'}</span></span>
                  <span class="num">{formatUsd(t.amount)}</span>
                </li>
              ))}
            </ul>
          </section>
        )}
        <SaveBar checks={checks} label="Save statement" onSave={onSave} onCancel={onCancel} />
      </div>
      <Document rows={statement.rows} row={row} title="The statement’s text" />
    </div>
  );
}
