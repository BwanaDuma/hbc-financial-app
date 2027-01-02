import { useState } from 'preact/hooks';
import { addMonths, monthOf } from '../model/dates';
import { startedOn } from '../model/derive';
import { cents, formatUsd } from '../model/money';
import { monthsRemaining, reserved, totalReserved } from '../model/pledges';
import type { Pledge } from '../model/tables';
import { explain } from '../problem';
import type { Commit } from './App';
import type { AppData } from './data';
import { Dollars } from './ReviewParts';
import { monthName } from './text';

const blank = (): Pledge => ({ id: '', contact_id: '', amount_paid: cents(0), date_paid: '', covers_from: '', months: 12 });

export function Pledges({ data, commit, user }: { data: AppData; commit: Commit; user: string }) {
  const [editing, setEditing] = useState<Pledge | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState('');
  // Shown as of the latest checking statement, like the funds.
  const month = data.statements.filter((s) => s.account === 'checking').map((s) => monthOf(s.to)).sort().at(-1) ?? monthOf(new Date().toISOString());
  const pledges = [...data.pledges].sort((a, b) => a.contact_id.localeCompare(b.contact_id));

  const save = async (next: Pledge | null, old: Pledge | undefined) => {
    setBusy(true);
    setFailed('');
    const now = new Date().toISOString();
    const pledge = next && { ...next, contact_id: next.contact_id.trim(), id: next.id || `pledge:${now}` };
    try {
      await commit({
        save: {
          ...(pledge ? { pledges: [pledge] } : {}),
          audit: [{ id: `${now}:pledge`, timestamp: now, user, action: !pledge ? 'remove' : old ? 'replace' : 'add', record: (pledge ?? old!).id, before: old ? JSON.stringify(old) : null, after: pledge ? JSON.stringify(pledge) : null }],
        },
        ...(pledge ? {} : { remove: { pledges: [old!.id] } }),
      });
      setEditing(null);
    } catch (error) {
      setFailed(explain(error, 'It wasn’t saved. Try again.'));
    }
    setBusy(false);
  };
  const change = (part: Partial<Pledge>) => setEditing((p) => p && { ...p, ...part });
  const ok = editing && editing.contact_id.trim() && editing.amount_paid > 0 && /^20\d\d-\d\d-\d\d$/.test(editing.date_paid)
    && /^20\d\d-\d\d$/.test(editing.covers_from) && Number.isInteger(editing.months) && editing.months >= 1 && editing.months <= 60;

  return (
    <>
      <p>Sponsors who pay ahead. Each month’s part moves to General Operating at the end of that month, and the rest stays set aside.</p>
      {!startedOn(data.fund_entries) && data.statements.length > 0 && (
        <p class="notice">These don’t move any money between funds until you <a href="#/settings">enter the starting balances</a>.</p>
      )}
      {failed && <p class="notice" role="alert">{failed}</p>}
      <section class="card">
        <h2>Still set aside at the end of {monthName(month)}</h2>
        <p class="big">{formatUsd(totalReserved(pledges, month))}</p>
        <ul class="rows">
          {pledges.map((p) => {
            const left = reserved(p, month);
            return (
              <li key={p.id}>
                <span><strong>{p.contact_id}</strong>
                  <span class="muted">{formatUsd(p.amount_paid)} for {monthName(p.covers_from)} to {monthName(addMonths(p.covers_from, p.months - 1))}. {monthsRemaining(p, month)} of {p.months} months left.</span>
                  <button class="link" onClick={() => { setFailed(''); setEditing(p); }}>Change</button></span>
                <span class="num">{formatUsd(left)}</span>
              </li>
            );
          })}
        </ul>
        {!pledges.length && <p class="muted">No prepaid pledges yet.</p>}
      </section>
      {!editing && <button class="primary" onClick={() => { setFailed(''); setEditing(blank()); }}>Add a prepaid pledge</button>}
      {editing && (
        <section class="card">
          <h2>{editing.id ? 'Change this pledge' : 'New prepaid pledge'}</h2>
          <label class="field">Name or initials <input type="text" value={editing.contact_id} onInput={(e) => change({ contact_id: e.currentTarget.value })} /></label>
          <label class="field">Amount paid, in dollars <Dollars label="Amount paid" value={editing.amount_paid} onChange={(amount_paid) => change({ amount_paid })} /></label>
          <label class="field">Date paid <input type="date" value={editing.date_paid}
            onInput={(e) => { const date_paid = e.currentTarget.value; change({ date_paid, covers_from: editing.covers_from || date_paid.slice(0, 7) }); }} /></label>
          <label class="field">First month it covers <input type="month" value={editing.covers_from} placeholder="2030-01" onInput={(e) => change({ covers_from: e.currentTarget.value })} /></label>
          <label class="field">Number of months <input type="number" min={1} max={60} value={editing.months} onInput={(e) => change({ months: Number(e.currentTarget.value) })} /></label>
          <div class="actions">
            <button class="primary" disabled={!ok || busy} onClick={() => void save(editing, data.pledges.find((p) => p.id === editing.id))}>{busy ? 'Saving…' : 'Save pledge'}</button>
            <button disabled={busy} onClick={() => setEditing(null)}>Cancel</button>
            {editing.id && <button disabled={busy} onClick={() => confirm('Remove this pledge?') && void save(null, data.pledges.find((p) => p.id === editing.id))}>Remove</button>}
          </div>
        </section>
      )}
    </>
  );
}
