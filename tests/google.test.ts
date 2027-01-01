import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DEMO_MARCH } from '../src/demo/fieldReports';
import { demoStore } from '../src/demo/data';
import { googleApi } from '../src/google/api';
import type { Auth } from '../src/google/auth';
import { Drive } from '../src/google/drive';
import { TABLES } from '../src/google/schema';
import { SheetStore, StaleData } from '../src/google/sheetStore';
import { changesFor, makeDraft, reviewDraft } from '../src/import/fieldReportReview';
import { cents } from '../src/model/money';
import { STARTING } from '../src/model/starting';
import type { FundEntry, TableName } from '../src/model/tables';
import { FakeGoogle } from './fakeGoogle';

let google: FakeGoogle;
let forgotten: number;
const auth = (): Auth => ({
  token: async () => google.goodToken, forget: () => { forgotten++; }, remember: () => undefined,
});
const connect = () => {
  const api = googleApi(auth(), async () => undefined);
  return { api, drive: new Drive(api) };
};
const open = async () => {
  const { api, drive } = connect();
  return SheetStore.open(api, drive, STARTING);
};
const entry = (id: string, over: Partial<FundEntry> = {}): FundEntry => ({
  id, date: '2030-01-05', fund_id: 'general', account_id: 'checking', amount: cents(1005), kind: 'in', source_type: 'test', source_id: '', note: '', ...over,
});

