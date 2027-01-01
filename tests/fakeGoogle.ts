// A small stand-in for Google Drive and Sheets, strict about the rules the app relies on.
type Value = string | number | boolean;
interface File { id: string; name: string; mimeType: string; appProperties: Record<string, string>; parents: string[]; trashed: boolean; createdTime: string; content: string }
interface Sheet { sheetId: number; title: string; rowCount: number; columnCount: number; frozen: number; cells: Value[][] }
interface Reply { status: number; body: string }

export class FakeGoogle {
  files = new Map<string, File>();
  sheets = new Map<string, Sheet[]>();
  log: string[] = [];
  /** Set to make the next matching request fail. */
  failNext: { match: RegExp; status: number; body?: string; after?: boolean } | null = null;
  goodToken = 'good';
  private next = 1;

  handle(method: string, address: string, authorization: string, body: string): Reply {
    const url = new URL(address);
    this.log.push(`${method} ${url.pathname}`);
    const fail = this.failNext;
    if (fail && !fail.after && fail.match.test(`${method} ${url.pathname}`)) {
      this.failNext = null;
      return { status: fail.status, body: fail.body ?? 'failed on purpose' };
    }
    if (authorization !== `Bearer ${this.goodToken}`) return { status: 401, body: '{}' };
    let reply: Reply;
    try {
      reply = { status: 200, body: this.answer(method, url, body) };
    } catch (error) {
      reply = { status: 400, body: String(error) };
    }
    if (fail?.after && fail.match.test(`${method} ${url.pathname}`)) {
      this.failNext = null;
      return { status: fail.status, body: 'done, but the reply was lost' };
    }
    return reply;
  }

  fetch = async (url: string | URL | Request, init: RequestInit = {}): Promise<Response> => {
    const body = init.body instanceof Blob ? await init.body.text() : ((init.body as string | null) ?? '');
    const { status, body: text } = this.handle(init.method ?? 'GET', String(url), new Headers(init.headers).get('Authorization') ?? '', body);
    return new Response(text, { status });
  };

  named = (name: string) => [...this.files.values()].filter((f) => f.name === name);
  tab = (title: string): Sheet => [...this.sheets.values()].at(-1)!.find((s) => s.title === title)!;

  private add(file: Partial<File>): string {
    const id = `file${this.next++}`;
    this.files.set(id, { name: '', mimeType: '', appProperties: {}, parents: [], content: '', ...file, id, trashed: false, createdTime: String(this.next).padStart(6, '0') });
    if (file.mimeType?.endsWith('.spreadsheet')) this.sheets.set(id, [{ sheetId: 0, title: 'Sheet1', rowCount: 1000, columnCount: 26, frozen: 0, cells: [] }]);
    return id;
  }

  private answer(method: string, url: URL, body: string): string {
    const path = url.pathname;
    if (path === '/drive/v3/about') return JSON.stringify({ user: { emailAddress: 'treasurer@example.org' } });
    if (path === '/drive/v3/files' && method === 'GET') {
      const wanted = [...url.searchParams.get('q')!.matchAll(/key='([^']*)' and value='([^']*)'/g)];
      const files = [...this.files.values()].filter((f) => wanted.every(([, k, v]) => f.appProperties[k!] === v)).sort((a, b) => a.createdTime.localeCompare(b.createdTime));
      return JSON.stringify({ files });
    }
    if (path === '/drive/v3/files' && method === 'POST') return JSON.stringify({ id: this.add(JSON.parse(body)) });
    if (path === '/upload/drive/v3/files') {
      const [, json, , content] = /\r\n\r\n([\s\S]*?)\r\n--(\S+)\r\n[\s\S]*?\r\n\r\n([\s\S]*)\r\n--\2--$/.exec(body)!;
      return JSON.stringify({ id: this.add({ ...JSON.parse(json!), content: content! }) });
    }
    const file = /^\/drive\/v3\/files\/(\w+)(\/export)?$/.exec(path);
    if (file?.[2]) return `\uFEFF${this.files.get(file[1]!)!.content}`;
    if (file && method === 'DELETE') return this.files.delete(file[1]!) ? '' : '';
    const sheet = /^\/v4\/spreadsheets\/(\w+)(.*)$/.exec(path);
    if (!sheet) throw new Error(`unknown address ${path}`);
    const tabs = this.sheets.get(sheet[1]!)!;
    if (sheet[2] === '') return JSON.stringify({ sheets: tabs.map(({ sheetId, title, columnCount }) => ({ properties: { sheetId, title, gridProperties: { columnCount } } })) });
    if (sheet[2] === '/values:batchGet') {
      return JSON.stringify({ valueRanges: url.searchParams.getAll('ranges').map((range) => {
        const found = tabs.find((t) => `'${t.title}'` === range);
        if (!found) throw new Error(`Unable to parse range: ${range}`);
        const rows = found.cells.map((r) => r.slice(0, r.findLastIndex((c) => c !== '') + 1));
        const values = rows.slice(0, rows.findLastIndex((r) => r.length) + 1);
        return values.length ? { values } : {};
      }) });
    }
    if (sheet[2] === ':batchUpdate') {
      // Works on a copy, and keeps it only if every request succeeds.
      const copy = structuredClone(tabs);
      for (const request of (JSON.parse(body) as { requests: Record<string, any>[] }).requests) this.apply(copy, request);
      this.sheets.set(sheet[1]!, copy);
      return '{}';
    }
    throw new Error(`unknown address ${path}`);
  }

  private apply(tabs: Sheet[], request: Record<string, any>) {
    const [[kind, r]] = Object.entries(request) as [[string, any]];
    const at = (id: number) => {
      const tab = tabs.find((t) => t.sheetId === id);
      if (!tab) throw new Error(`No grid with id: ${id}`);
      return tab;
    };
    if (kind === 'addSheet') {
      const { sheetId, title, gridProperties: g } = r.properties;
      if (tabs.some((t) => t.sheetId === sheetId || t.title === title)) throw new Error(`already exists: ${title}`);
      if (g.frozenRowCount >= g.rowCount) throw new Error('can’t freeze all rows');
      tabs.push({ sheetId, title, rowCount: g.rowCount, columnCount: g.columnCount, frozen: g.frozenRowCount, cells: [] });
    } else if (kind === 'deleteSheet') {
      if (tabs.length === 1) throw new Error('can’t remove all sheets');
      tabs.splice(tabs.indexOf(at(r.sheetId)), 1);
    } else if (kind === 'updateSheetProperties') {
      const tab = at(r.properties.sheetId);
      tab.rowCount = r.properties.gridProperties.rowCount;
      tab.columnCount = r.properties.gridProperties.columnCount;
      tab.cells.length = Math.min(tab.cells.length, tab.rowCount);
    } else if (kind === 'repeatCell') at(r.range.sheetId);
    else if (kind === 'updateCells') {
      const { sheetId, endRowIndex, endColumnIndex } = r.range;
      const tab = at(sheetId);
      if (endRowIndex > tab.rowCount || endColumnIndex > tab.columnCount) throw new Error(`range exceeds grid limits in ${tab.title}`);
      if (r.rows.length > endRowIndex) throw new Error('too many rows');
      for (let i = 0; i < endRowIndex; i++) {
        tab.cells[i] ??= [];
        for (let j = 0; j < endColumnIndex; j++) {
          const value = r.rows[i]?.values?.[j]?.userEnteredValue ?? {};
          tab.cells[i]![j] = value.stringValue ?? value.numberValue ?? value.boolValue ?? '';
        }
      }
    } else throw new Error(`unknown request ${kind}`);
  }
}
