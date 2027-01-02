import { useState } from 'preact/hooks';
import { showDate } from '../model/dates';
import { startedOn } from '../model/derive';
import { cents, formatUsd, sumCents, type Cents } from '../model/money';
import { changesForOpening, openingTargets, type Opening } from '../model/opening';
import { explain } from '../problem';
import type { Commit } from './App';
import type { AppData } from './data';
import { Dollars } from './ReviewParts';

const key = (account: string, fund: string) => `${account}:${fund}`;

export function Settings({ data, commit, user }: { data: AppData; commit: Commit; user: string }) {
  const started = startedOn(data.fund_entries);
  const [date, setDate] = useState(started ?? '');
  const [amounts, setAmounts] = useState<Record<string, Cents>>(() =>
    Object.fromEntries(data.fund_entries.filter((e) => e.source_type === 'opening').map((e) => [key(e.account_id, e.fund_id), e.amount])));
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const valid = /^20\d\d-\d\d-\d\d$/.test(date);
  const monthEnd = valid && new Date(Date.parse(date) + 86_400_000).getUTCDate() === 1;
  const targets = valid && monthEnd ? openingTargets(data, date) : null;
  const name = (id: string) => data.accounts.find((a) => a.id === id)?.name ?? id;
  const off = (account: string, total: Cents) => cents(total - sumCents(data.funds.map((f) => amounts[key(account, f.id)] ?? cents(0))));
  const ready = targets?.every((t) => off(t.account_id, t.total) === 0) ?? false;

  const save = async () => {
    setBusy(true);
    setMessage('');
    const rows = data.accounts.flatMap((a) => data.funds.map((f): Opening => ({ account_id: a.id, fund_id: f.id, amount: amounts[key(a.id, f.id)] ?? cents(0) })));
    try {
      await commit(changesForOpening(data, date, rows, { now: new Date().toISOString(), user }));
      setMessage('The starting balances are saved.');
    } catch (error) {
      setMessage(explain(error, 'It wasn’t saved. Try again.'));
    }
    setBusy(false);
  };

  return (
    <>
      <section class="card">
        <h2>Starting balances</h2>
        <p>What each fund held at the end of one month. The app counts forward from there. Save that period’s Keela totals first, so checks still waiting to be banked are included.</p>
        <label class="field">At the end of <input type="date" value={date} onInput={(e) => { setDate(e.currentTarget.value); setMessage(''); }} /></label>
        {valid && !monthEnd && <p class="notice">Choose the last day of a month.</p>}
        {monthEnd && !targets && <p class="notice">There’s no statement for that date from both banks. Add them first, or choose a later date.</p>}
        {targets?.map((t) => {
          const left = off(t.account_id, t.total);
          return (
            <div key={t.account_id}>
              <h3>{name(t.account_id)}</h3>
              <ul class="rows">
                <li><span>In the bank on {showDate(date)}</span><span class="num">{formatUsd(t.bank)}</span></li>
                {t.waiting !== 0 && <li><span>Given by then, but banked later</span><span class="num">{formatUsd(t.waiting)}</span></li>}
                {data.funds.map((f) => (
                  <li key={f.id}><span>{f.name}</span>
                    <Dollars label={`${f.name} in ${name(t.account_id)}`} value={amounts[key(t.account_id, f.id)] ?? cents(0)}
                      onChange={(amount) => { setMessage(''); setAmounts((all) => ({ ...all, [key(t.account_id, f.id)]: amount })); }} /></li>
                ))}
                <li><strong>{left === 0 ? 'Adds up' : left > 0 ? 'Still to share out' : 'Too much by'}</strong><strong class={left < 0 ? 'num negative' : 'num'}>{formatUsd(cents(Math.abs(left)))}</strong></li>
              </ul>
              {left !== 0 && (
                <button onClick={() => setAmounts((all) => ({ ...all, [key(t.account_id, 'general')]: cents((all[key(t.account_id, 'general')] ?? 0) + left) }))}>
                  Put the rest in General Operating
                </button>
              )}
            </div>
          );
        })}
        <div class="actions">
          <button class="primary" disabled={!ready || busy} onClick={() => void save()}>{busy ? 'Saving…' : 'Save starting balances'}</button>
          {message && <span role="status">{message}</span>}
        </div>
      </section>
      <p class="muted">Funds, categories and remembered answers will be editable here later.</p>
    </>
  );
}
