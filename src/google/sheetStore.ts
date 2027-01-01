// The database: a Google Sheet in his Drive with one tab per table.
import type { TableName, Tables } from '../model/tables';
import { Problem } from '../problem';
import type { Changes, Store } from '../store/store';
import { SHEETS, type Api } from './api';
import { SHEET, type Drive } from './drive';
import { columnsOf, numberFormat, readTable, TABLES, toCell, type Cell } from './schema';

/** Someone saved from another device since we last looked. */
export class StaleData extends Problem {}

type Everything = { [T in TableName]: Tables[T][] };
interface Snapshot { revision: number; tables: Everything }
interface Tab { sheetId: number; title: string; columns: number }

const META = 'about_this_file';
const ABOUT = 'This file belongs to the Ngoliba Finance app. You can read and copy it freely. Changing it by hand can confuse the app.';

export class SheetStore implements Store {
  private snapshot: Snapshot | null = null;
  private constructor(private readonly api: Api, readonly id: string, private tabs: Map<string, Tab>) {}

  /** Opens the app's sheet, creating it the first time. `starting` fills a new one. */
  static async open(api: Api, drive: Drive, starting: Changes): Promise<SheetStore> {
    const files = await drive.find({ role: 'database' });
    const live = files.find((f) => !f.trashed);
    // Never quietly start again with an empty sheet when the real one is only in the trash.
    if (!live && files.length) {
      throw new Problem('The app’s data, “Ngoliba Finance data”, is in Google Drive’s trash. Restore it there, then sign in again. To start over instead, delete it forever.');
    }
    const id = live?.id ?? (await drive.create('Ngoliba Finance data', SHEET, { role: 'database' }, await drive.folder()));
    const store = new SheetStore(api, id, new Map());
    await store.prepare();
    await store.refresh();
    // Revision 0 has never been saved to: new, or interrupted while being set up.
    if (store.snapshot!.revision === 0) await store.commit(starting);
    else {
      // Categories added to the app since this file was made.
      const have = new Set((await store.list('categories')).map((c) => c.id));
      const categories = (starting.save?.categories ?? []).filter((c) => !have.has(c.id));
      if (categories.length) await store.commit({ save: { categories } });
    }
    return store;
  }

  get url(): string {
    return `https://docs.google.com/spreadsheets/d/${this.id}/edit`;
  }

  private async batch(requests: object[]): Promise<void> {
    // Google applies all of these or none.
    await this.api(`${SHEETS}/${this.id}:batchUpdate`, { method: 'POST', json: { requests } });
  }

  private async readTabs(): Promise<Tab[]> {
    const response = await this.api(`${SHEETS}/${this.id}?fields=sheets.properties(sheetId,title,gridProperties.columnCount)`);
    const tabs = ((await response.json()) as { sheets: { properties: { sheetId: number; title: string; gridProperties: { columnCount: number } } }[] })
      .sheets.map(({ properties: p }): Tab => ({ sheetId: p.sheetId, title: p.title, columns: p.gridProperties.columnCount }));
    this.tabs = new Map(tabs.map((t) => [t.title, t]));
    return tabs;
  }

  /** Adds any tab that is missing. Safe to run again if it was interrupted. */
  private async prepare(): Promise<void> {
    const before = await this.readTabs();
    const missing = [META, ...TABLES].filter((title) => !this.tabs.has(title));
    if (!missing.length) return;
    let next = Math.max(0, ...before.map((t) => t.sheetId)) + 1;
    const requests: object[] = missing.flatMap((title) => {
      const sheetId = next++;
      const meta = title === META;
      const columns = meta ? [] : columnsOf(title as TableName);
      const add = { addSheet: { properties: { sheetId, title, gridProperties: { rowCount: 2, columnCount: Math.max(2, columns.length), frozenRowCount: meta ? 0 : 1 } } } };
      const formats = columns.flatMap(([, type], i) => {
        const format = numberFormat(type);
        return format ? [{ repeatCell: {
          range: { sheetId, startRowIndex: 1, startColumnIndex: i, endColumnIndex: i + 1 },
          cell: { userEnteredFormat: { numberFormat: format } }, fields: 'userEnteredFormat.numberFormat',
        } }] : [];
      });
      const top = meta ? [['revision', 0], [ABOUT]] : [columns.map(([name]) => name)];
      return [add, ...formats, write(sheetId, top, top.length, Math.max(2, columns.length))];
    });
    // A new sheet comes with one empty tab we don't use.
    if (!this.tabs.has('accounts') && before.length === 1) requests.push({ deleteSheet: { sheetId: before[0]!.sheetId } });
    await this.batch(requests);
    await this.readTabs();
  }

