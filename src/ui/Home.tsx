import { balance } from '../model/balances';
import { addMonths } from '../model/dates';
import { formatUsd } from '../model/money';
import type { DocumentStatus, DocumentType } from '../model/tables';
import type { AppData } from './App';
import { monthName } from './text';

const CHECKLIST: [DocumentType, string][] = [
  ['field_report', 'Field report from Kenya'],
  ['xe', 'XE confirmation'],
  ['checking_statement', 'Checking statement'],
  ['cia_statement', 'Community Impact statement'],
  ['keela', 'Keela gifts export'],
];

const STATUS: Record<DocumentStatus | 'missing', string> = {
  confirmed: 'Done',
  needs_review: 'Needs your review',
  missing: 'Not uploaded',
};

export function Home({ data, month, onMonth }: { data: AppData; month: string; onMonth: (month: string) => void }) {
  const items = CHECKLIST.map(([type, label]) => {
    const found = data.documents.find((d) => d.type === type && d.period === month);
    return { type, label, status: found?.status ?? ('missing' as const) };
  });
  const done = items.filter((item) => item.status === 'confirmed').length;
  const total = balance(data.entries);
  const general = balance(data.entries, { fund: 'general' });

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
              {item.type === 'field_report' && item.status === 'missing'
                ? <a href="#/upload">Upload</a>
                : <span class={`status ${item.status}`}>{STATUS[item.status]}</span>}
            </li>
          ))}
        </ul>
      </section>
      {data.entries.length === 0 && (
        <section class="card">
          <h2>What we have</h2>
          <p class="muted">Balances appear here once bank statements can be added. That’s the next part to be built.</p>
        </section>
      )}
      {data.entries.length > 0 && <><section class="card">
        <h2>What we have</h2>
        <p class="big">{formatUsd(total)}</p>
        <ul class="rows">
          {data.accounts.map((account) => (
            <li key={account.id}>
              <span>{account.name}</span>
              <span class="num">{formatUsd(balance(data.entries, { account: account.id }))}</span>
            </li>
          ))}
        </ul>
      </section>
      <section class="card">
        <h2>What it’s for</h2>
        <ul class="rows">
          <li><span>Set aside for a purpose</span><span class="num">{formatUsd(balance(data.entries.filter((e) => e.fund_id !== 'general')))}</span></li>
          <li><span>Regular monthly costs</span><span class="num">{formatUsd(general)}</span></li>
        </ul>
        <p><a href="#/funds">See every fund</a></p>
      </section></>}
    </>
  );
}
