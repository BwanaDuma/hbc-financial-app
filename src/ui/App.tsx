import type { ComponentChildren } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { changesForBank, ACCOUNT_NAMES, makeBankDraft, type BankDraft } from '../import/bankReview';
import { changesFor, makeDraft, reviewDraft, type Draft } from '../import/fieldReportReview';
import { isStatement, readStatement } from '../import/statementText';
import { changesForKeela, makeKeelaDraft, type KeelaDraft } from '../import/keelaReview';
import { isKeela, readKeela } from '../import/keelaText';
import { changesForXe, makeXeDraft, type XeDraft } from '../import/xeReview';
import { isXe, readXe } from '../import/xeText';
import { monthOf } from '../model/dates';
import { withDerived } from '../model/derive';
import { StaleData } from '../google/sheetStore';
import type { OpenedFile } from '../import/openFile';
import { explain, Problem } from '../problem';
import type { Session } from '../session';
import type { Changes } from '../store/store';
import { BankReview } from './BankReview';
import { load, savedReports, type AppData } from './data';
import { Funds } from './Funds';
import { Home } from './Home';
import { KeelaReview } from './KeelaReview';
import { Pledges } from './Pledges';
import { Review } from './Review';
import { Settings } from './Settings';
import { monthName } from './text';
import { Upload } from './Upload';
import { XeReview } from './XeReview';

type AnyDraft = Draft | BankDraft | XeDraft | KeelaDraft;
/** Saves a change made outside the review screen. */
export type Commit = (changes: Changes) => Promise<void>;

/** Works out what kind of document it is. Anything it doesn't recognize is taken to be a field report. */
function startDraft(file: OpenedFile, data: AppData): AnyDraft {
  const incomplete = (what: string) => new Problem(`This looks like ${what}, but the app can’t find everything it needs in it. Nothing was saved.`);
  if (isXe(file.text)) {
    const read = readXe(file.text);
    if (!read) throw incomplete('an XE confirmation');
    return makeXeDraft(read, file, data);
  }
  if (isStatement(file.text)) {
    const read = readStatement(file.text);
    if (!read) throw incomplete('a bank statement');
    return makeBankDraft(read, file, data.rules, data.bank_txns);
  }
  if (isKeela(file.text)) {
    const read = readKeela(file.text);
    if (!read) throw incomplete('Keela’s campaign totals');
    return makeKeelaDraft(read, file, data.rules);
  }
  return makeDraft(file.text, file, data.rules);
}

/** The month it's filed under in Drive, and what to call it once it's saved. */
const describe = (draft: AnyDraft): { month: string; name: string } => {
  if (draft.kind === 'field') return { month: draft.month, name: `${monthName(draft.month)} report` };
  if (draft.kind === 'xe') return { month: monthOf(draft.read.date), name: `XE confirmation ${draft.read.reference}` };
  if (draft.kind === 'keela') return { month: draft.to, name: `gift total for ${draft.from === draft.to ? monthName(draft.to) : `${monthName(draft.from)} to ${monthName(draft.to)}`}` };
  const month = monthOf(draft.statement.to);
  return { month, name: `${monthName(month)} ${ACCOUNT_NAMES[draft.statement.account]} statement` };
};

const SCREENS = {
  home: 'Home',
  upload: 'Upload',
  funds: 'Funds',
  pledges: 'Pledges',
  reports: 'Reports',
  settings: 'Settings',
} as const;
type Screen = keyof typeof SCREENS;

