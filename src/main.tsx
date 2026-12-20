import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './index.css';

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);

// install as an app (Android "Install app", iPhone "Add to Home Screen")
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  });
}

// A phone or tab left open keeps running the version it loaded, and an old version can undo
// newer rules in the shared data. When the app comes back to the screen after a while, check
// whether a newer version is live and load it. Never while someone is typing.
if (import.meta.env.PROD) {
  const scriptOf = (html: string) => /\/assets\/index-[\w-]+\.js/.exec(html)?.[0] || '';
  const current = scriptOf(document.documentElement.innerHTML);
  let hiddenAt = 0;
  const check = async () => {
    try {
      const res = await fetch('/', { cache: 'no-store' });
      if (!res.ok) return;
      const live = scriptOf(await res.text());
      const el = document.activeElement;
      const typing = el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement;
      if (current && live && live !== current && !typing && document.visibilityState === 'visible') window.location.reload();
    } catch {
      // offline: keep the version we have
    }
  };
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') hiddenAt = Date.now();
    else if (hiddenAt && Date.now() - hiddenAt > 30_000) void check();
  });
}