  private async read(): Promise<Snapshot> {
    const params = new URLSearchParams({ valueRenderOption: 'UNFORMATTED_VALUE', dateTimeRenderOption: 'FORMATTED_STRING', majorDimension: 'ROWS' });
    for (const title of [META, ...TABLES]) params.append('ranges', `'${title}'`);
    const response = await this.api(`${SHEETS}/${this.id}/values:batchGet?${params}`);
    const { valueRanges } = (await response.json()) as { valueRanges: { values?: Cell[][] }[] };
    const revision = valueRanges[0]!.values?.[0]?.[1];
    if (typeof revision !== 'number') throw new Problem(`The “${META}” tab in the Google Sheet was changed. Undo that with File > Version history.`);
    const tables = Object.fromEntries(TABLES.map((table, i) => [table, readTable(table, valueRanges[i + 1]!.values ?? [])])) as unknown as Everything;
    return { revision, tables };
  }

  async refresh(): Promise<void> {
    this.snapshot = await this.read();
  }

  async list<T extends TableName>(table: T): Promise<Tables[T][]> {
    if (!this.snapshot) await this.refresh();
    return structuredClone(this.snapshot!.tables[table]) as Tables[T][];
  }

  async commit(changes: Changes): Promise<void> {
    // Look again first, so a save from another device, or an edit made in the sheet itself, is never overwritten.
    const now = await this.read();
    if (now.revision !== this.snapshot?.revision) {
      this.snapshot = now;
      throw new StaleData('The data changed since you opened it, perhaps on another device. The latest is loaded now. Check this again, then save.');
    }
    const requests: object[] = [];
    for (const table of TABLES) {
      const save = (changes.save?.[table] ?? []) as { id: string }[];
      const remove = new Set(changes.remove?.[table] ?? []);
      if (!save.length && !remove.size) continue;
      const rows = new Map((now.tables[table] as { id: string }[]).filter((r) => !remove.has(r.id)).map((r) => [r.id, r]));
      const before = now.tables[table].length;
      for (const row of save) rows.set(row.id, structuredClone(row));
      (now.tables as Record<TableName, unknown[]>)[table] = [...rows.values()];

      const { sheetId, columns: wide } = this.tabs.get(table)!;
      const columns = columnsOf(table);
      const cells = [columns.map(([name]) => name), ...[...rows.values()].map((row) => columns.map(([name, type]) => toCell((row as Record<string, unknown>)[name], type)))];
      // Covers rows that are gone too, which clears them. Always one spare row: Sheets won't freeze every row.
      const height = Math.max(cells.length, before + 1) + 1;
      requests.push(
        // Newer versions of the app can have more columns than the tab was made with.
        { updateSheetProperties: {
          properties: { sheetId, gridProperties: { rowCount: Math.max(height, 1000), columnCount: Math.max(wide, columns.length) } },
          fields: 'gridProperties(rowCount,columnCount)',
        } },
        ...columns.flatMap(([, type], i) => {
          const format = numberFormat(type);
          return format ? [{ repeatCell: {
            range: { sheetId, startRowIndex: 1, startColumnIndex: i, endColumnIndex: i + 1 },
            cell: { userEnteredFormat: { numberFormat: format } }, fields: 'userEnteredFormat.numberFormat',
          } }] : [];
        }),
        write(sheetId, cells, height, columns.length),
      );
    }
    const revision = now.revision + 1;
    requests.push(write(this.tabs.get(META)!.sheetId, [['revision', revision]], 1, 2));
    await this.batch(requests);
    this.snapshot = { revision, tables: now.tables };
  }
}

/** Writes cells as plain values, so text starting with "=" is never run as a formula. Cells left out are cleared. */
function write(sheetId: number, rows: (Cell | null)[][], height: number, width: number): object {
  const value = (cell: Cell | null) =>
    cell === null ? {} : { userEnteredValue: typeof cell === 'string' ? { stringValue: cell } : typeof cell === 'number' ? { numberValue: cell } : { boolValue: cell } };
  return {
    updateCells: {
      range: { sheetId, startRowIndex: 0, endRowIndex: height, startColumnIndex: 0, endColumnIndex: width },
      rows: rows.map((row) => ({ values: row.map(value) })),
      fields: 'userEnteredValue',
    },
  };
}