const currentScreen = (): Screen => {
  const name = location.hash.replace(/^#\/?/, '');
  return Object.hasOwn(SCREENS, name) ? (name as Screen) : 'home';
};

export function App({ session, onLeave }: { session: Session; onLeave: (() => void) | null }) {
  const { store, google } = session;
  const [screen, setScreen] = useState(currentScreen);
  const [data, setData] = useState<AppData | null>(null);
  const [draft, setDraft] = useState<AnyDraft | null>(null);
  const [original, setOriginal] = useState<OpenedFile | null>(null);
  const [saved, setSaved] = useState('');
  const [problem, setProblem] = useState('');
  const [month, setMonth] = useState(session.month);

  useEffect(() => {
    const onHashChange = () => {
      setScreen(currentScreen());
      scrollTo(0, 0);
    };
    addEventListener('hashchange', onHashChange);
    return () => removeEventListener('hashchange', onHashChange);
  }, []);
  useEffect(() => {
    if (!draft) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    addEventListener('beforeunload', warn);
    return () => removeEventListener('beforeunload', warn);
  }, [!draft]);
  const reload = () => {
    setProblem('');
    load(store).then(setData, (error: unknown) => setProblem(explain(error, 'Your data couldn’t be loaded.')));
  };
  useEffect(reload, [store]);

  const show = (next: AnyDraft | null) => {
    setDraft(next);
    scrollTo(0, 0);
  };
  const cancel = () => { if (confirm('Discard this document? Your changes to it will be lost.')) show(null); };
  const commit = async (changes: Changes, data: AppData) => {
    try {
      await store.commit(withDerived(changes, data));
    } catch (error) {
      if (error instanceof StaleData) setData(await load(store));
      throw error;
    }
    setData(await load(store));
  };
  const save = async (draft: AnyDraft, data: AppData) => {
    const { month, name } = describe(draft);
    // The document goes first. If saving then fails, trying again finds it rather than adding a second copy.
    const drive_file_id = google && original ? await google.drive.keep(original.original, original.name, month, draft.sha256) : null;
    const info = { now: new Date().toISOString(), user: google?.email ?? 'demo', drive_file_id };
    const changes: Changes = draft.kind === 'bank' ? changesForBank(draft, data, info)
      : draft.kind === 'xe' ? changesForXe(draft, data, info)
        : draft.kind === 'keela' ? changesForKeela(draft, data, info)
          : changesFor(draft, reviewDraft(draft, savedReports(data), data.wires), { ...savedReports(data), notes: data.check_notes }, info);
    await commit(changes, data);
    setSaved(`The ${name} is saved${google ? ' in your Google Drive' : ''}.`);
    setMonth(month);
    show(null);
  };
  const upload = (data: AppData) => {
    if (!draft) {
      return (
        <Upload demo={!google} readWord={google ? (file, name) => google.drive.wordToText(file, name) : undefined} onOpen={(file) => {
          const next = startDraft(file, data);
          setSaved('');
          setOriginal(file);
          show(next);
        }} />
      );
    }
    const shared = { data, onCancel: cancel, onSave: () => save(draft, data) };
    if (draft.kind === 'bank') return <BankReview {...shared} draft={draft} onChange={setDraft} />;
    if (draft.kind === 'keela') return <KeelaReview {...shared} draft={draft} onChange={setDraft} />;
    if (draft.kind === 'xe') return <XeReview {...shared} draft={draft} onChange={setDraft} />;
    return <Review {...shared} draft={draft} onChange={setDraft} />;
  };

  return (
    <>
      <header class="top">
        <span class="brand">Ngoliba Finance</span>
        <nav aria-label="Main">
          {(Object.keys(SCREENS) as Screen[]).map((name) => (
            <a key={name} href={`#/${name}`} aria-current={name === screen ? 'page' : undefined}>
              {SCREENS[name]}
            </a>
          ))}
        </nav>
      </header>
      {google
        ? <p class="account"><span>{google.email}</span><a href={google.sheet_url} target="_blank" rel="noopener noreferrer">Open the data in Google Sheets</a>
          <button class="link" onClick={() => (!draft || confirm('Sign out? The document you’re reviewing isn’t saved.')) && onLeave?.()}>Sign out</button></p>
        : <p class="demo"><strong>Demo.</strong> It starts with made-up numbers. Anything you add stays on this device and is gone when you reload or close the page.
          {onLeave && <> <button class="link" onClick={onLeave}>Leave the demo</button></>}</p>}
      <main class={draft && screen === 'upload' ? 'wide' : ''}>
        <h1>{draft && screen === 'upload' ? 'Review' : SCREENS[screen]}</h1>
        {screen === 'upload' && !draft && saved && <p class="saved" role="status">{saved}</p>}
        {problem && <p class="notice" role="alert">{problem} <button class="link" onClick={reload}>Try again</button></p>}
        {!data && !problem && <p class="muted">Loading…</p>}
        {data && (screen === 'upload' ? upload(data) : content(screen, data, month, setMonth, (changes) => commit(changes, data), google?.email ?? 'demo'))}
      </main>
    </>
  );
}

function content(screen: Exclude<Screen, 'upload'>, data: AppData, month: string, onMonth: (month: string) => void, commit: Commit, user: string): ComponentChildren {
  switch (screen) {
    case 'home': return <Home data={data} month={month} onMonth={onMonth} />;
    case 'funds': return <Funds data={data} />;
    case 'pledges': return <Pledges data={data} commit={commit} user={user} />;
    case 'reports': return <NotYet>You’ll choose a quarter here, preview the board report and print it.</NotYet>;
    case 'settings': return <Settings data={data} commit={commit} user={user} />;
  }
}

const NotYet = ({ children }: { children: ComponentChildren }) => (
  <section class="card">
    <h2>Not built yet</h2>
    <p>{children}</p>
  </section>
);
