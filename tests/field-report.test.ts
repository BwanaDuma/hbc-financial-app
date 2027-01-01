// Made-up reports only. Real ones are tested in private-data.test.ts.
import { readFileSync } from 'node:fs';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { describe, expect, it } from 'vitest';
import { demoStore } from '../src/demo/data';
import { DEMO_MARCH } from '../src/demo/fieldReports';
import { changesFor, makeDraft, reviewDraft, type Draft } from '../src/import/fieldReportReview';
import { readFieldReport } from '../src/import/fieldReportText';
import { rowsFromItems } from '../src/import/pdfText';
import { categorize } from '../src/model/categories';
import { kes } from '../src/model/money';
import { carriedForward } from '../src/model/pots';
import type { Store } from '../src/store/store';

const report = (body: string) => `EXPENDITURE FOR MAY 2030\nExpenditure\n${body}`;
const amounts = (body: string) => readFieldReport(report(body)).lines.map((l) => [l.description, l.kes]);

describe('reading lines', () => {
  it.each([
    ['1. Casual guard ........ 500.', 'Casual guard', 500],
    ['Casual guard……… 1,500', 'Casual guard', 1500],
    ['2) Casual guard = 500/=', 'Casual guard', 500],
    ['Casual guard ... = Ksh 2,500.00', 'Casual guard', 2500],
    ['Casual guard ___ 500/-', 'Casual guard', 500],
    ['3. Fence, 3/4 by 120 feet ..... 4,500.', 'Fence, 3/4 by 120 feet', 4500],
    ['Casual guard\t\t500', 'Casual guard', 500],
    ['Refund .... -ve 438.', 'Refund', -438],
  ])('%s', (row, description, amount) => {
    expect(amounts(row)).toEqual([[description, amount]]);
  });
  it('never drops a line with money in it without saying so', () => {
    for (const row of ['Paid the plumber 3,500 in cash', 'Casual guard ... about 500 or so', 'Casual guard .. 1,000 .. 2 days']) {
      const read = readFieldReport(report(row));
      expect([read.lines, read.unread]).toEqual([[], [row]]);
    }
  });
  it('takes the month from the title, and mentions other months', () => {
    const read = readFieldReport(report('B. APRIL 2030 SALARIES\n1. Someone  10,000  600\nTOTAL: 10,000  600 = 10,600.'));
    expect([read.month, read.other_months]).toEqual(['2030-05', ['2030-04']]);
    expect(read.lines.map((l) => [l.description, l.kes])).toEqual([['Salaries, 1 staff', 10_000], ['NSSF for staff', 600]]);
  });
  it('does not count last month’s overspending as spending', () => {
    const read = readFieldReport(report('1. Balance brought forward ..... 400.\n2. Casual guard .... 500.\nTOTAL .... 900.'));
    expect(read.lines).toHaveLength(1);
    expect(read.repeated_opening?.kes).toBe(400);
  });
  it('splits two columns even when they sit close together', () => {
    const read = readFieldReport(report('COLLEGE STUDENTS\n      Tuition     Accommodation\n1. One = 34,500 10,500.\n2. Two = - 6,000.\nTOTAL = 34,500 16,500.'));
    expect(read.lines.map((l) => [l.kes, l.category_id])).toEqual([[34_500, 'college'], [10_500, 'lodging'], [6_000, 'lodging']]);
    expect(read.totals.map((t) => t.printed)).toEqual([34_500, 16_500]);
  });
  it('understands the raw dashes and quotes of old Word files', () => {
    expect(amounts('Student\x92s fees \x96 Tech \x85 500')).toEqual([["Student's fees - Tech", 500]]);
  });
  it('asks which money paid for a section it does not know', () => {
    expect(readFieldReport(report('F. SPORTS DAY.\n1. Drinks = 900.')).lines[0]!.pot).toBeNull();
  });
});

describe('categories', () => {
  it.each([
    ['KRA housing levy', 'admin'], ['Labour for repairs', 'repairs'], ['Cow supplementary feeds', 'supplies'],
    ['Casual guard', 'security'], ['Someone’s graduation fees', 'college'], ['Gift for a visitor', null],
  ])('%s', (text, expected) => expect(categorize(text, 'monthly')).toBe(expected));
  it('puts his remembered choices first', () => {
    const rule = { id: 'r', pattern: 'casual guard', category_id: 'repairs', fund_id: null, source: 'treasurer' };
    expect(categorize('2 Casual guard, 5th', 'monthly', [rule])).toBe('repairs');
    expect(categorize('Casual guardian', 'monthly', [rule])).not.toBe('repairs');
  });
});

