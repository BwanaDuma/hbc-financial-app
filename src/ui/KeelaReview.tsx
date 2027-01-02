import { giftPart, reviewKeela, type DepositRow, type DepositUse, type KeelaDraft } from '../import/keelaReview';
import { addMonths, showDate } from '../model/dates';
import { cents, formatUsd } from '../model/money';
import type { AppData } from './data';
import { CheckList, Document, Dollars, SaveBar, Status } from './ReviewParts';
import { monthName } from './text';

interface Props { draft: KeelaDraft; data: AppData; onChange: (draft: KeelaDraft) => void; onSave: () => Promise<void>; onCancel: () => void }

/** The quarters his checking statements reach into, latest first. */
function quarters(data: AppData): { name: string; from: string; to: string }[] {
  const months = data.statements.filter((s) => s.account === 'checking').flatMap((s) => [s.from.slice(0, 7), s.to.slice(0, 7)]);
  const starts = new Set(months.map((m) => `${m.slice(0, 5)}${String(Math.floor((Number(m.slice(5)) - 1) / 3) * 3 + 1).padStart(2, '0')}`));
  return [...starts].sort().reverse().slice(0, 4).map((from) => ({ name: `${monthName(from).split(' ')[0]} to ${monthName(addMonths(from, 2))}`, from, to: addMonths(from, 2) }));
}

export function KeelaReview({ draft, data, onChange, onSave, onCancel }: Props) {
  const { checks, rows, given, banked, gap } = reviewKeela(draft, data);
  const change = (part: Partial<KeelaDraft>) => onChange({ ...draft, ...part });
  return (
    <div class="review">
      <div>
        <section class="card">
          <h2>Gifts in Keela</h2>
          <fieldset>
            <legend>These totals cover</legend>
            {quarters(data).map((q) => (
              <label key={q.from} class="choice">
                <input type="radio" name="period" checked={draft.from === q.from && draft.to === q.to} onChange={() => change({ from: q.from, to: q.to, uses: {} })} />{q.name}
              </label>
            ))}
          </fieldset>
          <details class="more">
            <summary>Other months</summary>
            <label class="field">From <input type="month" value={draft.from} placeholder="2030-01" onInput={(e) => change({ from: e.currentTarget.value, uses: {} })} /></label>
            <label class="field">To <input type="month" value={draft.to} placeholder="2030-03" onInput={(e) => change({ to: e.currentTarget.value, uses: {} })} /></label>
          </details>
          {data.gifts.some((g) => g.from === draft.from && g.to === draft.to) && <p class="notice">Totals for these months are already saved. Saving again replaces them.</p>}
          <ul class="rows">
            {draft.campaigns.map((c, i) => (
              <li key={i}>
                <span>{c.campaign}<span class="muted">{c.count} {c.count === 1 ? 'gift' : 'gifts'}, {formatUsd(c.amount)}</span></span>
                <select aria-label={`Fund for ${c.campaign}`} class={c.fund_id ? '' : 'empty'} value={c.fund_id ?? ''}
                  onChange={(e) => { const fund_id = e.currentTarget.value; change({ campaigns: draft.campaigns.map((o, j) => (j === i ? { ...o, fund_id } : o)) }); }}>
                  <option value="" disabled>Choose a fund</option>
                  {data.funds.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
                </select>
              </li>
            ))}
          </ul>
          <Status checks={checks} />
        </section>
        <CheckList checks={checks} answers={draft.answers} categories={data.categories} onAnswer={(answers) => change({ answers })} />
        <div class="card tally">
          <ul class="rows">
            <li><span>Given</span><span class="num">{formatUsd(given)}</span></li>
            <li><span>Banked</span><span class="num">{formatUsd(banked)}</span></li>
            <li><strong>Difference</strong><strong class="num">{formatUsd(gap)}</strong></li>
          </ul>
        </div>
        {rows.length > 0 && (
          <section class="card">
            <h2>Which deposits were these gifts?</h2>
            <p class="muted">Include checks given in these months but banked later. If money isn’t in Keela, such as a traveler’s payment, choose its fund. One deposit can be both.</p>
            <ul class="rows">
              {rows.map((row) => <DepositLine key={row.txn.id} row={row} data={data} onUse={(use) => change({ uses: { ...draft.uses, [row.txn.id]: use } })} />)}
            </ul>
          </section>
        )}
        <SaveBar checks={checks} label="Save gifts" aside={`Difference: ${formatUsd(gap)}`} onSave={onSave} onCancel={onCancel} />
      </div>
      <Document rows={draft.rows} row={null} title="What you pasted" />
    </div>
  );
}

function DepositLine({ row, data, onUse }: { row: DepositRow; data: AppData; onUse: (use: DepositUse) => void }) {
  const { txn, use, available } = row;
  const label = `${formatUsd(txn.amount)} deposit of ${showDate(txn.date)}`;
  const funds = data.funds.map((f) => <option key={f.id} value={f.id}>{f.name}</option>);
  return (
    <li class={use.what === 'part' ? 'deposit parted' : 'deposit'}>
      <span>{formatUsd(txn.amount)}<span class="muted">{showDate(txn.date)} · {/^deposit/i.test(txn.description) ? 'Checks or cash' : txn.description}
        {available !== txn.amount && ` · ${formatUsd(cents(txn.amount - available))} of it is already counted elsewhere`}</span></span>
      <select aria-label={`What the ${label} was`} value={use.what === 'fund' ? use.fund_id! : `:${use.what}`}
        onChange={(e) => {
          const value = e.currentTarget.value;
          onUse(value === ':part' ? { what: 'part', gifts: cents(0), fund_id: null } : value.startsWith(':') ? { what: value.slice(1) as 'gifts' | 'other' } : { what: 'fund', fund_id: value });
        }}>
        <option value=":gifts">These gifts</option>
        <option value=":part">Partly these gifts</option>
        <option value=":other">Other months’ gifts</option>
        <optgroup label="Not in Keela. It’s for:">{funds}</optgroup>
      </select>
      {use.what === 'part' && (
        <div class="parts">
          <label class="field">These gifts <Dollars label={`These gifts in the ${label}`} value={giftPart(row)} onChange={(gifts) => onUse({ ...use, gifts })} /></label>
          <label class="field">The other {formatUsd(cents(available - giftPart(row)))} was
            <select value={use.fund_id ?? ''} onChange={(e) => onUse({ ...use, fund_id: e.currentTarget.value || null })}>
              <option value="">Other months’ gifts</option>
              <optgroup label="Not in Keela. It’s for:">{funds}</optgroup>
            </select>
          </label>
        </div>
      )}
    </li>
  );
}
