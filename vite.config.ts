import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { defineConfig, type Plugin } from 'vite';

// GitHub Pages can't send headers, so the policy goes in a <meta> tag.
// Added to builds only: the dev server needs inline scripts for hot reload.
const CSP = [
  "default-src 'none'",
  "script-src 'self' https://accounts.google.com/gsi/client",
  "style-src 'self' https://accounts.google.com/gsi/style",
  "img-src 'self' data:",
  "connect-src 'self' https://accounts.google.com/gsi/ https://www.googleapis.com https://sheets.googleapis.com",
  'frame-src https://accounts.google.com/gsi/',
  "manifest-src 'self'",
  "worker-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

const PUBLIC_SHELL = ['manifest.webmanifest', 'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png'];

function contentSecurityPolicy(): Plugin {
  return {
    name: 'content-security-policy',
    apply: 'build',
    transformIndexHtml: () => [
      {
        tag: 'meta',
        attrs: { 'http-equiv': 'Content-Security-Policy', content: CSP },
        injectTo: 'head-prepend',
      },
    ],
  };
}

/** Writes sw.js with the exact list of app files it is allowed to cache. */
function serviceWorker(): Plugin {
  return {
    name: 'service-worker',
    apply: 'build',
    enforce: 'post',
    generateBundle: {
      order: 'post',
      handler(_options, bundle) {
        const template = readFileSync('src/sw.template.js', 'utf8');
        const hash = createHash('sha256').update(template);
        for (const [name, file] of Object.entries(bundle).sort(([a], [b]) => a.localeCompare(b))) {
          hash.update(name).update(file.type === 'chunk' ? file.code : file.source);
        }
        for (const name of PUBLIC_SHELL) hash.update(readFileSync(`public/${name}`));
        const files = [...new Set(['index.html', ...Object.keys(bundle), ...PUBLIC_SHELL])];
        this.emitFile({
          type: 'asset',
          fileName: 'sw.js',
          source: template
            .replace('__VERSION__', hash.digest('hex').slice(0, 12))
            .replace('__FILES__', JSON.stringify(files)),
        });
      },
    },
  };
}

export default defineConfig({
  // Relative paths, so the site works under any GitHub Pages address.
  base: './',
  // No inlined assets: everything stays a same-origin file, as the policy expects.
  build: { assetsInlineLimit: 0, modulePreload: { polyfill: false } },
  plugins: [contentSecurityPolicy(), serviceWorker()],
});
