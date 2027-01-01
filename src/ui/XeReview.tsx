import { KENYA_FUNDS, reviewXe, type XeDraft } from '../import/xeReview';
import { showDate } from '../model/dates';
import { effectiveRate } from '../model/kenya';
import { formatUsd, kes } from '../model/money';
import type { AppData } from './data';
import { CheckList, Document, SaveBar, Shillings, Status } from './ReviewParts';

interface Props { draft: XeDraft; data: AppData; onChange: (draft: XeDraft) => void; onSave: () => Promise<void>; onCancel: () => void }

export function XeReview({ draft, data, onChange, onSave, onCancel }: Props) {
  const { read } = draft;
  const { checks, shares, received } = reviewXe(draft, data);
  const entered = Object.values(draft.splits).some((amount) => amount !== 0);
  const change = (part: Partial<XeDraft>) => onChange({ ...draft, ...part });
  const fundName = (id: string) => data.funds.find((f) => f.id === id)?.name ?? id;
  const n = (value: number) => value.toLocaleString('en-US');

  return (
    <div class="review">
      <div>
        <section class="card">
          <h2>Wire of {showDate(read.date)}</h2>
          <p class="muted">XE reference {read.reference}</p>
          {data.wires.some((w) => w.xe_reference === read.reference) && <p class="notice">This wire is already saved. Saving it again only updates your changes.</p>}
          <label class="field">It pays for
            <input type="month" value={draft.for_month} placeholder="2030-03" onInput={(e) => change({ for_month: e.currentTarget.value })} />
          </label>
          <ul class="rows">
            <li><span>Left the bank</span><span class="num">{formatUsd(read.total)}</span></li>
            <li><span>Sent, in shillings</span><span class="num">{n(read.kes)}</span></li>
            <li><span>Receiving bank’s fee</span><Shillings label="Receiving bank’s fee" value={draft.bank_fee} onChange={(bank_fee) => change({ bank_fee })} /></li>
            <li><strong>Arrived</strong><strong class="num">{n(received)}</strong></li>
            <li><span>Shillings per dollar</span><span class="num">{effectiveRate(read.total, read.kes).toFixed(4)}</span></li>
          </ul>
          <Status checks={checks} />
        </section>
        <CheckList checks={checks} answers={draft.answers} categories={data.categories} onAnswer={(answers) => change({ answers })} />
        <section class="card">
          <h2>What it was for, in shillings</h2>
          {!entered && shares.length > 0
            ? <>
              <p class="muted">Taken from the field report. The {n(draft.bank_fee)} fee comes out of General Operating.</p>
              <ul class="rows">{shares.map((s) => <li key={s.fund_id}><span>{fundName(s.fund_id)}</span><span class="num">{n(s.kes)}</span></li>)}</ul>
              <button onClick={() => change({ splits: Object.fromEntries(shares.map((s) => [s.fund_id, s.kes])) })}>Change this</button>
            </>
            : <>
              <p class="muted">Share out the {n(received)} that arrived. If you leave these at 0, the app uses the field report for that month once it’s saved.</p>
              <ul class="rows">
                {KENYA_FUNDS.map((id) => (
                  <li key={id}><span>{fundName(id)}</span>
                    <Shillings label={`Shillings for ${fundName(id)}`} value={draft.splits[id] ?? kes(0)} onChange={(amount) => change({ splits: { ...draft.splits, [id]: amount } })} /></li>
                ))}
              </ul>
              {entered && <button onClick={() => change({ splits: {} })}>Clear these</button>}
            </>}
        </section>
        <SaveBar checks={checks} label="Save wire" onSave={onSave} onCancel={onCancel} />
      </div>
      <Document rows={read.rows} row={null} title="The confirmation’s text" />
    </div>
  );
}
