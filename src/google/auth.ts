// Google sign-in. The access token stays in memory only: reloading the page means signing in again.
import { Problem } from '../problem';

/** Only files this app creates, or that he picks. Nothing else in his Drive is visible to it. */
const SCOPE = 'https://www.googleapis.com/auth/drive.file';
const LIBRARY = 'https://accounts.google.com/gsi/client';

interface TokenResponse { access_token?: string; expires_in?: number | string; scope?: string; error?: string }
interface TokenClient { requestAccessToken(options?: { prompt?: string; login_hint?: string }): void }
interface GoogleLibrary {
  accounts: { oauth2: { initTokenClient(config: {
    client_id: string; scope: string;
    callback: (response: TokenResponse) => void; error_callback: (error: { type?: string }) => void;
  }): TokenClient } };
}

export interface Auth {
  /** A token that is still good, signing in again if needed. */
  token(): Promise<string>;
  /** Call when Google refuses a token. */
  forget(): void;
  /** Chooses the same account next time, without asking. */
  remember(email: string): void;
}

let library: Promise<GoogleLibrary> | null = null;
/** Called early, so that the sign-in window opens straight from the click. Otherwise browsers block it. */
export function loadGoogle(): Promise<GoogleLibrary> {
  return (library ??= new Promise<GoogleLibrary>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = LIBRARY;
    script.onload = () => resolve((window as unknown as { google: GoogleLibrary }).google);
    script.onerror = () => {
      library = null;
      script.remove();
      reject(new Problem('Google sign-in couldn’t be reached. Check your internet connection and try again.'));
    };
    document.head.append(script);
  }));
}

export function googleAuth(clientId: string): Auth {
  let current: { token: string; until: number } | null = null;
  let waiting: Promise<string> | null = null;
  let email: string | undefined;

  const signIn = async (): Promise<string> => {
    const google = await loadGoogle();
    return new Promise<string>((resolve, reject) => {
      const client = google.accounts.oauth2.initTokenClient({
        client_id: clientId,
        scope: SCOPE,
        callback: (response) => {
          if (response.error || !response.access_token) {
            return reject(new Problem(response.error === 'access_denied' ? 'Google sign-in was cancelled.' : 'Google didn’t allow the sign-in. Try again.'));
          }
          if (!response.scope?.split(' ').includes(SCOPE)) {
            return reject(new Problem('The app needs permission for the files it creates. Sign in again and leave that box ticked.'));
          }
          current = { token: response.access_token, until: Date.now() + (Number(response.expires_in ?? 3600) - 120) * 1000 };
          resolve(current.token);
        },
        error_callback: (error) => reject(new Problem(
          error.type === 'popup_failed_to_open' ? 'Your browser blocked Google’s sign-in window. Allow pop-ups for this site, then try again.'
            : 'The sign-in window was closed before it finished. Try again.')),
      });
      client.requestAccessToken(email ? { prompt: '', login_hint: email } : { prompt: 'select_account' });
    });
  };

  return {
    token: async () => {
      if (current && current.until > Date.now()) return current.token;
      // Several requests at once share one sign-in window.
      waiting ??= signIn().finally(() => { waiting = null; });
      return waiting;
    },
    forget: () => { current = null; },
    remember: (address) => { email = address; },
  };
}
