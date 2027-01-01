// Files and folders in Drive. The app finds its own by hidden labels, so he can rename or move them freely.
import { Problem } from '../problem';
import { DRIVE, UPLOAD, type Api } from './api';

const FOLDER = 'application/vnd.google-apps.folder';
const DOC = 'application/vnd.google-apps.document';
export const SHEET = 'application/vnd.google-apps.spreadsheet';

interface DriveFile { id: string; trashed?: boolean; createdTime?: string }
type Labels = Record<string, string>;

const quote = (text: string) => `'${text.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;

export class Drive {
  /** One lookup per folder at a time, so two saves can't each create it. */
  private readonly folders = new Map<string, Promise<string>>();

  constructor(private readonly api: Api) {}

  async whoAmI(): Promise<string> {
    const { user } = (await (await this.api(`${DRIVE}/about?fields=user(emailAddress)`)).json()) as { user: { emailAddress: string } };
    return user.emailAddress;
  }

  /** Oldest first, so every device settles on the same one. */
  async find(labels: Labels): Promise<DriveFile[]> {
    const q = Object.entries({ app: 'ngoliba-finance', ...labels })
      .map(([key, value]) => `appProperties has { key=${quote(key)} and value=${quote(value)} }`).join(' and ');
    const params = new URLSearchParams({ q, fields: 'files(id,trashed,createdTime)', orderBy: 'createdTime', pageSize: '100', spaces: 'drive' });
    return ((await (await this.api(`${DRIVE}/files?${params}`)).json()) as { files: DriveFile[] }).files;
  }

  async create(name: string, mimeType: string, labels: Labels, parent?: string): Promise<string> {
    const json = { name, mimeType, appProperties: { app: 'ngoliba-finance', ...labels }, ...(parent && { parents: [parent] }) };
    return ((await (await this.api(`${DRIVE}/files?fields=id`, { method: 'POST', json })).json()) as DriveFile).id;
  }

  /** The app's folder, or a month's folder inside it. */
  folder(month?: string): Promise<string> {
    const key = month ?? 'main';
    let found = this.folders.get(key);
    if (!found) {
      found = (async () => {
        const existing = (await this.find({ role: 'folder', folder: key })).find((f) => !f.trashed);
        if (existing) return existing.id;
        return this.create(month ?? 'Ngoliba Finance', FOLDER, { role: 'folder', folder: key }, month ? await this.folder() : undefined);
      })();
      this.folders.set(key, found);
      found.catch(() => this.folders.delete(key));
    }
    return found;
  }

  private async upload(file: Blob, metadata: object): Promise<string> {
    const boundary = `ngoliba-${crypto.randomUUID()}`;
    const body = new Blob([
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n`,
      `--${boundary}\r\nContent-Type: ${file.type || 'application/octet-stream'}\r\n\r\n`, file, `\r\n--${boundary}--`,
    ]);
    const response = await this.api(`${UPLOAD}/files?uploadType=multipart&fields=id`, { method: 'POST', body, type: `multipart/related; boundary=${boundary}` });
    return ((await response.json()) as DriveFile).id;
  }

  /** Keeps the original document. The same file is never stored twice. */
  async keep(file: Blob, name: string, month: string, sha256: string): Promise<string> {
    const existing = (await this.find({ role: 'document', sha256 })).find((f) => !f.trashed);
    if (existing) return existing.id;
    const appProperties = { app: 'ngoliba-finance', role: 'document', sha256 };
    return this.upload(file, { name, parents: [await this.folder(month)], appProperties });
  }

  /** Google reads the Word file for us. The copy it makes is deleted straight after. */
  async wordToText(file: Blob, name: string): Promise<string> {
    const copy = await this.upload(file, {
      name: `${name} (temporary copy)`, mimeType: DOC, parents: [await this.folder()], appProperties: { app: 'ngoliba-finance', role: 'temporary' },
    });
    try {
      const text = await (await this.api(`${DRIVE}/files/${copy}/export?mimeType=text/plain`)).text();
      if (!text.trim()) throw new Problem('There are no words in this Word file. If it holds pictures of pages, paste the text instead.');
      return text.replace(/^\uFEFF/, '');
    } finally {
      await this.remove(copy);
    }
  }

  /** Clears copies left behind when an earlier delete failed. */
  async tidy(): Promise<void> {
    for (const { id } of await this.find({ role: 'temporary' })) await this.remove(id);
  }

  private async remove(id: string): Promise<void> {
    // Not worth stopping for: tidy() tries again at the next sign-in.
    await this.api(`${DRIVE}/files/${id}`, { method: 'DELETE' }).catch((error: unknown) => console.warn('Could not delete a temporary copy', error));
  }
}
