import { render } from 'preact';
import { demoStore } from './demo/data';
import { App } from './ui/App';
import './ui/style.css';

const store = await demoStore();
render(<App store={store} />, document.getElementById('app')!);

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').catch((error: unknown) => {
    console.warn('The app will not open offline:', error);
  });
}
