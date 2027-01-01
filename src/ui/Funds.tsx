import { balance } from '../model/balances';
import { formatUsd, type Cents } from '../model/money';
import type { AppData } from './App';

const Amount = ({ value }: { value: Cents }) => (
  <span class={value < 0 ? 'num negative' : 'num'}>{formatUsd(value)}</span>
);

export function Funds({ data: { accounts, funds, entries } }: { data: AppData }) {
  return (
    <>
      <p>Each fund is money set aside for a purpose. Together they add up to what’s in the bank. Tap a fund for its history.</p>
      {funds.map((fund) => {
        const history = entries
          .filter((entry) => entry.fund_id === fund.id)
          .sort((a, b) => b.date.localeCompare(a.date));
        const total = balance(history);
        return (
          <details class="card" key={fund.id}>
            <summary>
              <span><strong>{fund.name}</strong><span class="muted">{fund.purpose}</span></span>
              <Amount value={total} />
            </summary>
            {total < 0 && <p class="notice">This fund has spent more than it received.</p>}
            <h3>Where it is</h3>
            <ul class="rows">
              {accounts.map((account) => (
                <li key={account.id}><span>{account.name}</span><Amount value={balance(history, { account: account.id })} /></li>
              ))}
            </ul>
            <h3>History</h3>
            <ul class="rows">
              {history.map((entry) => (
                <li key={entry.id}>
                  <span>{entry.note}<span class="muted">{entry.date}</span></span>
                  <Amount value={entry.amount} />
                </li>
              ))}
            </ul>
          </details>
        );
      })}
      <p class="total"><span>All funds</span><Amount value={balance(entries)} /></p>
    </>
  );
}
