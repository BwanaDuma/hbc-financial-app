import { balance } from '../model/balances';
import { formatUsd, type Cents } from '../model/money';
import { bankTotals, type AppData } from './data';

const Amount = ({ value }: { value: Cents }) => (
  <span class={value < 0 ? 'num negative' : 'num'}>{formatUsd(value)}</span>
);

export function Funds({ data }: { data: AppData }) {
  const { accounts, funds, fund_entries: entries } = data;
  const { started, unsorted } = bankTotals(data);
  return (
    <>
      <p>Each fund is money set aside for a purpose. Together they add up to what’s in the bank. Tap a fund for its history.</p>
      {!started && <p class="notice">Starting balances aren’t in yet, so for now these show only what has gone in and out since your first bank statement. They are not what each fund holds. <a href="#/settings">Enter the starting balances</a></p>}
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
            {started && total < 0 && <p class="notice">This fund has spent more than it received.</p>}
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
      {started && unsorted !== 0 && <p class="total"><span>In the bank, but not sorted into funds yet</span><Amount value={unsorted} /></p>}
      <p class="total"><span>{started ? 'All funds' : 'Change so far'}</span><Amount value={balance(entries)} /></p>
    </>
  );
}
