// Where the app's data comes from: his Google Drive, or the demo.
import { demoStore, DEMO_MONTH } from './demo/data';
import { googleApi } from './google/api';
import { googleAuth } from './google/auth';
import { Drive } from './google/drive';
import { SheetStore } from './google/sheetStore';
import { addMonths } from './model/dates';
import { STARTING } from './model/starting';
import type { Store } from './store/store';

export interface Session {
  store: Store;
  /** Null in the demo. */
  google: { email: string; sheet_url: string; drive: Drive } | null;
  /** The month to show first. */
  month: string;
}

export const demoSession = async (): Promise<Session> => ({ store: await demoStore(), google: null, month: DEMO_MONTH });

export async function googleSession(clientId: string): Promise<Session> {
  const auth = googleAuth(clientId);
  const api = googleApi(auth);
  const drive = new Drive(api);
  const email = await drive.whoAmI();
  auth.remember(email);
  const store = await SheetStore.open(api, drive, STARTING);
  void drive.tidy().catch((error: unknown) => console.warn('Could not tidy up', error));
  const today = new Date();
  const thisMonth = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`;
  // Documents for a month arrive after it ends.
  return { store, google: { email, sheet_url: store.url, drive }, month: addMonths(thisMonth, -1) };
}
