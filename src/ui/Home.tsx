import { balance } from '../model/balances';
import { addMonths, showDate } from '../model/dates';
import { cents, formatUsd } from '../model/money';
import type { DocumentStatus, DocumentType } from '../model/tables';
import { bankBalance, kenyaCosts } from '../model/derive';
import { bankTotals, toMatch, type AppData } from './data';
import { monthName } from './text';

const CHECKLIST: [DocumentType, string][] = [
  ['field_report', 'Field report from Kenya'],
  ['xe', 'XE confirmation'],
  ['checking_statement', 'Checking statement'],
  ['cia_statement', 'Community Impact statement'],
  ['keela', 'Keela gift totals'],
];

const STATUS: Record<DocumentStatus | 'missing', string> = {
  confirmed: 'Done',
  needs_review: 'Needs your review',
  missing: 'Not uploaded',
};

export function Home({ data, month, onMonth }: { data: AppData; month: string; onMonth: (month: string) => void }) {
  const items = CHECKLIST.map(([type, label]) => {
    // Gift totals usually cover a whole quarter.
    if (type === 'keela' && data.gifts.some((g) => g.from <= month && g.to >= month)) return { type, label, status: 'confirmed' as const };
    const found = data.documents.find((d) => d.type === type && d.period === month);
    return { type, label, status: found?.status ?? ('missing' as const) };
  });
  const done = items.filter((item) => item.status === 'confirmed').length;
  const { total, started, unsorted } = bankTotals(data);
  const entries = data.fund_entries;
  const kenya = kenyaCosts(data);
  const matching = toMatch(data);
  const carried = data.wires.filter((w) => w.method === 'hand_carried').sort((a, b) => b.date.localeCompare(a.date));

  return (
    <>
      <section class="card">
        <div class="months">
          <button aria-label="Month before" onClick={() => onMonth(addMonths(month, -1))}>‹</button>
          <h2>{monthName(month)}</h2>
          <button aria-label="Month after" onClick={() => onMonth(addMonths(month, 1))}>›</button>
        </div>
        <p class="muted">{done} of {items.length} documents done</p>
        <ul class="rows">
          {items.map((item) => (
            <li key={item.type}>
              <span>{item.label}</span>
              {item.status === 'missing'
                ? <a href="#/upload">Upload</a>
                : <span class={`status ${item.status}`}>{STATUS[item.status]}</span>}
            </li>
          ))}
        </ul>
      </section>
      {matching.length > 0 && (
        <section class="card">
          <h2>Wires still to match</h2>
          <ul class="checks">{matching.map((text) => <li key={text}><p>{text}</p></li>)}</ul>
        </section>
      )}
      <section class="card">
        <h2>What we have</h2>
        {!data.statements.length && <p class="muted">Balances appear here once you add bank statements.</p>}
        {data.statements.length > 0 && <>
          <p class="big">{formatUsd(total)}</p>
          <ul class="rows">
            {data.accounts.map((account) => {
              const last = data.statements.filter((s) => s.account === account.id).map((s) => s.to).sort().at(-1);
              return (
                <li key={account.id}>
                  <span>{account.name}{last && <span class="muted">As of {showDate(last)}</span>}</span>
                  <span class="num">{formatUsd(bankBalance(data, account.id) ?? cents(0))}</span>
                </li>
              );
            })}
          </ul>
        </>}
      </section>
      {!started && data.statements.length > 0 && (
        <section class="card">
          <h2>What it’s for</h2>
          <p>To see what each fund holds, <a href="#/settings">enter the starting balances</a>.</p>
        </section>
      )}
      {started && (
        <section class="card">
          <h2>What it’s for</h2>
          <ul class="rows">
            <li><span>Set aside for a purpose</span><span class="num">{formatUsd(balance(entries.filter((e) => e.fund_id !== 'general')))}</span></li>
            <li><span>Regular monthly costs</span><span class="num">{formatUsd(balance(entries, { fund: 'general' }))}</span></li>
            {unsorted !== 0 && <li><span>Not sorted yet</span><span class="num">{formatUsd(unsorted)}</span></li>}
          </ul>
          <p><a href="#/funds">See every fund</a></p>
        </section>
      )}
      {kenya && (
        <section class="card">
          <h2>Money in Kenya</h2>
          <p class="muted">Since the start of {monthName(kenya.from)}</p>
          <div class="scroll">
            <table>
              <thead><tr><th scope="col"><span class="hidden">What</span></th><th scope="col">Shillings</th><th scope="col">Dollars</th></tr></thead>
              <tbody>
                {([['Held at the start', 'start', 1], ['Wired', 'wired', 1], ['Receiving bank’s fees', 'fees', -1], ['Spent', 'spent', -1], ['Held now', 'end', 1]] as const).map(([label, key, sign]) => (
                  <tr key={key}>
                    <th scope="row">{label}</th>
                    <td>{(sign * kenya.bridge.kes[key]).toLocaleString('en-US')}</td>
                    <td>{formatUsd(cents(sign * kenya.bridge.usd[key]))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
      {carried.length > 0 && (
        <section class="card">
          <h2>Cash carried to Kenya</h2>
          <ul class="rows">
            {carried.map((w) => (
              <li key={w.id}>
                <span>{data.bank_txns.find((t) => w.id === `cash:${t.id}`)?.note}<span class="muted">{showDate(w.date)}</span></span>
                <span class="num">{formatUsd(w.usd_paid)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