describe('reviewing a report', () => {
  let store: Store;
  let draft: Draft;
  const NOW = '2030-04-02T10:00:00.000Z';
  const saved = async () => ({
    reports: await store.list('field_reports'), pots: await store.list('field_pots'), lines: await store.list('field_lines'), notes: await store.list('check_notes'),
  });
  const review = async () => reviewDraft(draft, await saved(), await store.list('wires'));
  const problems = async () => (await review()).checks.filter((c) => !c.answered).map((c) => c.id);
  const save = async () => store.commit(changesFor(draft, await review(), await saved(), { now: NOW, user: 'someone', drive_file_id: null }));
  const everything = async () => ({ ...(await saved()), documents: await store.list('documents'), rules: await store.list('rules'), audit: await store.list('audit') });
  const answerAll = () => {
    draft.lines.find((l) => !l.category_id)!.category_id = 'admin';
    draft.answers = { 'total-0': { note: 'Added up wrong' }, 'opening-benevolence': { choice: 'held', note: '' } };
  };

  const fresh = async () => {
    store = await demoStore();
    draft = makeDraft(DEMO_MARCH, { name: 'March', sha256: 'abc' }, []);
  };

  it('finds each planted mistake, and nothing else', async () => {
    await fresh();
    expect(draft.unread).toEqual([]);
    expect(await problems()).toEqual(['category', 'total-0', 'opening-benevolence']);
    expect((await review()).checks.filter((c) => c.status === 'note').map((c) => c.id)).toEqual(['month', 'received-college']);
  });
  it('will not save until every question is answered', async () => {
    await fresh();
    await expect(save()).rejects.toThrow();
    answerAll();
    expect(await problems()).toEqual([]);
  });
  it('a category cannot be explained away', async () => {
    await fresh();
    draft.answers = { category: { note: 'whatever' } };
    expect(await problems()).toContain('category');
  });

  it('still held: carries the money forward', async () => {
    await fresh();
    answerAll();
    await save();
    expect(carriedForward(await saved(), '2030-04')!.pots.get('benevolence')).toBe(30_000);
    expect(carriedForward(await saved(), '2030-04')!.pots.get('monthly')).toBe(-2_600);
    expect((await store.list('check_notes')).map((n) => n.explanation)).toEqual(['Added up wrong', 'Still held']);
  });
  it('spent, not reported: adds marked spending, once a note is given', async () => {
    await fresh();
    answerAll();
    draft.answers['opening-benevolence'] = { choice: 'spent', note: '' };
    expect(await problems()).toEqual(['opening-benevolence']);
    draft.answers['opening-benevolence'] = { choice: 'spent', note: 'Given out in early March' };
    await save();
    const extra = (await store.list('field_lines')).filter((l) => l.source === 'not_itemized');
    expect(extra).toMatchObject([{ kes: 30_000, category_id: 'benevolence', fund_id: 'benevolence', description: 'Not itemized in field report: Given out in early March' }]);
    expect(carriedForward(await saved(), '2030-04')!.pots.get('benevolence')).toBe(0);
  });
  it('mistake in an earlier report: adds a dated correction, not spending', async () => {
    await fresh();
    answerAll();
    draft.answers['opening-benevolence'] = { choice: 'correction', note: 'February total was wrong' };
    await save();
    expect((await saved()).pots.find((p) => p.correction)).toMatchObject({ pot: 'benevolence', correction: -30_000, note: 'Corrected 2030-04-02: February total was wrong' });
    expect(carriedForward(await saved(), '2030-04')!.pots.get('benevolence')).toBe(0);
  });

  it('saving the same report twice changes nothing but the audit trail', async () => {
    await fresh();
    answerAll();
    await save();
    const { audit: _first, ...first } = await everything();
    await save();
    const { audit: _second, ...second } = await everything();
    expect(second).toEqual(first);
  });
  it('a corrected report replaces the old one for that month, leaving nothing behind', async () => {
    await fresh();
    answerAll();
    await save();
    draft.sha256 = 'def';
    draft.lines = draft.lines.filter((l) => l.category_id !== 'lodging');
    for (const c of (await review()).checks) if (!c.answered) draft.answers[c.id] = { note: 'test' };
    await save();
    const after = await everything();
    expect(after.reports.filter((r) => r.month === '2030-03')).toHaveLength(1);
    expect(after.documents.map((d) => d.id)).not.toContain('doc-abc');
    expect(after.lines.filter((l) => l.report_id === 'field-2030-03')).toHaveLength(draft.lines.length);
  });
  it('remembers a category when asked', async () => {
    await fresh();
    answerAll();
    draft.lines.find((l) => /visiting/.test(l.description))!.remember = true;
    await save();
    expect(makeDraft(DEMO_MARCH, { name: '', sha256: '' }, await store.list('rules')).lines.every((l) => l.category_id)).toBe(true);
  });
  it('keeps no staff names or individual pay', async () => {
    await fresh();
    const pay = draft.lines.filter((l) => l.category_id === 'salaries');
    expect(pay.map((l) => [l.description, l.kes])).toEqual([['Salaries, 2 staff', 106_000], ['NSSF for staff', 6_200]]);
  });
  it('notices when the wires do not match, and when a month is missing', async () => {
    await fresh();
    draft.pots.college.received = kes(1);
    expect(await problems()).toContain('wires');
    draft.month = '2030-05';
    expect(await problems()).toContain('gap');
  });
});

describe('PDF', () => {
  it('reads the same lines from a PDF as from pasted text', async () => {
    const data = new Uint8Array(readFileSync('tests/fixtures/synthetic/field-report.pdf'));
    const pdf = await getDocument({ data, disableFontFace: true }).promise;
    const rows: string[] = [];
    for (let i = 1; i <= pdf.numPages; i++) {
      rows.push(...rowsFromItems((await (await pdf.getPage(i)).getTextContent()).items.filter((x) => 'str' in x)));
    }
    const simple = (text: string) => {
      const { rows: _rows, lines, ...rest } = readFieldReport(text);
      return { ...rest, lines: lines.map(({ row: _row, ...l }) => ({ ...l, description: l.description.replace(/\s+/g, ' ') })) };
    };
    expect(simple(rows.join('\n'))).toEqual(simple(DEMO_MARCH));
  });
  it('orders scrambled text and drops words printed twice', () => {
    const at = (str: string, x: number, y: number) => ({ str, transform: [10, 0, 0, 10, x, y], width: str.length * 5, height: 10 });
    expect(rowsFromItems([at('500', 200, 90), at('Title', 10, 100), at('Guard', 10, 90.4), at('Guard', 10.3, 90.4), at('fee', 37, 90)])).toEqual(['Title', 'Guard fee   500']);
  });
});
