import type { ComponentChildren } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import type { Account, Fund, FundEntry, SourceDocument } from '../model/tables';
import type { Store } from '../store/store';
import { Funds } from './Funds';
import { Home } from './Home';

export interface AppData { accounts: Account[]; funds: Fund[]; entries: FundEntry[]; documents: SourceDocument[] }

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
  const [accounts, funds, entries, documents] = await Promise.all([
    store.list('accounts'), store.list('funds'), store.list('fund_entries'), store.list('documents'),
  ]);
  return { accounts, funds, entries, documents };
}

export function App({ store }: { store: Store }) {
  const [screen, setScreen] = useState(currentScreen);
  const [data, setData] = useState<AppData | null>(null);

  useEffect(() => {
    const onHashChange = () => {
      setScreen(currentScreen());
      scrollTo(0, 0);
    };
    addEventListener('hashchange', onHashChange);
    return () => removeEventListener('hashchange', onHashChange);
  }, []);
  useEffect(() => void load(store).then(setData), [store]);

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
      <p class="demo"><strong>Demo.</strong> Every number here is made up.</p>
      <main>
        <h1>{SCREENS[screen]}</h1>
        {data && content(screen, data)}
      </main>
    </>
  );
}

function content(screen: Screen, data: AppData): ComponentChildren {
  switch (screen) {
    case 'home': return <Home data={data} />;
    case 'funds': return <Funds data={data} />;
    case 'upload': return <NotYet>You’ll drop a file here and the app will work out what it is.</NotYet>;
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