beforeEach(() => {
  google = new FakeGoogle();
  forgotten = 0;
  vi.stubGlobal('fetch', google.fetch);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

describe('the data file', () => {
  it('is set up once, in the app’s folder, with its starting funds', async () => {
    const store = await open();
    expect((await store.list('funds')).map((f) => f.id)).toContain('benevolence');
    await open();
    expect(google.named('Ngoliba Finance data')).toHaveLength(1);
    expect(google.named('Ngoliba Finance data')[0]!.parents).toEqual([google.named('Ngoliba Finance')[0]!.id]);
    expect(google.sheets.size).toBe(1);
    expect([...google.sheets.values()][0]!.map((s) => s.title)).toEqual(['about_this_file', ...TABLES]);
  });

  it('upgrades a file made before bank statements were added', async () => {
    const store = await open();
    await store.commit({ save: { fund_entries: [entry('kept')], accounts: [] } });
    const sheet = [...google.sheets.values()][0]!;
    sheet.splice(sheet.findIndex((t) => t.title === 'statements'), 1);
    const txns = sheet.find((t) => t.title === 'bank_txns')!;
    txns.cells = [txns.cells[0]!.slice(0, 8)];
    txns.columnCount = 8;
    const categories = sheet.find((t) => t.title === 'categories')!;
    categories.cells = categories.cells.filter((row) => row[0] !== 'travel');

    const again = await open();
    expect((await again.list('categories')).map((c) => c.id)).toContain('travel');
    expect(await again.list('fund_entries')).toEqual([entry('kept')]);
    const txn = (await (await demoStore()).list('bank_txns'))[0]!;
    await again.commit({ save: { bank_txns: [txn] } });
    expect(await (await open()).list('bank_txns')).toEqual([txn]);
  });

  it('gives back exactly what was saved, in every table', async () => {
    const demo = await demoStore();
    const store = await open();
    const save = Object.fromEntries(await Promise.all(TABLES.map(async (t) => [t, await demo.list(t)])));
    await store.commit({ save });
    const again = await open();
    for (const table of TABLES) expect(await again.list(table as TableName), table).toEqual(expect.arrayContaining(save[table]));
  });

  it('keeps cents exact, shows dollars, and never runs text as a formula', async () => {
    const store = await open();
    const tricky = [1, -1, 1005, 2998, 110, 29, 57, 123456789].map((amount, i) => entry(`e${i}`, { amount: cents(amount), note: '=SUM(A1:A9)' }));
    await store.commit({ save: { fund_entries: tricky } });
    expect(await (await open()).list('fund_entries')).toEqual(tricky);
    expect(google.tab('fund_entries').cells[3]).toContain(10.05);
  });

  it('removes rows, grows past a thousand, and leaves nothing behind when it shrinks', async () => {
    const store = await open();
    const many = Array.from({ length: 1500 }, (_, i) => entry(`e${i}`));
    await store.commit({ save: { fund_entries: many } });
    await store.commit({ remove: { fund_entries: many.slice(2).map((e) => e.id) } });
    expect(await (await open()).list('fund_entries')).toEqual(many.slice(0, 2));
  });

  it('saves all or nothing', async () => {
    const store = await open();
    google.failNext = { match: /batchUpdate/, status: 400 };
    await expect(store.commit({ save: { fund_entries: [entry('a')], audit: [] } })).rejects.toThrow();
    await store.commit({ save: { fund_entries: [entry('b')] } });
    expect((await (await open()).list('fund_entries')).map((e) => e.id)).toEqual(['b']);
  });

  it('never overwrites a save from another device', async () => {
    const [phone, laptop] = [await open(), await open()];
    await phone.commit({ save: { fund_entries: [entry('phone')] } });
    await expect(laptop.commit({ save: { fund_entries: [entry('laptop')] } })).rejects.toThrow(StaleData);
    await laptop.commit({ save: { fund_entries: [entry('laptop')] } });
    expect((await (await open()).list('fund_entries')).map((e) => e.id)).toEqual(['phone', 'laptop']);
  });

  it('recovers when a save worked but the reply was lost', async () => {
    const store = await open();
    google.failNext = { match: /batchUpdate/, status: 500, after: true };
    await expect(store.commit({ save: { fund_entries: [entry('a')] } })).rejects.toThrow();
    await expect(store.commit({ save: { fund_entries: [entry('a')] } })).rejects.toThrow(StaleData);
    await store.commit({ save: { fund_entries: [entry('a')] } });
    expect(await store.list('fund_entries')).toHaveLength(1);
  });

  it('finishes setting up if it was interrupted the first time', async () => {
    google.failNext = { match: /batchUpdate/, status: 400 };
    await expect(open()).rejects.toThrow();
    expect(await (await open()).list('funds')).toHaveLength(8);
    expect(google.named('Ngoliba Finance data')).toHaveLength(1);
  });

  it('will not start again empty when the data is in the trash', async () => {
    await open();
    google.named('Ngoliba Finance data')[0]!.trashed = true;
    await expect(open()).rejects.toThrow(/trash/);
    expect(google.named('Ngoliba Finance data')).toHaveLength(1);
  });

  it('copes with columns moved by hand, and says where a bad value is', async () => {
    const store = await open();
    await store.commit({ save: { fund_entries: [entry('a')] } });
    const { cells } = google.tab('fund_entries');
    for (const row of cells) row.reverse();
    expect(await (await open()).list('fund_entries')).toEqual([entry('a')]);
    cells[1]![cells[0]!.indexOf('amount')] = 'ten dollars';
    await expect(open()).rejects.toThrow('“amount” in row 2 of the “fund_entries” tab has “ten dollars”');
  });
});

describe('files in Drive', () => {
  const file = new Blob(['EXPENDITURE'], { type: 'application/msword' });

  it('keeps each document once, in its month’s folder', async () => {
    const { drive } = connect();
    const ids = [await drive.keep(file, 'a.doc', '2030-03', 'abc'), await connect().drive.keep(file, 'a.doc', '2030-03', 'abc')];
    expect(ids[0]).toBe(ids[1]);
    const month = google.named('2030-03');
    expect(month).toHaveLength(1);
    expect(google.files.get(ids[0]!)!.parents).toEqual([month[0]!.id]);
    expect(google.files.get(month[0]!.parents[0]!)!.name).toBe('Ngoliba Finance');
  });

  it('reads a Word file and deletes the copy, even when reading fails', async () => {
    const { drive } = connect();
    expect(await drive.wordToText(file, 'a.doc')).toBe('EXPENDITURE');
    google.failNext = { match: /export/, status: 400 };
    await expect(drive.wordToText(file, 'a.doc')).rejects.toThrow();
    expect([...google.files.values()].map((f) => f.name)).toEqual(['Ngoliba Finance']);
  });

  it('clears a left-over copy at the next sign-in', async () => {
    const { drive } = connect();
    google.failNext = { match: /DELETE/, status: 400 };
    await drive.wordToText(file, 'a.doc');
    expect(google.files.size).toBe(2);
    await drive.tidy();
    expect(google.files.size).toBe(1);
  });
});

describe('talking to Google', () => {
  it('signs in again once when a token has run out', async () => {
    const good = google.goodToken;
    let token = 'old';
    const api = googleApi({ token: async () => token, forget: () => { token = good; }, remember: () => undefined });
    expect(await new Drive(api).whoAmI()).toBe('treasurer@example.org');
  });
  it('gives up rather than looping when Google keeps refusing', async () => {
    const api = googleApi({ token: async () => 'bad', forget: () => { forgotten++; }, remember: () => undefined });
    await expect(new Drive(api).whoAmI()).rejects.toThrow();
    expect(forgotten).toBe(1);
  });
  it('tries again when Google is busy, but never repeats a save that may have worked', async () => {
    const { drive } = connect();
    google.failNext = { match: /about/, status: 503 };
    expect(await drive.whoAmI()).toBeTruthy();
    google.failNext = { match: /POST/, status: 500, after: true };
    await expect(drive.create('x', 'y', {})).rejects.toThrow();
    expect(google.files.size).toBe(1);
  });
  it('explains when an API is not switched on', async () => {
    google.failNext = { match: /about/, status: 403, body: '{"reason":"SERVICE_DISABLED"}' };
    await expect(connect().drive.whoAmI()).rejects.toThrow(/switched on/);
  });
});

it('a whole month saves to the sheet and comes back the same', async () => {
  const store = await open();
  const nothing = { reports: [], pots: [], lines: [], notes: [] };
  const draft = makeDraft(DEMO_MARCH, { name: 'March', sha256: 'abc' }, []);
  for (const line of draft.lines) line.category_id ??= 'admin';
  for (const c of reviewDraft(draft, nothing, []).checks) draft.answers[c.id] = { note: 'because' };
  const changes = changesFor(draft, reviewDraft(draft, nothing, []), nothing, { now: '2030-04-01T00:00:00.000Z', user: 'treasurer@example.org', drive_file_id: 'file9' });
  await store.commit(changes);
  const again = await open();
  expect(await again.list('field_lines')).toEqual(changes.save!.field_lines);
  expect(await again.list('field_pots')).toEqual(changes.save!.field_pots);
  expect((await again.list('documents'))[0]!.drive_file_id).toBe('file9');
});
