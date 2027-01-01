import { describe, expect, it } from 'vitest';
import { demoStore } from '../src/demo/data';
import { balance } from '../src/model/balances';
import { cents, formatKes, formatUsd, kes } from '../src/model/money';
import { MemoryStore } from '../src/store/memory';

describe('money', () => {
  it('formats cents and shillings', () => {
    expect(formatUsd(cents(123456))).toBe('$1,234.56');
    expect(formatUsd(cents(-5))).toBe('-$0.05');
    expect(formatUsd(cents(0))).toBe('$0.00');
    expect(formatKes(kes(-12345))).toBe('KES -12,345');
  });
  it('refuses fractions', () => {
    expect(() => cents(1.5)).toThrow();
    expect(() => kes(NaN)).toThrow();
  });
});

describe('MemoryStore', () => {
  const rule = { id: 'a', pattern: 'paint', category_id: 'repairs', fund_id: null, source: 'test' };
  it('changes nothing when the same rows are saved twice', async () => {
    const store = new MemoryStore();
    await store.commit({ save: { rules: [rule] } });
    await store.commit({ save: { rules: [rule] } });
    expect(await store.list('rules')).toEqual([rule]);
  });
  it('hands out copies', async () => {
    const store = new MemoryStore();
    await store.commit({ save: { rules: [rule] } });
    (await store.list('rules'))[0]!.pattern = 'changed';
    expect((await store.list('rules'))[0]!.pattern).toBe('paint');
  });
});

describe('demo data', () => {
  it('opens at each account’s stated balance, and every entry has a known fund and account', async () => {
    const store = await demoStore();
    const entries = await store.list('fund_entries');
    const accounts = await store.list('accounts');
    const fundIds = new Set((await store.list('funds')).map((f) => f.id));
    for (const account of accounts) {
      const opening = entries.filter((e) => e.date === account.opening_date);
      expect(balance(opening, { account: account.id })).toBe(account.opening_balance);
    }
    for (const entry of entries) {
      expect(fundIds).toContain(entry.fund_id);
      expect(accounts.map((a) => a.id)).toContain(entry.account_id);
    }
  });
  it('transfers between funds do not change the total', async () => {
    const entries = await (await demoStore()).list('fund_entries');
    expect(balance(entries.filter((e) => e.kind === 'transfer'))).toBe(0);
  });
});
