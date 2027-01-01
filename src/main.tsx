import { render } from 'preact';
import { Start } from './ui/Start';
import './ui/style.css';

render(<Start />, document.getElementById('app')!);

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').catch((error: unknown) => {
    console.warn('The app will not open offline:', error);
  });
}
