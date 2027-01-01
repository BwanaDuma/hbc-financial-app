import type { ComponentChildren } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { changesFor, makeDraft, type Draft } from '../import/fieldReportReview';
import type {
  Account, Category, CheckNote, FieldLine, FieldPot, FieldReport, Fund, FundEntry, Rule, SourceDocument, Wire,
} from '../model/tables';
import type { Store } from '../store/store';
import { Funds } from './Funds';
import { Home } from './Home';
import { Review } from './Review';
import { monthName } from './text';
import { Upload } from './Upload';

export interface AppData {
  accounts: Account[]; funds: Fund[]; entries: FundEntry[]; documents: SourceDocument[]; categories: Category[]; rules: Rule[];
  wires: Wire[]; reports: FieldReport[]; pots: FieldPot[]; lines: FieldLine[]; notes: CheckNote[];
}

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

async function load(store: Store): Promise<AppData> {
  const [accounts, funds, entries, documents, categories, rules, wires, reports, pots, lines, notes] = await Promise.all([
    store.list('accounts'), store.list('funds'), store.list('fund_entries'), store.list('documents'), store.list('categories'), store.list('rules'),
    store.list('wires'), store.list('field_reports'), store.list('field_pots'), store.list('field_lines'), store.list('check_notes'),
  ]);
  return { accounts, funds, entries, documents, categories, rules, wires, reports, pots, lines, notes };
}

export function App({ store }: { store: Store }) {
  const [screen, setScreen] = useState(currentScreen);
  const [data, setData] = useState<AppData | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saved, setSaved] = useState('');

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
  useEffect(() => void load(store).then(setData), [store]);

  const show = (next: Draft | null) => {
    setDraft(next);
    scrollTo(0, 0);
  };
  const upload = (data: AppData) =>
    draft ? (
      <Review
        draft={draft} data={data} onChange={setDraft}
        onCancel={() => confirm('Discard this report? Your changes to it will be lost.') && show(null)}
        onSave={async (review) => {
          await store.commit(changesFor(draft, review, data, new Date().toISOString()));
          setData(await load(store));
          setSaved(`The ${monthName(draft.month)} report is saved.`);
          show(null);
        }}
      />
    ) : (
      <Upload onOpen={(file) => {
        setSaved('');
        show(makeDraft(file.text, file, data.rules));
      }} />
    );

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
      <p class="demo"><strong>Demo.</strong> It starts with made-up numbers. Anything you add stays on this device and is gone when you reload or close the page.</p>
      <main class={draft && screen === 'upload' ? 'wide' : ''}>
        <h1>{draft && screen === 'upload' ? 'Review' : SCREENS[screen]}</h1>
        {screen === 'upload' && !draft && saved && <p class="saved" role="status">{saved}</p>}
        {data && (screen === 'upload' ? upload(data) : content(screen, data))}
      </main>
    </>
  );
}

function content(screen: Exclude<Screen, 'upload'>, data: AppData): ComponentChildren {
  switch (screen) {
    case 'home': return <Home data={data} />;
    case 'funds': return <Funds data={data} />;
    case 'pledges': return <NotYet>This will show what each prepaid donor has paid, used and has left.</NotYet>;
    case 'reports': return <NotYet>You’ll choose a quarter here, preview the board report and print it.</NotYet>;
    case 'settings': return <NotYet>Funds, categories and remembered rules will be edited here.</NotYet>;
  }
}

const NotYet = ({ children }: { children: ComponentChildren }) => (
  <section class="card">
    <h2>Not built yet</h2>
    <p>{children}</p>
  </section>
);
