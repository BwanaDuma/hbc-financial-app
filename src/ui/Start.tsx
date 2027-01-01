import { useEffect, useState } from 'preact/hooks';
import { GOOGLE_CLIENT_ID } from '../config';
import { loadGoogle } from '../google/auth';
import { explain } from '../problem';
import { demoSession, googleSession, type Session } from '../session';
import { App } from './App';

export function Start() {
  const [session, setSession] = useState<Session | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');

  const start = async (opening: () => Promise<Session>) => {
    setBusy(true);
    setProblem('');
    try {
      setSession(await opening());
    } catch (error) {
      setProblem(explain(error, 'Something went wrong while signing in. Try again.'));
    }
    setBusy(false);
  };
  useEffect(() => {
    if (GOOGLE_CLIENT_ID) loadGoogle().catch(() => undefined); // Tried again, with a message, on the click.
    else void start(demoSession);
  }, []);

  if (session) return <App session={session} onLeave={GOOGLE_CLIENT_ID ? () => setSession(null) : null} />;
  return (
    <main class="welcome">
      <h1>Ngoliba Finance</h1>
      {GOOGLE_CLIENT_ID && (
        <section class="card">
          <p>Your records are kept in your own Google Drive. The app can only see files it makes there itself.</p>
          {problem && <p class="notice" role="alert">{problem}</p>}
          <div class="actions">
            <button class="primary" disabled={busy} onClick={() => void start(() => googleSession(GOOGLE_CLIENT_ID))}>{busy ? 'Opening…' : 'Sign in with Google'}</button>
            <button disabled={busy} onClick={() => void start(demoSession)}>Look at the demo</button>
          </div>
        </section>
      )}
    </main>
  );
}
