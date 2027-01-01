import { Problem } from '../problem';
import type { Auth } from './auth';

export const DRIVE = 'https://www.googleapis.com/drive/v3';
export const UPLOAD = 'https://www.googleapis.com/upload/drive/v3';
export const SHEETS = 'https://sheets.googleapis.com/v4/spreadsheets';

export type Api = (url: string, init?: { method?: string; json?: unknown; body?: BodyInit; type?: string }) => Promise<Response>;

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Adds the token, signs in again once if it has run out, and retries reads when Google is busy. */
export function googleApi(auth: Auth, wait = pause): Api {
  return async (url, { method = 'GET', json, body, type } = {}) => {
    let renewed = false;
    for (let attempt = 0; ; attempt++) {
      const headers: Record<string, string> = { Authorization: `Bearer ${await auth.token()}` };
      if (json !== undefined) headers['Content-Type'] = 'application/json';
      else if (type) headers['Content-Type'] = type;
      let response: Response;
      try {
        response = await fetch(url, { method, headers, body: json !== undefined ? JSON.stringify(json) : (body ?? null), cache: 'no-store' });
      } catch {
        if (method === 'GET' && attempt < 2) { await wait(500 * 2 ** attempt); continue; }
        throw new Problem('Google Drive couldn’t be reached. Check your internet connection and try again.');
      }
      if (response.ok) return response;
      if (response.status === 401 && !renewed) {
        renewed = true;
        auth.forget();
        continue;
      }
      // Too busy means it was refused, so trying again is safe. Other server errors might have half-worked.
      if ((response.status === 429 || (response.status >= 500 && method === 'GET')) && attempt < 4) {
        await wait(700 * 2 ** attempt);
        continue;
      }
      const reason = await response.text().catch(() => '');
      console.error('Google refused a request', response.status, reason.slice(0, 500));
      if (/SERVICE_DISABLED|accessNotConfigured/.test(reason)) {
        throw new Problem('The Google Drive API or Google Sheets API isn’t switched on for this app yet. Switch on both in the Google Cloud console, wait a few minutes, then try again.');
      }
      if (/storageQuotaExceeded/.test(reason)) throw new Problem('Your Google Drive is full, so nothing was saved.');
      if (response.status === 404) throw new Problem('A file the app needs isn’t in Google Drive anymore. Check Drive’s trash.');
      throw new Problem(`Google Drive couldn’t do that (error ${response.status}). Try again in a minute.`);
    }
  };
}
