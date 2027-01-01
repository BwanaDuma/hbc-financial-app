// Checks the engine against the real figures in private/TEST-DATA.md, which are never committed.
// Skips when that file isn't there. Don't write any real figure in this file.
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { changesFor, makeDraft, reviewDraft } from '../src/import/fieldReportReview';
import { defaultForMonth, effectiveRate, kesReceived, wireCost } from '../src/model/kenya';
import * as legacy from '../src/model/legacy';
import { cents, kes, sumCents, sumKes } from '../src/model/money';
import { carriedForward } from '../src/model/pots';
import { MemoryStore } from '../src/store/memory';

const FILE = 'private/TEST-DATA.md';
const text = existsSync(FILE) ? readFileSync(FILE, 'utf8') : '';

const section = (number: number) => text.split(/^## /m).find((part) => part.startsWith(`${number}. `)) ?? '';
/** Every table in a section, as rows of cells. */
const tables = (number: number): string[][][] =>
  section(number)
    .split(/\n(?!\|)/)
    .map((block) => block.split('\n').filter((l) => l.startsWith('|') && !/^\|[-|\s]+\|$/.test(l)))
    .filter((lines) => lines.length)
    .map((lines) => lines.map((l) => l.split('|').slice(1, -1).map((cell) => cell.trim())));
const usd = (cell: string | undefined) => cents(Math.round(Number(cell!.replaceAll(',', '')) * 100));
const shillings = (cell: string | undefined) => kes(Number(cell!.replaceAll(',', '')));
const QUARTERS = [1, 2, 3];

describe.skipIf(!text)('real 2026 figures', () => {
  const wires = text ? tables(1)[0]!.slice(1) : [];

  it('found the data', () => {
    expect(wires).toHaveLength(14);
  });

  it('received = sent - fee, for every wire, and costs add up to the cent', () => {
    for (const [month, , paid, sent, received] of wires) {
      expect(kesReceived(shillings(sent)), month).toBe(shillings(received));
      const cost = wireCost({
        id: month!, date: '', for_month: '', usd_paid: usd(paid), kes_sent: shillings(sent), kes_bank_fee: kes(1740),
        splits: [{ fund_id: 'general', kes: shillings(received) }],
      });
      expect(cost.unassigned.kes).toBe(0);
      expect(cost.shares[0]!.usd + cost.fee.usd).toBe(usd(paid));
    }
  });

  it('guesses the right month from the date sent', () => {
    const names = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    for (const [month, sent] of wires) {
      const [m, d] = sent!.split('/').map((n) => n.padStart(2, '0'));
      expect(names[Number(defaultForMonth(`2026-${m}-${d}`).slice(5)) - 1], sent).toBe(month!.slice(0, 3));
    }
  });

  it('the parts of each wire match the field report, except the one known difference', () => {
    const differences = wires.flatMap(([month, , , , received, parts]) => {
      const figures = parts!.match(/\d{1,3}(?:,\d{3})+/g);
      // "regular" or "building" alone means the whole wire.
      if (!figures) return [];
      const difference = shillings(received) - figures.reduce((sum, n) => sum + shillings(n), 0);
      return difference ? [[month, `${difference} KES difference`, parts]] : [];
    });
    expect(differences).toHaveLength(1);
    expect(differences[0]![2]).toContain(differences[0]![1]);
  });

  it('quarters of field spending add up', () => {
    const cells = tables(2)[0]!.slice(1).flat();
    const spent = (month: string) => shillings(cells[cells.indexOf(month) + 1]);
    const printed = [...section(2).matchAll(/Q(\d) ([\d,]+)\./g)];
    const months = [['Jan', 'Feb', 'Mar'], ['Apr', 'May', 'Jun'], ['Jul', 'Aug', 'Sep']];
    expect(printed).toHaveLength(3);
    for (const [, q, total] of printed) {
      expect(months[Number(q) - 1]!.reduce((sum, m) => sum + spent(m), 0), `Q${q}`).toBe(shillings(total));
    }
  });

  it('bank quarters add up and follow on', () => {
    for (const table of tables(5).slice(0, 2)) {
      let previous: number | undefined;
      for (const [quarter, start, into, out, end] of table.slice(1)) {
        expect(usd(start) + usd(into) - usd(out), quarter).toBe(usd(end));
        if (previous !== undefined) expect(usd(start)).toBe(previous);
        previous = usd(end);
      }
    }
  });

  it('legacy reserve formulas give the old sheet’s results', () => {
    const [inputs, results, cia] = tables(6);
    const get = (table: string[][] | undefined, name: string, q: number) => usd(table!.find((row) => row[0]!.startsWith(name))![q]);
    const bankEnd = (table: number, q: number) => usd(tables(5)[table]![q]![4]);
    for (const q of QUARTERS) {
      const input = (name: string) => get(inputs, name, q);
      const expected = (name: string) => get(results, name, q);
      const difference = legacy.quarterlyDifference(input('Expected Ngoliba'), input('Sponsorship'));
      const student = legacy.studentFund(input('Prior Student'), input('Student money'));
      const extra = legacy.extraSupport({
        prior: input('Prior Extra'), received: input('Extra Support received'), otherExpenses: input('Other expenses'), difference, wiredOrMoved: cents(0),
      });
      const prepaid = legacy.prepaidLeft(input('Total prepaid'), q);
      const total = legacy.legacyTotalReserved({ student, extra, prepaid, capital: input('Capital') });
      expect(difference).toBe(expected('Quarterly'));
      expect(student).toBe(expected('Student'));
      expect(extra).toBe(expected('Extra'));
      expect(prepaid).toBe(expected('Prepaid'));
      expect(total).toBe(expected('Total'));
      expect(legacy.unallocated(bankEnd(0, q), total)).toBe(expected('Unallocated'));
      expect(sumCents(cia!.slice(1).map((row) => usd(row[q])))).toBe(bankEnd(1, q));
    }
  });

  it('two wires in one month have different rates, and mixing them gives the old sheet’s wrong answer', () => {
    const [regular, building] = wires.filter(([month]) => month!.startsWith('Mar'));
    const rateOf = (row: string[]) => effectiveRate(usd(row[2]), shillings(row[3]));
    const [regularRate, buildingRate] = [...section(7).matchAll(/at (\d+\.\d+)/g)].map((m) => Number(m[1]));
    expect(rateOf(regular!)).toBeCloseTo(regularRate!, 3);
    expect(rateOf(building!)).toBeCloseTo(buildingRate!, 3);
    const [, spent, wrong, right] = /\(([\d,]+) KES\).*?\$([\d,.]+\d)\. .*?\$([\d,.]+\d)/s.exec(section(7))!;
    // The sheet divided by a rate rounded to four places, so do the same here.
    expect(Math.round((shillings(spent) / regularRate!) * 100)).toBe(usd(wrong));
    expect(usd(building![2])).toBe(usd(right));
  });
});

// The four real reports, as text, in private/samples/. Each is imported and answered as the treasurer would.
const MONTHS: [string, string, string][] = [['AUGUST', '2026-08', 'Aug'], ['SEPTEMBER', '2026-09', 'Sep'], ['OCTOBER', '2026-10', 'Oct'], ['NOVEMBER', '2026-11', 'Nov']];
const sample = (name: string) => `private/samples/${name}.txt`;

describe.skipIf(!text || !MONTHS.every(([name]) => existsSync(sample(name))))('real field reports', () => {
  it('match the test data, month after month', async () => {
    const store = new MemoryStore();
    const wireRows = tables(1)[0]!.slice(1);
    const spentCells = tables(2)[0]!.slice(1).flat();
    await store.commit({ save: { wires: wireRows.flatMap(([month, , paid, sent, received], i) => {
      const found = MONTHS.find(([, , short]) => short === month);
      return found ? [{ id: `w${i}`, method: 'xe' as const, date: '', account: 'checking', usd_paid: usd(paid), kes_sent: shillings(sent), kes_bank_fee: kes(1740),
        kes_received: shillings(received), effective_rate: null, for_month: found[1], xe_reference: null }] : [];
    }) } });

    const asked: string[] = [];
    for (const [name, month, short] of MONTHS) {
      const saved = { reports: await store.list('field_reports'), pots: await store.list('field_pots'), lines: await store.list('field_lines'), notes: await store.list('check_notes') };
      const wires = await store.list('wires');
      const draft = makeDraft(readFileSync(sample(name), 'utf8'), { name, sha256: name }, []);
      expect(draft.month).toBe(month);
      expect(draft.unread, name).toEqual([]);
      expect(sumKes(draft.lines.map((l) => l.kes)), name).toBe(shillings(spentCells[spentCells.indexOf(short) + 1]));
      const first = reviewDraft(draft, saved, wires);
      const open = first.checks.filter((c) => !c.answered);
      asked.push(...open.map((c) => `${short} ${c.id}`));
      for (const c of open) draft.answers[c.id] = { choice: 'spent', note: 'Distributed; date not known' };
      await store.commit(changesFor(draft, reviewDraft(draft, saved, wires), saved, { now: '2027-01-01T00:00:00.000Z', user: '', drive_file_id: null }));
      if (short === 'Sep') {
        const held = Number(/Total \*\*([\d,]+) KES/.exec(section(4))![1]!.replaceAll(',', ''));
        const now = { reports: await store.list('field_reports'), pots: await store.list('field_pots'), lines: await store.list('field_lines') };
        expect(sumKes(carriedForward(now, '2026-10')!.pots.values())).toBe(held);
      }
    }
    // The one real gap is the only thing the app asks about.
    expect(asked).toEqual(['Sep opening-benevolence']);

    for (const [name, month] of [['October', '2026-10'], ['November', '2026-11']] as const) {
      const detail = section(2).split('\n').find((l) => l.startsWith(`**${name} detail`))!;
      const printed = (word: string) => Number(new RegExp(`${word}[a-z ]* ([\\d,]+)`).exec(detail)?.[1]!.replaceAll(',', '') ?? 0);
      const lines = (await store.list('field_lines')).filter((l) => l.report_id === `field-${month}`);
      const total = (id: string) => sumKes(lines.filter((l) => l.category_id === id).map((l) => l.kes));
      for (const [id, word] of Object.entries({ salaries: 'salaries', security: 'security', supplies: 'operating', repairs: 'repairs', care: 'individual', college: 'graduation', admin: 'admin', lodging: 'college' })) {
        expect(total(id), `${name} ${id}`).toBe(printed(word));
      }
    }
  });
});
